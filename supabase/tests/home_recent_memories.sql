begin;
insert into public.mimo_friendships(user_low, user_high) values
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003')
  on conflict do nothing;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000004';
do $$ begin
  assert public.get_mimo_recent_shared_memories() = '[]'::jsonb;
  assert not has_function_privilege('anon', 'public.get_mimo_recent_shared_memories()', 'EXECUTE');
end; $$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
do $$
declare
  room_ab uuid := (select id from public.mimo_chat_rooms where user_low = auth.uid()
    and user_high = '00000000-0000-0000-0000-000000000002');
  room_ac uuid := (select id from public.mimo_chat_rooms where user_low = auth.uid()
    and user_high = '00000000-0000-0000-0000-000000000003');
  outbound jsonb := '{"url":"https://example.com/home-ab","title":"첫 공유","note":"","tags":["가고 싶어"]}';
  inbound jsonb := '{"url":"https://example.com/home-ac","title":"다른 채팅방에서 받음","note":"","tags":["가고 싶어"]}';
  first public.mimo_chat_messages;
  repeated public.mimo_chat_messages;
  received public.mimo_chat_messages;
  feed jsonb;
begin
  first := public.send_mimo_link(room_ab, outbound->>'url', 'home-recent-first', outbound);
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000003', true);
  received := public.send_mimo_link(room_ac, inbound->>'url', 'home-recent-inbound', inbound);
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);
  repeated := public.send_mimo_link(room_ab, outbound->>'url', 'home-recent-repeat', outbound || '{"title":"최신 재공유"}');
  perform public.send_mimo_message(room_ab, 'https://example.com/plain-text', 'home-recent-text');
  assert first.shared_memory_id = repeated.shared_memory_id;
  assert (public.send_mimo_link(room_ab, repeated.body, repeated.client_id, repeated.link_share)).seq = repeated.seq;

  feed := public.get_mimo_recent_shared_memories();
  assert jsonb_array_length(feed) = 3, 'The two current cards and one persisted legacy card are distinct';
  assert feed->0->>'id' = repeated.shared_memory_id::text;
  assert feed->0->'link_data'->>'title' = '최신 재공유';
  assert (feed->0->>'created_at')::timestamptz = repeated.created_at;
  assert feed->0->>'sender_id' = auth.uid()::text and feed->0->>'peer_name' = 'B';
  assert feed->1->>'id' = received.shared_memory_id::text and feed->1->>'peer_name' = 'C';
  assert (select count(*) from public.get_mimo_shared_memory((feed->0->>'id')::uuid)) = 1;

  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', true);
  feed := public.get_mimo_recent_shared_memories();
  assert jsonb_array_length(feed) = 2, 'The other room must stay private';
  assert feed->0->>'id' = repeated.shared_memory_id::text and feed->0->>'peer_name' = 'A';
  assert feed->0->>'sender_id' <> auth.uid()::text;
  assert (select count(*) from public.get_mimo_shared_memory((feed->0->>'id')::uuid)) = 1;
  assert (select count(*) from public.get_mimo_shared_memory(received.shared_memory_id)) = 0;
end; $$;
rollback;
