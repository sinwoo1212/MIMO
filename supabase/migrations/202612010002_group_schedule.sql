begin;

alter table public.mimo_schedules
  add column group_name text,
  add column group_participants jsonb,
  add column cancelled_at timestamptz;

-- A group snapshot is part of the schedule row, so availability, acceptances
-- and the proposal version change under the same lock.
drop trigger mimo_schedule_direct_room on public.mimo_schedules;
drop function public.mimo_require_direct_schedule_room();

create function public.mimo_snapshot_schedule_group()
returns trigger language plpgsql set search_path = '' as $$
declare member_count integer;
begin
  if not exists (select 1 from public.mimo_chat_rooms r where r.id = new.room_id and r.user_low is null) then
    return new;
  end if;
  perform 1 from public.mimo_chat_rooms r where r.id = new.room_id for update;
  if not public.mimo_is_chat_member(new.room_id) or new.created_by is distinct from auth.uid()
    then raise exception 'Not a participant' using errcode = '42501'; end if;
  select count(*),
    coalesce(nullif(string_agg(p.name, ', ' order by m.user_id) filter (where m.user_id <> new.created_by), ''), '그룹 채팅'),
    jsonb_object_agg(m.user_id::text, jsonb_build_object('name', p.name,
      'hours', case when m.user_id = new.created_by then new.organizer_hours end))
  into member_count, new.group_name, new.group_participants
  from public.mimo_chat_members m
  cross join lateral (select public.mimo_profile(m.user_id)->>'name' as name) p
  where m.room_id = new.room_id;
  if member_count < 2 then raise exception 'At least two participants required' using errcode = 'M0002'; end if;
  return new;
end;
$$;
create trigger mimo_schedule_group_snapshot before insert on public.mimo_schedules
  for each row execute function public.mimo_snapshot_schedule_group();

create function public.mimo_schedule_visible(s public.mimo_schedules)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.mimo_is_chat_member(s.room_id)
    and (s.group_participants is null or s.group_participants ? auth.uid()::text);
$$;

create or replace function public.get_mimo_schedule(proposal_id text)
returns public.mimo_schedules language plpgsql stable security definer set search_path = '' as $$
declare result public.mimo_schedules;
begin
  select * into result from public.mimo_schedules where id = proposal_id;
  if not found or not public.mimo_schedule_visible(result)
    then raise exception 'Not a participant' using errcode = '42501'; end if;
  return result;
end;
$$;

create or replace function public.get_mimo_chat_schedules(chat_id uuid, schedule_ids text[])
returns setof public.mimo_schedules language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.mimo_is_chat_member(chat_id) then raise exception 'Not a participant' using errcode = '42501'; end if;
  return query select s.* from public.mimo_schedules s
    where s.room_id = chat_id and s.id = any(schedule_ids) and public.mimo_schedule_visible(s);
end;
$$;

create or replace function public.get_mimo_memory_schedules(memory_id uuid, chat_id uuid, local_key text)
returns setof public.mimo_schedules language sql stable security definer set search_path = '' as $$
  with recursive related as (
    select s.id, s.room_id from public.mimo_schedules s
    where public.mimo_schedule_visible(s) and (chat_id is null or s.room_id = chat_id)
      and (case when memory_id is not null then s.shared_memory_id = memory_id and s.room_id = chat_id
        else s.memory_key = local_key and s.created_by = (select auth.uid()) end)
    union
    select s.id, s.room_id from public.mimo_schedules s
    join related r on s.previous_schedule_id = r.id and s.room_id = r.room_id
    where public.mimo_schedule_visible(s)
  )
  select s.* from related r join public.mimo_schedules s on s.id = r.id
  order by s.created_at desc, s.id desc;
$$;

create function public.mimo_lock_group_schedule(schedule_id text)
returns public.mimo_schedules language plpgsql set search_path = '' as $$
declare result public.mimo_schedules;
begin
  -- Share, chat sends, membership exits and group transitions all lock room first.
  perform 1 from public.mimo_chat_rooms r join public.mimo_schedules s on s.room_id = r.id
    where s.id = schedule_id for update of r;
  select * into result from public.mimo_schedules where id = schedule_id for update;
  if not found or result.group_participants is null or not public.mimo_schedule_visible(result)
    then raise exception 'Not a participant' using errcode = '42501'; end if;
  return result;
end;
$$;

create function public.mimo_group_slot_available(participants jsonb, start_minute integer)
returns boolean language sql immutable set search_path = '' as $$
  select start_minute is not null and start_minute between 0 and 1410 and start_minute % 30 = 0
    and not exists (select 1 from jsonb_each(participants) p
      where not coalesce((p.value->'hours') @> jsonb_build_array(start_minute / 60), false));
$$;

create function public.mimo_group_schedule_message(s public.mimo_schedules, confirmed boolean)
returns void language plpgsql set search_path = '' as $$
declare
  start_minute integer := s.proposed_start;
  end_minute integer := start_minute + 30;
  event_key text := case when confirmed then 'confirmed' else 'proposal' end;
  author uuid := case when confirmed and public.mimo_is_chat_member(s.room_id) then auth.uid() else s.created_by end;
  summary text;
begin
  summary := case when confirmed then '일정 확정' else '일정 제안' end || ' · ' ||
    to_char(s.visit_date, 'MM.DD') || ' ' ||
    lpad((start_minute / 60)::text, 2, '0') || ':' || lpad((start_minute % 60)::text, 2, '0') || '–' ||
    lpad((end_minute / 60)::text, 2, '0') || ':' || lpad((end_minute % 60)::text, 2, '0');
  insert into public.mimo_chat_messages(room_id, sender_id, client_id, body,
    schedule_id, schedule_proposal_version, schedule_proposal_start)
  values(s.room_id, author, 'group-schedule-' || event_key || '-' || md5(s.id) || '-' || s.proposal_version,
    summary, s.id, s.proposal_version, start_minute);
end;
$$;

create function public.mimo_confirm_group_when_ready(s public.mimo_schedules)
returns public.mimo_schedules language plpgsql set search_path = '' as $$
declare result public.mimo_schedules := s;
begin
  if s.confirmed_at is null and s.cancelled_at is null and s.proposed_start is not null
    and not exists (select 1 from jsonb_each(s.group_participants) p
      where p.key <> s.created_by::text and (p.value->>'acceptedVersion')::integer is distinct from s.proposal_version) then
    update public.mimo_schedules set confirmed_at = now() where id = s.id returning * into result;
    perform public.mimo_group_schedule_message(result, true);
  end if;
  return result;
end;
$$;

-- Retain the deployed direct transitions and their original behavior.
alter function public.set_mimo_schedule_hours(text,integer[]) rename to mimo_set_direct_schedule_hours;
alter function public.propose_mimo_schedule_time(text,integer,integer) rename to mimo_propose_direct_schedule_time;
alter function public.accept_mimo_schedule_time(text,integer) rename to mimo_accept_direct_schedule_time;
revoke all on function public.mimo_set_direct_schedule_hours(text,integer[]),
  public.mimo_propose_direct_schedule_time(text,integer,integer), public.mimo_accept_direct_schedule_time(text,integer)
  from public, anon, authenticated;

create function public.set_mimo_schedule_hours(proposal_id text, available_hours integer[])
returns public.mimo_schedules language plpgsql security definer set search_path = '' as $$
declare viewer text := auth.uid()::text; result public.mimo_schedules; selected_hours integer[]; invalidate boolean;
begin
  if not exists(select 1 from public.mimo_schedules where id = proposal_id and group_participants is not null)
    then return public.mimo_set_direct_schedule_hours(proposal_id, available_hours); end if;
  result := public.mimo_lock_group_schedule(proposal_id);
  selected_hours := public.mimo_validate_schedule_hours(available_hours);
  if (result.group_participants->viewer->'hours') = to_jsonb(selected_hours) then return result; end if;
  if result.confirmed_at is not null or result.cancelled_at is not null
    then raise exception 'Proposal changed' using errcode = 'M0001'; end if;
  invalidate := result.proposed_start is not null and not (result.proposed_start / 60 = any(selected_hours));
  update public.mimo_schedules set
    group_participants = jsonb_set(group_participants, array[viewer, 'hours'], to_jsonb(selected_hours)),
    organizer_hours = case when created_by = auth.uid() then selected_hours else organizer_hours end,
    proposed_start = case when not invalidate then proposed_start end,
    proposed_by = case when not invalidate then proposed_by end,
    proposal_version = proposal_version + case when invalidate then 1 else 0 end
    where id = proposal_id returning * into result;
  return result;
end;
$$;

create function public.propose_mimo_schedule_time(proposal_id text, start_minute integer, expected_version integer)
returns public.mimo_schedules language plpgsql security definer set search_path = '' as $$
declare viewer uuid := auth.uid(); result public.mimo_schedules;
begin
  if not exists(select 1 from public.mimo_schedules where id = proposal_id and group_participants is not null)
    then return public.mimo_propose_direct_schedule_time(proposal_id, start_minute, expected_version); end if;
  result := public.mimo_lock_group_schedule(proposal_id);
  if result.created_by <> viewer then raise exception 'Only organizer can propose' using errcode = '42501'; end if;
  if not public.mimo_group_slot_available(result.group_participants, start_minute)
    then raise exception 'Availability changed' using errcode = 'M0001'; end if;
  if result.proposed_start = start_minute and
    (expected_version = result.proposal_version or expected_version = result.proposal_version - 1) then return result; end if;
  if result.confirmed_at is not null or result.cancelled_at is not null or result.proposal_version is distinct from expected_version
    then raise exception 'Proposal changed' using errcode = 'M0001'; end if;
  update public.mimo_schedules set proposed_start = start_minute, proposed_by = viewer, proposal_version = proposal_version + 1
    where id = proposal_id returning * into result;
  perform public.mimo_group_schedule_message(result, false);
  return result;
end;
$$;

create or replace function public.propose_mimo_schedule_time(proposal_id text, start_minute integer)
returns public.mimo_schedules language sql security definer set search_path = '' as $$
  select public.propose_mimo_schedule_time(proposal_id, start_minute, null);
$$;

create function public.accept_mimo_schedule_time(proposal_id text, version integer)
returns public.mimo_schedules language plpgsql security definer set search_path = '' as $$
declare viewer uuid := auth.uid(); result public.mimo_schedules;
begin
  if not exists(select 1 from public.mimo_schedules where id = proposal_id and group_participants is not null)
    then return public.mimo_accept_direct_schedule_time(proposal_id, version); end if;
  result := public.mimo_lock_group_schedule(proposal_id);
  if result.created_by = viewer then raise exception 'Organizer cannot accept' using errcode = '42501'; end if;
  if result.cancelled_at is not null or result.proposal_version is distinct from version
    or not public.mimo_group_slot_available(result.group_participants, result.proposed_start)
    then raise exception 'Proposal changed' using errcode = 'M0001'; end if;
  if result.confirmed_at is not null then return result; end if;
  update public.mimo_schedules set group_participants =
    jsonb_set(group_participants, array[viewer::text, 'acceptedVersion'], to_jsonb(version))
    where id = proposal_id returning * into result;
  return public.mimo_confirm_group_when_ready(result);
end;
$$;

create function public.mimo_schedule_member_left()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s public.mimo_schedules;
begin
  perform 1 from public.mimo_chat_rooms where id = old.room_id and user_low is null for update;
  if not found then return old; end if;
  for s in select * from public.mimo_schedules where room_id = old.room_id
    and group_participants ? old.user_id::text and confirmed_at is null and cancelled_at is null for update
  loop
    if s.created_by = old.user_id or (select count(*) from jsonb_object_keys(s.group_participants)) <= 2 then
      update public.mimo_schedules set cancelled_at = now(), proposed_start = null, proposed_by = null,
        group_participants = group_participants - old.user_id::text,
        proposal_version = proposal_version + 1 where id = s.id;
    else
      update public.mimo_schedules set group_participants = group_participants - old.user_id::text
        where id = s.id returning * into s;
      perform public.mimo_confirm_group_when_ready(s);
    end if;
  end loop;
  return old;
end;
$$;
create trigger mimo_group_schedule_member_left after delete on public.mimo_chat_members
  for each row execute function public.mimo_schedule_member_left();

revoke all on function public.mimo_snapshot_schedule_group(), public.mimo_schedule_visible(public.mimo_schedules),
  public.mimo_lock_group_schedule(text), public.mimo_group_slot_available(jsonb,integer),
  public.mimo_group_schedule_message(public.mimo_schedules,boolean),
  public.mimo_confirm_group_when_ready(public.mimo_schedules), public.mimo_schedule_member_left()
  from public, anon, authenticated;
revoke all on function public.set_mimo_schedule_hours(text,integer[]),
  public.propose_mimo_schedule_time(text,integer,integer), public.accept_mimo_schedule_time(text,integer) from public, anon;
grant execute on function public.set_mimo_schedule_hours(text,integer[]),
  public.propose_mimo_schedule_time(text,integer,integer), public.accept_mimo_schedule_time(text,integer) to authenticated;
notify pgrst, 'reload schema';
commit;
