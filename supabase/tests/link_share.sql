begin;
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  room uuid;
  first_message public.mimo_chat_messages;
  retried public.mimo_chat_messages;
  payload jsonb := '{"url":"https://example.com/","title":"같이 가볼 장소","note":"같이 가자!","tags":["가고 싶어"]}';
begin
  select id into room from public.mimo_chat_rooms
    where user_low='00000000-0000-0000-0000-000000000001' and user_high='00000000-0000-0000-0000-000000000002';
  first_message := public.send_mimo_link(room,E'같이 가자!\nhttps://example.com/','link-share-test-0001',payload);
  retried := public.send_mimo_link(room,E'같이 가자!\nhttps://example.com/','link-share-test-0001',payload);
  assert first_message.seq=retried.seq, 'retry must reuse the same message';
  assert first_message.link_share=payload, 'metadata must be saved with the message';
  assert exists(select 1 from public.get_mimo_messages(room) m where m.seq=first_message.seq and m.link_share=payload), 'message history must return tags';
  begin
    perform public.send_mimo_link(room,E'같이 가자!\nhttps://example.com/','link-share-test-0001',payload || '{"tags":["재미있어"]}');
    raise exception 'Changed metadata must not reuse a message identity';
  exception when raise_exception then
    if SQLERRM='Changed metadata must not reuse a message identity' then raise; end if;
  end;
  begin
    perform public.send_mimo_link(room,E'같이 가자!\nhttps://example.com/','link-share-test-bad1',payload || '{"tags":[]}');
    raise exception 'Empty tags must be rejected';
  exception when raise_exception then
    if SQLERRM='Empty tags must be rejected' then raise; end if;
  end;
  begin
    perform public.send_mimo_link(room,'different body','link-share-test-bad2',payload);
    raise exception 'Mismatched body must be rejected';
  exception when raise_exception then
    if SQLERRM='Mismatched body must be rejected' then raise; end if;
  end;
  perform public.send_mimo_link(room,'https://example.com/','link-share-no-memo',payload || '{"note":""}');
end; $$;
set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
do $$ begin
  assert exists(select 1 from public.mimo_chat_messages where client_id='link-share-test-0001' and link_share->'tags'='["가고 싶어"]'::jsonb), 'recipient must read tags through RLS';
end; $$;
set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000003';
do $$ declare room uuid; begin
  if current_setting('mimo.test_skip_rls', true) is distinct from 'on' then
    assert not exists(select 1 from public.mimo_chat_messages where client_id='link-share-test-0001'), 'outsider must not read link shares';
  end if;
  begin
    perform public.send_mimo_link('00000000-0000-0000-0000-000000000099','https://example.com/','link-share-outsider','{"url":"https://example.com/","title":"x","note":"","tags":["가고 싶어"]}');
    raise exception 'outsider send must fail';
  exception when insufficient_privilege then null; end;
end; $$;
rollback;
