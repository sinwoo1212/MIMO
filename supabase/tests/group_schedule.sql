-- Disposable database with the chat, sharing, and scheduling migrations applied.
insert into public.mimo_friendships(user_low,user_high)
values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000004') on conflict do nothing;
select set_config('test.schedule_group_3','20000000-0000-0000-0000-000000000003',false);
select set_config('test.schedule_group_4','20000000-0000-0000-0000-000000000004',false);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select public.start_mimo_chat(array['00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003']::uuid[],
  current_setting('test.schedule_group_3')::uuid);
select public.start_mimo_chat(array['00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003',
  '00000000-0000-0000-0000-000000000004']::uuid[], current_setting('test.schedule_group_4')::uuid);

do $$
declare three uuid := current_setting('test.schedule_group_3')::uuid; four uuid := current_setting('test.schedule_group_4')::uuid;
  memory jsonb := '{"url":"https://example.com/group-schedule","title":"Group visit","source":"example.com"}';
  visit date := (now() at time zone 'Asia/Seoul')::date + 2;
  shared uuid;
begin
  shared := (public.send_mimo_link(three, memory->>'url', 'group-schedule-link001',
    (memory - 'source') || '{"note":"","tags":["가고 싶어"]}')).shared_memory_id;
  perform set_config('test.group_schedule_memory', shared::text, false);
  perform public.share_mimo_linked_schedule('group-three-first', three, memory, visit, 'Asia/Seoul', array[14,15], shared, null, null);
  perform public.share_mimo_linked_schedule('group-three-first', three, memory, visit, 'Asia/Seoul', array[14,15], shared, null, null);
  perform public.share_mimo_linked_schedule('group-four-first', four, memory, visit, 'Asia/Seoul', array[14,15], null, 'group-local-key', null);
  perform public.share_mimo_schedule('group-four-cancel', four, memory, visit, 'Asia/Seoul', array[14,15]);
  perform public.share_mimo_schedule('group-four-all-accept', four, memory, visit, 'Asia/Seoul', array[14]);
  assert (select count(*) from public.get_mimo_messages(three) where schedule_id = 'group-three-first') = 1;
  assert (select count(*) from jsonb_object_keys((public.get_mimo_schedule('group-three-first')).group_participants)) = 3;
  assert (select count(*) from jsonb_object_keys((public.get_mimo_schedule('group-four-first')).group_participants)) = 4;
  assert (select count(*) from public.get_mimo_memory_schedules(null, null, 'group-local-key')) = 1;
  begin
    perform public.propose_mimo_schedule_time('group-three-first', 840, 0);
    raise exception 'incomplete availability allowed a proposal';
  exception when sqlstate 'M0001' then null; end;
end;
$$;

set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select public.set_mimo_schedule_hours('group-three-first', array[14,15]);
select public.set_mimo_schedule_hours('group-four-first', array[14,15]);
select public.set_mimo_schedule_hours('group-four-all-accept', array[14]);
select public.chat_assert((select count(*) from public.get_mimo_memory_schedules(
  current_setting('test.group_schedule_memory')::uuid, current_setting('test.schedule_group_3')::uuid, null)) = 1,
  'shared memory resolves the group schedule for another participant');
do $$ begin
  perform public.propose_mimo_schedule_time('group-three-first', 840, 0);
  raise exception 'non-organizer proposed';
exception when insufficient_privilege then null; end; $$;

set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
select public.set_mimo_schedule_hours('group-three-first', array[16]);
select public.set_mimo_schedule_hours('group-four-first', array[14]);
select public.set_mimo_schedule_hours('group-four-all-accept', array[14]);
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
do $$ begin
  perform public.propose_mimo_schedule_time('group-three-first', 840, 0);
  raise exception 'non-overlap allowed a proposal';
exception when sqlstate 'M0001' then null; end; $$;

set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
select public.set_mimo_schedule_hours('group-three-first', array[14,15]);
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select public.propose_mimo_schedule_time('group-three-first', 840, 0);
select public.propose_mimo_schedule_time('group-three-first', 840, 0);
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select public.chat_assert((public.accept_mimo_schedule_time('group-three-first', 1)).confirmed_at is null, 'one acceptance is insufficient');
select public.set_mimo_schedule_hours('group-three-first', array[15]);
select public.chat_assert((public.get_mimo_schedule('group-three-first')).proposed_start is null, 'hours invalidated the proposal');

set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select public.propose_mimo_schedule_time('group-three-first', 900, 2);
select public.propose_mimo_schedule_time('group-three-first', 930, 3);
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
do $$ begin
  perform public.accept_mimo_schedule_time('group-three-first', 3);
  raise exception 'old proposal accepted';
exception when sqlstate 'M0001' then null; end; $$;
select public.chat_assert((public.accept_mimo_schedule_time('group-three-first', 4)).confirmed_at is null,
  'acceptance on the invalidated proposal is excluded');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select public.chat_assert((public.accept_mimo_schedule_time('group-three-first', 4)).confirmed_at is not null,
  'last acceptance confirms');
select public.accept_mimo_schedule_time('group-three-first', 4);
select public.chat_assert((select count(*) from public.get_mimo_messages(current_setting('test.schedule_group_3')::uuid)
  where schedule_id = 'group-three-first' and body like '일정 확정%' and body like '%15:30%') = 1, 'one confirmation with local time');

set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000004';
select public.set_mimo_schedule_hours('group-four-first', array[14]);
select public.set_mimo_schedule_hours('group-four-all-accept', array[14]);
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select public.propose_mimo_schedule_time('group-four-first', 840, 0);
select public.propose_mimo_schedule_time('group-four-all-accept', 840, 0);
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select public.accept_mimo_schedule_time('group-four-first', 1);
select public.accept_mimo_schedule_time('group-four-all-accept', 1);
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
select public.chat_assert((public.accept_mimo_schedule_time('group-four-first', 1)).confirmed_at is null,
  'four-person schedule needs three acceptances');
select public.chat_assert((public.accept_mimo_schedule_time('group-four-all-accept', 1)).confirmed_at is null,
  'four-person schedule stays open before the last acceptance');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000004';
select public.chat_assert((public.accept_mimo_schedule_time('group-four-all-accept', 1)).confirmed_at is not null,
  'four-person schedule confirms on the third acceptance');
select public.leave_mimo_group_chat(current_setting('test.schedule_group_4')::uuid);
reset role;
insert into public.mimo_chat_members(room_id,user_id)
  values(current_setting('test.schedule_group_4')::uuid,'00000000-0000-0000-0000-000000000005');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000005';
select public.chat_assert((select count(*) from public.get_mimo_chat_schedules(current_setting('test.schedule_group_4')::uuid,
  array['group-four-first', 'group-four-cancel'])) = 0, 'late joiner does not see schedule details');
do $$ begin
  perform public.set_mimo_schedule_hours('group-four-cancel', array[14]);
  raise exception 'late joiner could submit hours';
exception when insufficient_privilege then null; end; $$;
do $$ begin
  perform public.accept_mimo_schedule_time('group-three-first', 4);
  raise exception 'outsider accepted';
exception when insufficient_privilege then null; end; $$;

set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select public.chat_assert((public.get_mimo_schedule('group-four-first')).confirmed_at is not null,
  'remaining acceptances confirm after a participant leaves');
select public.leave_mimo_group_chat(current_setting('test.schedule_group_4')::uuid);
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select public.chat_assert((public.get_mimo_schedule('group-four-cancel')).cancelled_at is not null,
  'organizer departure cancels a pending schedule');
select public.chat_assert((select count(*) from jsonb_object_keys((public.get_mimo_schedule('group-four-first')).group_participants)) = 3,
  'confirmed roster stays intact after organizer departure');
select public.chat_assert((select count(*) from jsonb_object_keys((public.get_mimo_schedule('group-four-all-accept')).group_participants)) = 4,
  'four-person confirmed roster stays intact after two departures');
reset role;
