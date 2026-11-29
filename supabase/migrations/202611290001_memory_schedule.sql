begin;

create table if not exists public.mimo_schedules (
  id text primary key check (length(id) between 8 and 160),
  room_id uuid not null references public.mimo_chat_rooms(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  memory jsonb not null,
  visit_date date not null,
  time_zone text not null,
  organizer_hours integer[] not null,
  guest_hours integer[],
  created_at timestamptz not null default now()
);
alter table public.mimo_chat_messages
  add column if not exists schedule_id text references public.mimo_schedules(id) on delete set null;

alter table public.mimo_schedules enable row level security;
revoke all on public.mimo_schedules from public, anon, authenticated;

create or replace function public.mimo_validate_schedule_hours(hours integer[])
returns integer[] language plpgsql immutable set search_path = '' as $$
begin
  if hours is null or cardinality(hours) not between 1 and 24 or
    exists (select 1 from unnest(hours) as h where h is null or h < 0 or h > 23) or
    (select count(distinct h) from unnest(hours) as h) <> cardinality(hours)
  then raise exception 'Invalid availability'; end if;
  return array(select h from unnest(hours) as h order by h);
end; $$;
revoke all on function public.mimo_validate_schedule_hours(integer[]) from public, anon, authenticated;

create or replace function public.share_mimo_schedule(proposal_id text, chat_id uuid, memory_data jsonb,
  visit_day date, zone text, available_hours integer[])
returns public.mimo_schedules language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  selected_hours integer[];
  result public.mimo_schedules;
  message public.mimo_chat_messages;
begin
  if not public.mimo_is_chat_member(chat_id) then raise exception 'Not a participant' using errcode = '42501'; end if;
  if proposal_id is null or proposal_id !~ '^[a-zA-Z0-9-]{8,150}$'
    or visit_day is null or not isfinite(visit_day)
    or zone is null or length(zone) > 80 or not exists (select 1 from pg_catalog.pg_timezone_names where name = zone)
    or jsonb_typeof(memory_data) is distinct from 'object'
    or memory_data - array['url','title','source','thumbnailUrl'] <> '{}'::jsonb
    or jsonb_typeof(memory_data->'url') is distinct from 'string'
    or memory_data->>'url' !~ '^https?://[^/@[:space:]]+\.[^/[:space:]]+'
    or length(memory_data->>'url') > 8192
    or jsonb_typeof(memory_data->'title') is distinct from 'string'
    or length(btrim(memory_data->>'title')) not between 1 and 120
    or jsonb_typeof(memory_data->'source') is distinct from 'string'
    or length(memory_data->>'source') not between 1 and 255
    or (memory_data ? 'thumbnailUrl' and (jsonb_typeof(memory_data->'thumbnailUrl') is distinct from 'string'
      or memory_data->>'thumbnailUrl' !~ '^https://' or length(memory_data->>'thumbnailUrl') > 2048))
  then raise exception 'Invalid schedule'; end if;
  selected_hours := public.mimo_validate_schedule_hours(available_hours);
  perform 1 from public.mimo_chat_rooms where id = chat_id for update;
  select * into result from public.mimo_schedules where id = proposal_id;
  if found then
    if result.room_id <> chat_id or result.created_by <> viewer or result.visit_date <> visit_day
      or result.time_zone <> zone or result.memory <> memory_data
    then raise exception 'Schedule identity reused'; end if;
    return result;
  end if;
  if visit_day < (now() at time zone zone)::date then raise exception 'Invalid visit date'; end if;

  insert into public.mimo_schedules(id, room_id, created_by, memory, visit_date, time_zone, organizer_hours)
    values(proposal_id, chat_id, viewer, memory_data, visit_day, zone, selected_hours) returning * into result;
  message := public.send_mimo_message(chat_id,
    left(memory_data->>'title', 120) || ' · 가능 시간을 공유했어요', 'schedule-' || proposal_id);
  if message.link_share is not null or (message.schedule_id is not null and message.schedule_id <> proposal_id)
    then raise exception 'Message identity reused'; end if;
  update public.mimo_chat_messages set schedule_id = proposal_id where seq = message.seq;
  return result;
end; $$;

create or replace function public.get_mimo_schedule(proposal_id text)
returns public.mimo_schedules language plpgsql stable security definer set search_path = '' as $$
declare result public.mimo_schedules;
begin
  select * into result from public.mimo_schedules where id = proposal_id;
  if not found or not public.mimo_is_chat_member(result.room_id)
    then raise exception 'Not a participant' using errcode = '42501'; end if;
  return result;
end; $$;

create or replace function public.set_mimo_schedule_hours(proposal_id text, available_hours integer[])
returns public.mimo_schedules language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  result public.mimo_schedules;
  selected_hours integer[];
begin
  result := public.get_mimo_schedule(proposal_id);
  selected_hours := public.mimo_validate_schedule_hours(available_hours);
  update public.mimo_schedules
    set organizer_hours = case when created_by = viewer then selected_hours else organizer_hours end,
        guest_hours = case when created_by = viewer then guest_hours else selected_hours end
    where id = proposal_id returning * into result;
  return result;
end; $$;

revoke all on function public.share_mimo_schedule(text, uuid, jsonb, date, text, integer[]),
  public.get_mimo_schedule(text), public.set_mimo_schedule_hours(text, integer[]) from public, anon;
grant execute on function public.share_mimo_schedule(text, uuid, jsonb, date, text, integer[]),
  public.get_mimo_schedule(text), public.set_mimo_schedule_hours(text, integer[]) to authenticated;
notify pgrst, 'reload schema';
commit;
