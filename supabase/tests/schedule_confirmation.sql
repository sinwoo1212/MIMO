begin;
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  room uuid := (select id from public.mimo_chat_rooms where user_low=auth.uid()
    and user_high='00000000-0000-0000-0000-000000000002');
  result public.mimo_schedules;
begin
  result := public.share_mimo_schedule('schedule-confirm-test', room,
    '{"title":"Cafe","source":"example.com","url":"https://example.com/"}',
    (now() at time zone 'Asia/Seoul')::date + 1, 'Asia/Seoul', array[14,15,16]);
  assert result.proposed_start is null and result.confirmed_at is null and result.guest_hours is null;
  assert (select count(*) from public.get_mimo_chat_schedules(room, array[result.id,'unknown-id'])) = 1;
  perform set_config('mimo.schedule_test_room', room::text, true);
  assert (select count(*) from public.get_mimo_messages(room) where schedule_id = result.id) = 1;
  begin
    perform public.propose_mimo_schedule_time(result.id, 900);
    raise exception 'proposed without both participants';
  exception when sqlstate 'M0001' then null; end;
end; $$;

set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
select public.set_mimo_schedule_hours('schedule-confirm-test', array[15,16,17]);

set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare result public.mimo_schedules;
begin
  begin
    perform public.propose_mimo_schedule_time('schedule-confirm-test', 899);
    raise exception 'proposed outside the shared time';
  exception when sqlstate 'M0001' then null; end;
  result := public.propose_mimo_schedule_time('schedule-confirm-test', 900);
  assert result.proposed_start = 900 and result.proposal_version = 1 and result.confirmed_at is null;
  assert public.propose_mimo_schedule_time(result.id, 900) = result;
  begin
    perform public.accept_mimo_schedule_time(result.id, 1);
    raise exception 'accepted own proposal';
  exception when insufficient_privilege then null; end;
end; $$;

set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
do $$
declare result public.mimo_schedules;
begin
  result := public.set_mimo_schedule_hours('schedule-confirm-test', array[16,17]);
  assert result.proposed_start is null and result.proposal_version = 2;
  begin
    perform public.accept_mimo_schedule_time(result.id, 1);
    raise exception 'accepted an outdated proposal';
  exception when sqlstate 'M0001' then null; end;
  result := public.propose_mimo_schedule_time(result.id, 990);
  assert result.proposed_by = auth.uid() and result.proposal_version = 3 and result.confirmed_at is null;
end; $$;

set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare result public.mimo_schedules;
begin
  result := public.accept_mimo_schedule_time('schedule-confirm-test', 3);
  assert result.proposed_start = 990 and result.confirmed_at is not null;
  assert public.accept_mimo_schedule_time(result.id, 3) = result;
  begin
    perform public.set_mimo_schedule_hours(result.id, array[14]);
    raise exception 'edited confirmed availability';
  exception when sqlstate 'M0001' then null; end;
end; $$;

set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000003';
do $$
begin
  begin
    perform public.get_mimo_chat_schedules(current_setting('mimo.schedule_test_room')::uuid, array['schedule-confirm-test']);
    raise exception 'outsider listed schedules';
  exception when insufficient_privilege then null; end;
  begin
    perform public.propose_mimo_schedule_time('schedule-confirm-test', 960);
    raise exception 'outsider proposed';
  exception when insufficient_privilege then null; end;
  begin
    perform public.accept_mimo_schedule_time('schedule-confirm-test', 3);
    raise exception 'outsider accepted';
  exception when insufficient_privilege then null; end;
end; $$;
rollback;
