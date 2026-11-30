begin;

alter table public.mimo_schedules
  add column if not exists proposed_start integer,
  add column if not exists proposed_by uuid references auth.users(id) on delete cascade,
  add column if not exists proposal_version integer not null default 0,
  add column if not exists confirmed_at timestamptz;

create or replace function public.get_mimo_chat_schedules(chat_id uuid, schedule_ids text[])
returns setof public.mimo_schedules language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.mimo_is_chat_member(chat_id)
    then raise exception 'Not a participant' using errcode = '42501'; end if;
  return query select s.* from public.mimo_schedules s
    where s.room_id = chat_id and s.id = any(schedule_ids);
end; $$;

create or replace function public.propose_mimo_schedule_time(proposal_id text, start_minute integer)
returns public.mimo_schedules language plpgsql security definer set search_path = '' as $$
declare viewer uuid := auth.uid(); result public.mimo_schedules;
begin
  select * into result from public.mimo_schedules where id = proposal_id for update;
  if not found or not public.mimo_is_chat_member(result.room_id)
    then raise exception 'Not a participant' using errcode = '42501'; end if;
  -- Each stored slot is a full local hour. An aligned 30-minute proposal fits in one slot.
  if start_minute is null or start_minute not between 0 and 1410 or start_minute % 30 <> 0
    or not coalesce(start_minute / 60 = any(result.organizer_hours), false)
    or not coalesce(start_minute / 60 = any(result.guest_hours), false)
    then raise exception 'Availability changed' using errcode = 'M0001'; end if;
  if (result.proposed_start, result.proposed_by) = (start_minute, viewer) then return result; end if;
  if result.confirmed_at is not null or (result.proposed_by is not null and result.proposed_by <> viewer)
    then raise exception 'Proposal changed' using errcode = 'M0001'; end if;
  update public.mimo_schedules set proposed_start = start_minute, proposed_by = viewer,
    proposal_version = proposal_version + 1 where id = proposal_id returning * into result;
  return result;
end; $$;

create or replace function public.accept_mimo_schedule_time(proposal_id text, version integer)
returns public.mimo_schedules language plpgsql security definer set search_path = '' as $$
declare viewer uuid := auth.uid(); result public.mimo_schedules;
begin
  select * into result from public.mimo_schedules where id = proposal_id for update;
  if not found or not public.mimo_is_chat_member(result.room_id) or result.proposed_by = viewer
    then raise exception 'Not allowed to accept' using errcode = '42501'; end if;
  if result.proposed_start is null or result.proposal_version is distinct from version
    or not coalesce(result.proposed_start / 60 = any(result.organizer_hours), false)
    or not coalesce(result.proposed_start / 60 = any(result.guest_hours), false)
    then raise exception 'Proposal changed' using errcode = 'M0001'; end if;
  if result.confirmed_at is not null then return result; end if;
  update public.mimo_schedules set confirmed_at = now() where id = proposal_id returning * into result;
  return result;
end; $$;

create or replace function public.set_mimo_schedule_hours(proposal_id text, available_hours integer[])
returns public.mimo_schedules language plpgsql security definer set search_path = '' as $$
declare viewer uuid := auth.uid(); result public.mimo_schedules; selected_hours integer[];
begin
  select * into result from public.mimo_schedules where id = proposal_id for update;
  if not found or not public.mimo_is_chat_member(result.room_id)
    then raise exception 'Not a participant' using errcode = '42501'; end if;
  selected_hours := public.mimo_validate_schedule_hours(available_hours);
  if selected_hours is not distinct from
    (case when result.created_by = viewer then result.organizer_hours else result.guest_hours end)
    then return result; end if;
  if result.confirmed_at is not null then raise exception 'Proposal changed' using errcode = 'M0001'; end if;
  update public.mimo_schedules
    set organizer_hours = case when created_by = viewer then selected_hours else organizer_hours end,
        guest_hours = case when created_by = viewer then guest_hours else selected_hours end,
        proposed_start = case when proposed_start / 60 = any(selected_hours) then proposed_start end,
        proposed_by = case when proposed_start / 60 = any(selected_hours) then proposed_by end,
        proposal_version = case when proposed_start is not null and not (proposed_start / 60 = any(selected_hours))
          then proposal_version + 1 else proposal_version end
    where id = proposal_id returning * into result;
  return result;
end; $$;

revoke all on function public.get_mimo_chat_schedules(uuid, text[]),
  public.propose_mimo_schedule_time(text, integer), public.accept_mimo_schedule_time(text, integer)
  from public, anon;
grant execute on function public.get_mimo_chat_schedules(uuid, text[]),
  public.propose_mimo_schedule_time(text, integer), public.accept_mimo_schedule_time(text, integer)
  to authenticated;
notify pgrst, 'reload schema';
commit;
