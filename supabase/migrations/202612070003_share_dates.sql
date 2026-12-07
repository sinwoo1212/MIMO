begin;

create index if not exists mimo_share_history_sender_seq
  on public.mimo_chat_messages (sender_id, seq) where schedule_id is null;

-- Private planning dates, NOT bilateral accepted chat appointments.
-- A room registry ID intentionally cannot be used as the event identity.
create table if not exists public.mimo_share_dates (
  owner_id uuid not null references auth.users(id) on delete cascade,
  message_seq bigint not null references public.mimo_chat_messages(seq) on delete cascade,
  visit_date date check (visit_date between date '1900-01-01' and date '9999-12-31'),
  revision integer not null default 1 check (revision > 0),
  primary key (owner_id, message_seq)
);
alter table public.mimo_share_dates enable row level security;
revoke all on public.mimo_share_dates from public, anon, authenticated;
grant select on public.mimo_share_dates to authenticated;
drop policy if exists mimo_share_dates_read on public.mimo_share_dates;
create policy mimo_share_dates_read on public.mimo_share_dates for select to authenticated using (
  owner_id = (select auth.uid()) and exists (
    select 1 from public.mimo_chat_messages m where m.seq = message_seq
      and m.sender_id = (select auth.uid()) and public.mimo_is_chat_member(m.room_id)
  )
);

create or replace function public.set_mimo_share_date(event_seq bigint, visit_day date, expected_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  event public.mimo_chat_messages;
  result public.mimo_share_dates;
begin
  -- Serialize even the first insert using the immutable event row.
  select * into event from public.mimo_chat_messages m where m.seq = event_seq for update;
  if not found or viewer is null or event.sender_id is distinct from viewer
    or not public.mimo_is_chat_member(event.room_id)
    or event.schedule_id is not null or (event.link_share is null and event.photo_share is null) then
    raise exception 'Not an accessible outgoing share' using errcode = '42501';
  end if;
  select * into result from public.mimo_share_dates where owner_id = viewer and message_seq = event_seq;
  if expected_revision is null or expected_revision <> coalesce(result.revision, 0) then
    raise exception 'Date changed' using errcode = 'M0001';
  end if;
  insert into public.mimo_share_dates (owner_id, message_seq, visit_date, revision)
    values (viewer, event_seq, visit_day, 1)
    on conflict (owner_id, message_seq) do update
      set visit_date = excluded.visit_date, revision = mimo_share_dates.revision + 1
    returning * into result;
  return jsonb_build_object('message_seq', result.message_seq, 'visit_date', result.visit_date, 'revision', result.revision);
end; $$;
revoke all on function public.set_mimo_share_date(bigint, date, integer) from public, anon;
grant execute on function public.set_mimo_share_date(bigint, date, integer) to authenticated;
notify pgrst, 'reload schema';
commit;
