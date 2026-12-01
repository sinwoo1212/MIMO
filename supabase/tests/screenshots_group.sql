-- Run after the latest dev migrations in the disposable test DB.
begin;
set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare room uuid; image jsonb := '{"url":"https://mimo.internal/screenshots/00000000-0000-0000-0000-000000000001/33333333-3333-4333-8333-333333333333.png","title":"운동화","note":"","tags":["사고 싶어"],"screenshot":{"path":"00000000-0000-0000-0000-000000000001/33333333-3333-4333-8333-333333333333.png","title":"운동화","description":"흰색 신발","keywords":["신발"],"text":"79000원"}}'::jsonb; result public.mimo_chat_messages;
begin
  room := public.start_mimo_chat(array['00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003']::uuid[], '30000000-0000-4000-8000-000000000001');
  insert into storage.objects(bucket_id,name) values('mimo-screenshots',image->'screenshot'->>'path');
  result := public.send_mimo_screenshot(room,'group-screenshot-001',image);
  assert result.shared_memory_id is not null and result.photo_share is null and result.schedule_id is null;
  assert (public.send_mimo_screenshot(room,'group-screenshot-001',image)).seq = result.seq;
  perform set_config('test.screenshot_group',room::text,true);
  perform set_config('test.screenshot_object',image->'screenshot'->>'path',true);
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
  assert public.mimo_can_read_screenshot(image->'screenshot'->>'path');
  assert exists(select 1 from public.get_mimo_received_memories() where id=result.shared_memory_id);
  assert exists(select 1 from storage.objects where bucket_id='mimo-screenshots' and name=image->'screenshot'->>'path');
  perform public.send_mimo_screenshot(room,'group-screenshot-002',image);
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
  assert public.mimo_can_read_screenshot(image->'screenshot'->>'path');
  perform public.leave_mimo_group_chat(room);
  assert not public.mimo_can_read_screenshot(image->'screenshot'->>'path');
  assert not exists(select 1 from storage.objects where bucket_id='mimo-screenshots' and name=image->'screenshot'->>'path');
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',true);
  assert not public.mimo_can_read_screenshot(image->'screenshot'->>'path');
  begin
    perform public.send_mimo_screenshot(room,'group-screenshot-denied',image);
    raise exception 'Outsider sent screenshot';
  exception when insufficient_privilege then null; end;
end; $$;
reset role;
rollback;
