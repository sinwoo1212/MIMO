begin;
alter table public.mimo_schedules
  add column if not exists shared_memory_id uuid references public.mimo_shared_memories(id) on delete set null,
  add column if not exists memory_key text,
  add column if not exists previous_schedule_id text references public.mimo_schedules(id) on delete set null;

alter table public.mimo_chat_messages
  add column if not exists schedule_proposal_version integer,
  add column if not exists schedule_proposal_start integer;

create index if not exists mimo_schedule_shared_memory_idx on public.mimo_schedules(room_id, shared_memory_id);
create index if not exists mimo_schedule_previous_idx on public.mimo_schedules(previous_schedule_id);
create index if not exists mimo_schedule_memory_key_idx on public.mimo_schedules(created_by, memory_key);

-- Legacy schedules have no memory identity. Only recover an unambiguous match in their own room.
with candidates as (
  select s.id, min(m.id::text)::uuid as memory_id
  from public.mimo_schedules s join public.mimo_shared_memories m
    on m.room_id = s.room_id and m.link_data->>'url' = s.memory->>'url'
  where s.shared_memory_id is null and s.memory_key is null and s.previous_schedule_id is null
  group by s.id having count(*) = 1
)
update public.mimo_schedules s set shared_memory_id = candidates.memory_id
from candidates where candidates.id = s.id;

create or replace function public.get_mimo_memory_schedules(memory_id uuid, chat_id uuid, local_key text)
returns setof public.mimo_schedules language sql stable security definer set search_path = '' as $$
  with recursive related as (
    select s.id, s.room_id from public.mimo_schedules s
    where public.mimo_is_chat_member(s.room_id)
      and (chat_id is null or s.room_id = chat_id)
      and (case when memory_id is not null then s.shared_memory_id = memory_id and s.room_id = chat_id
        else s.memory_key = local_key and s.created_by = (select auth.uid()) end)
    union
    select s.id, s.room_id from public.mimo_schedules s
    join related r on s.previous_schedule_id = r.id and s.room_id = r.room_id
  )
  select s.* from related r join public.mimo_schedules s on s.id = r.id
  order by s.created_at desc, s.id desc;
$$;

create or replace function public.share_mimo_linked_schedule(
  proposal_id text, chat_id uuid, memory_data jsonb, visit_day date, zone text, available_hours integer[],
  memory_id uuid, local_key text, previous_id text
)
returns public.mimo_schedules language plpgsql security definer set search_path = '' as $$
declare result public.mimo_schedules; parent public.mimo_schedules; linked_id uuid := memory_id; linked_key text := local_key; already_exists boolean;
begin
  if not public.mimo_is_chat_member(chat_id) then raise exception 'Not a participant' using errcode = '42501'; end if;
  perform 1 from public.mimo_chat_rooms where id = chat_id for update;
  if previous_id is not null then
    if previous_id = proposal_id then raise exception 'Invalid previous schedule' using errcode = '42501'; end if;
    select * into parent from public.mimo_schedules where id = previous_id and room_id = chat_id;
    if not found or parent.memory->>'url' is distinct from memory_data->>'url'
      then raise exception 'Invalid previous schedule' using errcode = '42501'; end if;
    linked_id := parent.shared_memory_id;
    linked_key := case when parent.created_by = (select auth.uid()) then parent.memory_key end;
  end if;
  if linked_id is not null then
    if not exists (select 1 from public.mimo_shared_memories m where m.id = linked_id and m.room_id = chat_id
      and m.link_data->>'url' = memory_data->>'url')
      then raise exception 'Memory does not belong to this chat' using errcode = '42501'; end if;
  elsif previous_id is null then
    select min(m.id::text)::uuid into linked_id from public.mimo_shared_memories m
    where m.room_id = chat_id and m.link_data->>'url' = memory_data->>'url' having count(*) = 1;
  end if;
  if linked_key is not null and length(linked_key) not between 1 and 160 then raise exception 'Invalid memory identity'; end if;

  already_exists := exists (select 1 from public.mimo_schedules where id = proposal_id);
  result := public.share_mimo_schedule(proposal_id, chat_id, memory_data, visit_day, zone, available_hours);
  if already_exists then
    if (memory_id is not null and previous_id is null and result.shared_memory_id is distinct from linked_id)
      or (result.memory_key, result.previous_schedule_id) is distinct from (linked_key, previous_id)
      then raise exception 'Schedule memory identity reused'; end if;
    return result;
  end if;
  update public.mimo_schedules set shared_memory_id = linked_id, memory_key = linked_key, previous_schedule_id = previous_id
    where id = proposal_id returning * into result;
  return result;
end; $$;

create or replace function public.propose_mimo_schedule_time(proposal_id text, start_minute integer, expected_version integer)
returns public.mimo_schedules language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  result public.mimo_schedules;
  message public.mimo_chat_messages;
  room uuid;
  summary text;
  message_key text;
begin
  select room_id into room from public.mimo_schedules where id = proposal_id;
  if not found or not public.mimo_is_chat_member(room)
    then raise exception 'Not a participant' using errcode = '42501'; end if;
  perform 1 from public.mimo_chat_rooms where id = room for update;
  select * into strict result from public.mimo_schedules where id = proposal_id for update;
  if start_minute is null or start_minute not between 0 and 1410 or start_minute % 30 <> 0
    or not coalesce(start_minute / 60 = any(result.organizer_hours), false)
    or not coalesce(start_minute / 60 = any(result.guest_hours), false)
    then raise exception 'Availability changed' using errcode = 'M0001'; end if;
  if (result.proposed_start, result.proposed_by) = (start_minute, viewer) then return result; end if;
  if result.confirmed_at is not null or (result.proposed_by is not null and result.proposed_by <> viewer)
    or (expected_version is not null and result.proposal_version <> expected_version)
    then raise exception 'Proposal changed' using errcode = 'M0001'; end if;
  update public.mimo_schedules set proposed_start = start_minute, proposed_by = viewer,
    proposal_version = proposal_version + 1 where id = proposal_id returning * into result;

  summary := '일정 제안 · ' || to_char(result.visit_date, 'MM.DD') || ' ' ||
    lpad((start_minute / 60)::text, 2, '0') || ':' || lpad((start_minute % 60)::text, 2, '0') || '–' ||
    lpad(((start_minute + 30) / 60)::text, 2, '0') || ':' || lpad(((start_minute + 30) % 60)::text, 2, '0');
  message_key := 'proposal-' || md5(proposal_id) || '-' || result.proposal_version;
  if exists (select 1 from public.mimo_chat_messages where sender_id = viewer and client_id = message_key)
    then raise exception 'Proposal message identity reused'; end if;
  message := public.send_mimo_message(room, summary, message_key);
  if message.link_share is not null or message.photo_share is not null or message.schedule_id is not null
    then raise exception 'Proposal message identity reused'; end if;
  update public.mimo_chat_messages set schedule_id = proposal_id,
    schedule_proposal_version = result.proposal_version, schedule_proposal_start = start_minute where seq = message.seq;
  return result;
end; $$;

create or replace function public.propose_mimo_schedule_time(proposal_id text, start_minute integer)
returns public.mimo_schedules language sql security definer set search_path = '' as $$
  select public.propose_mimo_schedule_time(proposal_id, start_minute, null);
$$;

revoke all on function public.get_mimo_memory_schedules(uuid,uuid,text),
  public.share_mimo_linked_schedule(text,uuid,jsonb,date,text,integer[],uuid,text,text),
  public.propose_mimo_schedule_time(text,integer,integer) from public, anon;
grant execute on function public.get_mimo_memory_schedules(uuid,uuid,text),
  public.share_mimo_linked_schedule(text,uuid,jsonb,date,text,integer[],uuid,text,text),
  public.propose_mimo_schedule_time(text,integer,integer) to authenticated;
notify pgrst, 'reload schema';
commit;
