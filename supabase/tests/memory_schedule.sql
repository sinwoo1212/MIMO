begin;
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  room uuid := (select id from public.mimo_chat_rooms where user_low='00000000-0000-0000-0000-000000000001'
    and user_high='00000000-0000-0000-0000-000000000002');
  memory jsonb := '{"title":"기억","source":"example.com","url":"https://example.com/"}';
  day date := (now() at time zone 'Asia/Seoul')::date + 1;
  proposal public.mimo_schedules;
begin
  proposal := public.share_mimo_schedule('schedule-test-1', room, memory, day, 'Asia/Seoul', array[23, 0, 2]);
  assert proposal.organizer_hours = array[0, 2, 23] and proposal.guest_hours is null;
  assert public.share_mimo_schedule('schedule-test-1', room, memory, day, 'Asia/Seoul', array[23, 0, 2]) = proposal;
  assert (select count(*) from public.get_mimo_messages(room) where schedule_id = proposal.id) = 1;
  begin
    perform public.set_mimo_schedule_hours(proposal.id, array[24]);
    raise exception 'accepted an invalid hour';
  exception when raise_exception then
    if sqlerrm <> 'Invalid availability' then raise; end if;
  end;
  begin
    perform public.share_mimo_schedule('schedule-test-1', room, memory, day + 1, 'Asia/Seoul', array[23]);
    raise exception 'accepted a different date for the same proposal';
  exception when raise_exception then
    if sqlerrm <> 'Schedule identity reused' then raise; end if;
  end;
end; $$;

set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
do $$ declare proposal public.mimo_schedules; begin
  proposal := public.get_mimo_schedule('schedule-test-1');
  assert proposal.guest_hours is null;
  proposal := public.set_mimo_schedule_hours(proposal.id, array[1, 2]);
  assert proposal.organizer_hours = array[0, 2, 23] and proposal.guest_hours = array[1, 2];
end; $$;

set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$ declare proposal public.mimo_schedules; begin
  proposal := public.set_mimo_schedule_hours('schedule-test-1', array[3, 23]);
  assert proposal.organizer_hours = array[3, 23] and proposal.guest_hours = array[1, 2];
  assert not has_table_privilege('authenticated', 'public.mimo_schedules', 'SELECT');
end; $$;

set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000003';
do $$ begin
  begin
    perform public.get_mimo_schedule('schedule-test-1');
    raise exception 'outsider read succeeded';
  exception when insufficient_privilege then null; end;
  begin
    perform public.set_mimo_schedule_hours('schedule-test-1', array[0]);
    raise exception 'outsider update succeeded';
  exception when insufficient_privilege then null; end;
end; $$;
rollback;
