begin;
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare
  room uuid;
  first public.mimo_chat_messages;
  retried public.mimo_chat_messages;
  payload jsonb := '{"path":"00000000-0000-0000-0000-000000000001/photo-share-0001","title":"주말 사진","note":"","tags":["가고 싶어"]}';
begin
  select id into strict room from public.mimo_chat_rooms where user_low = auth.uid()
    and user_high = '00000000-0000-0000-0000-000000000002';
  begin
    perform public.send_mimo_photo(room,'photo-share-0001',payload);
    raise exception 'Missing upload was accepted';
  exception when raise_exception then
    if sqlerrm <> 'Photo upload missing' then raise; end if;
  end;
  insert into storage.objects values ('mimo-chat-photos',payload->>'path');
  begin
    perform public.send_mimo_photo(room,'photo-share-0001',payload || '{"tags":[]}');
    raise exception 'Empty tags were accepted';
  exception when raise_exception then
    if sqlerrm <> 'Invalid photo share' then raise; end if;
  end;
  first := public.send_mimo_photo(room,'photo-share-0001',payload);
  retried := public.send_mimo_photo(room,'photo-share-0001',payload);
  assert first.seq = retried.seq and first.photo_share = payload;
  assert first.link_share is null and first.body = '주말 사진';
  begin
    perform public.send_mimo_photo(room,'photo-share-0001',payload || '{"title":"제목 변경"}');
    raise exception 'Modified retry was accepted';
  exception when raise_exception then
    if sqlerrm <> 'Idempotency key reused' then raise; end if;
  end;
  if current_setting('mimo.test_skip_rls', true) is distinct from 'on' then
    begin
      insert into storage.objects values ('mimo-chat-photos','00000000-0000-0000-0000-000000000003/foreign-upload');
      raise exception 'Upload to another owner was accepted';
    exception when insufficient_privilege then null; end;
  end if;
end; $$;
set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
do $$
declare room uuid;
begin
  select id into strict room from public.mimo_chat_rooms where user_high = auth.uid();
  assert exists (select 1 from public.get_mimo_messages(room) m
    where m.photo_share->>'title' = '주말 사진' and m.photo_share->>'note' = '');
  assert public.mimo_can_read_chat_photo('00000000-0000-0000-0000-000000000001/photo-share-0001');
  assert exists(select 1 from storage.objects where bucket_id='mimo-chat-photos');
end; $$;
set local request.jwt.claim.sub='00000000-0000-0000-0000-000000000003';
do $$ begin
  assert not public.mimo_can_read_chat_photo('00000000-0000-0000-0000-000000000001/photo-share-0001');
  if current_setting('mimo.test_skip_rls', true) is distinct from 'on' then
    assert not exists(select 1 from storage.objects where bucket_id='mimo-chat-photos');
  end if;
  begin
    perform public.send_mimo_photo('00000000-0000-0000-0000-000000000099','photo-share-0001','{}');
    raise exception 'Outsider send was accepted';
  exception when insufficient_privilege then null; end;
end; $$;
rollback;
