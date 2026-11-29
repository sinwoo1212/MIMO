begin;
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  room uuid := (select id from public.mimo_chat_rooms where user_high = '00000000-0000-0000-0000-000000000002');
  payload jsonb := '{"url":"https://map.naver.com/p/cafe","title":"성수 카페","note":"같이 가자!","tags":["가고 싶어"]}';
  first public.mimo_chat_messages;
  resent public.mimo_chat_messages;
begin
  assert (select count(distinct shared_memory_id) from public.get_mimo_messages(room) where client_id like 'legacy-share-memory-%') = 1;
  assert (select shared_memory_id is null from public.get_mimo_messages(room) where client_id = 'legacy-text-memory');

  first := public.send_mimo_link(room, E'같이 가자!\nhttps://map.naver.com/p/cafe', 'new-share-memory-1', payload);
  assert first.shared_memory_id is not null;
  assert (select link_data from public.get_mimo_shared_memory(first.shared_memory_id)) = payload;
  assert first.seq = (public.send_mimo_link(room, first.body, first.client_id, payload)).seq;
  resent := public.send_mimo_link(room, first.body, 'new-share-memory-2', payload || '{"title":"다시 보낸 카드"}');
  assert resent.seq <> first.seq and resent.shared_memory_id = first.shared_memory_id;
  assert resent.link_share->>'title' = '다시 보낸 카드';
  perform set_config('mimo.test_shared_memory_id', first.shared_memory_id::text, true);
  perform set_config('mimo.test_shared_memory_seq', first.seq::text, true);

  begin
    perform public.send_mimo_link(room, 'https://example.com/rollback', 'share-memory-rollback',
      payload || '{"url":"https://example.com/rollback","note":""}');
    raise division_by_zero;
  exception when division_by_zero then null;
  end;
  assert not exists(select 1 from public.get_mimo_messages(room) where client_id = 'share-memory-rollback');
end; $$;

set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
do $$
declare
  memory_id uuid := current_setting('mimo.test_shared_memory_id')::uuid;
  received public.mimo_shared_memories;
begin
  -- Search's recipient query runs before any chat history is loaded or marked read.
  select * into strict received from public.get_mimo_received_memories() where id = memory_id;
  assert received.link_data->>'title' = '성수 카페';
  assert received.first_message_seq = current_setting('mimo.test_shared_memory_seq')::bigint;
  assert (select count(*) from public.get_mimo_received_memories() where link_data->>'title' = '이전 기억') = 1;
  assert not exists(select 1 from public.get_mimo_received_memories() where link_data->>'url' = 'https://example.com/rollback');
  assert not exists(select 1 from public.get_mimo_received_memories(received.first_message_seq) where id = memory_id);
  assert (select id from public.get_mimo_shared_memory(memory_id)) = received.id;
  assert (select count(*) from public.get_mimo_messages(received.room_id) where shared_memory_id = memory_id) = 2;
  assert not has_table_privilege('authenticated', 'public.mimo_shared_memories', 'SELECT, INSERT, UPDATE, DELETE');
  assert not has_function_privilege('anon', 'public.get_mimo_shared_memory(uuid)', 'EXECUTE');
end; $$;

set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000003';
do $$
begin
  assert not exists(select 1 from public.get_mimo_shared_memory(current_setting('mimo.test_shared_memory_id')::uuid));
  assert not exists(select 1 from public.get_mimo_received_memories());
end; $$;
rollback;
