begin;
insert into public.mimo_friendships(user_low,user_high)
values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003') on conflict do nothing;
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  room_a uuid := (select id from public.mimo_chat_rooms where user_low = auth.uid()
    and user_high = '00000000-0000-0000-0000-000000000002');
  room_b uuid := (select id from public.mimo_chat_rooms where user_low = auth.uid()
    and user_high = '00000000-0000-0000-0000-000000000003');
  value jsonb := '{"title":"Cafe","source":"example.com","url":"https://example.com/"}';
  link jsonb := '{"title":"Cafe","url":"https://example.com/","note":"","tags":["가고 싶어"]}';
  day date := (now() at time zone 'Asia/Seoul')::date + 1;
  m_a public.mimo_chat_messages;
  m_b public.mimo_chat_messages;
begin
  m_a := public.send_mimo_link(room_a, 'https://example.com/', 'memory-link-test-a', link);
  m_b := public.send_mimo_link(room_b, 'https://example.com/', 'memory-link-test-b', link);
  perform set_config('mimo.room_a', room_a::text, true);
  perform set_config('mimo.room_b', room_b::text, true);
  perform set_config('mimo.memory_a', m_a.shared_memory_id::text, true);
  perform set_config('mimo.memory_b', m_b.shared_memory_id::text, true);
  assert not exists(select 1 from public.get_mimo_memory_schedules(m_a.shared_memory_id, room_a, null));
  perform public.share_mimo_linked_schedule('schedule-thread-a', room_a, value, day, 'Asia/Seoul', array[14,15],
    m_a.shared_memory_id, 'saved-cafe', null);
  perform public.share_mimo_linked_schedule('schedule-thread-b', room_b, value, day + 1, 'Asia/Seoul', array[16],
    m_b.shared_memory_id, 'saved-cafe', null);
  assert (select array_agg(id) from public.get_mimo_memory_schedules(m_a.shared_memory_id, room_a, null)) = array['schedule-thread-a'];
  assert (select array_agg(id) from public.get_mimo_memory_schedules(m_b.shared_memory_id, room_b, null)) = array['schedule-thread-b'];
  assert not exists (select 1 from public.get_mimo_memory_schedules(m_a.shared_memory_id, room_b, null));
  assert (select count(*) from public.get_mimo_memory_schedules(null, null, 'saved-cafe')) = 2;
  begin
    perform public.share_mimo_linked_schedule('thread-invalid-room', room_b, value, day, 'Asia/Seoul', array[15],
      m_a.shared_memory_id, null, null);
    raise exception 'Wrong-room shared memory was accepted';
  exception when insufficient_privilege then null; end;
end; $$;

set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
select public.set_mimo_schedule_hours('schedule-thread-a', array[15,16]);
set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  room uuid := current_setting('mimo.room_a')::uuid;
  result public.mimo_schedules;
begin
  result := public.propose_mimo_schedule_time('schedule-thread-a', 900, 0);
  assert result.proposal_version = 1 and result.confirmed_at is null;
  assert public.propose_mimo_schedule_time(result.id, 900, 0) = result;
  assert (select count(*) from public.get_mimo_messages(room) where schedule_id = result.id) = 2;
  begin
    perform public.send_mimo_message(room, 'reserved client id', 'proposal-' || md5(result.id) || '-2');
    begin
      perform public.propose_mimo_schedule_time(result.id, 930, 1);
      raise exception 'Proposal with a conflicting message identity was accepted';
    exception when raise_exception then
      if sqlerrm <> 'Proposal message identity reused' then raise; end if;
    end;
    assert (public.get_mimo_schedule(result.id)).proposed_start = 900;
    assert (public.get_mimo_schedule(result.id)).proposal_version = 1;
    raise exception 'Clean up test message';
  exception when raise_exception then
    if sqlerrm <> 'Clean up test message' then raise; end if;
  end;
  result := public.propose_mimo_schedule_time(result.id, 930, 1);
  assert result.proposal_version = 2;
  begin
    perform public.propose_mimo_schedule_time(result.id, 900, 0);
    raise exception 'Stale retry overwrote a newer proposal';
  exception when sqlstate 'M0001' then null; end;
  assert (select array_agg(schedule_proposal_start order by seq) from public.get_mimo_messages(room)
    where schedule_id = result.id and schedule_proposal_version is not null) = array[900,930];
end; $$;

set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
do $$
declare
  room uuid := current_setting('mimo.room_a')::uuid;
  memory_id uuid := current_setting('mimo.memory_a')::uuid;
  result public.mimo_schedules;
begin
  assert (select entry->>'lastMessage' from jsonb_array_elements(public.get_mimo_chats()) entry
    where entry->>'id' = room::text) like '일정 제안 · % 15:30–16:00';
  assert (select entry->>'unreadCount' from jsonb_array_elements(public.get_mimo_chats()) entry
    where entry->>'id' = room::text)::int >= 2;
  assert (select confirmed_at from public.get_mimo_memory_schedules(memory_id, room, null)) is null;
  result := public.accept_mimo_schedule_time('schedule-thread-a', 2);
  assert result.confirmed_at is not null;
  assert (select proposed_start from public.get_mimo_memory_schedules(memory_id, room, null)) = 930;
  assert not exists (select 1 from public.get_mimo_memory_schedules(null, null, 'saved-cafe'));
  perform public.share_mimo_linked_schedule('schedule-thread-change', room, result.memory,
    result.visit_date + 2, result.time_zone, array[15], null, null, result.id);
  assert (select count(*) from public.get_mimo_memory_schedules(memory_id, room, null)) = 2;
  assert not exists(select 1 from public.get_mimo_memory_schedules(current_setting('mimo.memory_b')::uuid,
    current_setting('mimo.room_b')::uuid, null));
end; $$;

set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$ begin
  assert exists (select 1 from public.get_mimo_memory_schedules(null, null, 'saved-cafe') where id = 'schedule-thread-change');
end; $$;
rollback;
