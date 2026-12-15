begin;
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  room uuid := (select id from public.mimo_chat_rooms where user_high = '00000000-0000-0000-0000-000000000002');
  payload jsonb := '{"url":"https://example.com/legacy","title":"이전 기억","note":"","tags":["가고 싶어"]}';
begin
  perform public.send_mimo_message(room, 'https://example.com/legacy', 'legacy-text-memory');
  perform public.send_mimo_link(room, 'https://example.com/legacy', 'legacy-share-memory-1', payload);
  perform public.send_mimo_link(room, 'https://example.com/legacy', 'legacy-share-memory-2', payload);
end; $$;
commit;
