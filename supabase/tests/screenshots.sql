begin;
insert into public.mimo_friendships(user_low,user_high) values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002') on conflict do nothing;
insert into storage.objects(bucket_id,name) values('mimo-screenshots','00000000-0000-0000-0000-000000000001/11111111-1111-4111-8111-111111111111.png');
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$
declare room uuid; image jsonb; first_seq bigint; repeated bigint;
begin
  select id into strict room from public.mimo_chat_rooms where user_low='00000000-0000-0000-0000-000000000001' and user_high='00000000-0000-0000-0000-000000000002';
  image := '{"url":"https://mimo.internal/screenshots/00000000-0000-0000-0000-000000000001/11111111-1111-4111-8111-111111111111.png","title":"운동화","note":"","tags":["사고 싶어"],"screenshot":{"path":"00000000-0000-0000-0000-000000000001/11111111-1111-4111-8111-111111111111.png","title":"운동화","description":"흰색 신발","keywords":["신발"],"text":"79000원"}}'::jsonb;
  image := jsonb_set(image,'{screenshot,place}','{"name":"솔다방","type":"카페","region":"부산","address":"","verification":"user_confirmed"}');
  select seq into first_seq from public.send_mimo_screenshot(room,'screenshot-retry',image);
  select seq into repeated from public.send_mimo_screenshot(room,'screenshot-retry',image);
  if first_seq <> repeated then raise exception 'Retry duplicated message'; end if;
  if not exists(select 1 from public.mimo_shared_memories where link_data #> '{screenshot,place}' = image #> '{screenshot,place}') then raise exception 'Lost confirmed place'; end if;
  if not exists(select 1 from public.mimo_shared_memories where link_data->'screenshot'->>'text'='79000원') then raise exception 'Lost OCR'; end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
  if not public.mimo_can_read_screenshot(image->'screenshot'->>'path') then raise exception 'Recipient cannot read'; end if;
  perform public.send_mimo_screenshot(room,'recipient-reshare',image);
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
  if public.mimo_can_read_screenshot(image->'screenshot'->>'path') then raise exception 'Outsider can read'; end if;
  begin
    perform public.send_mimo_screenshot(room,'outsider',image);
    raise exception 'Outsider sent image';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
  begin
    perform public.send_mimo_link(room, image->>'url','forged-image',jsonb_set(image,'{screenshot,path}','"00000000-0000-0000-0000-000000000003/11111111-1111-4111-8111-111111111111.png"'));
    raise exception 'Direct link RPC bypassed validation';
  exception when raise_exception then if SQLERRM='Direct link RPC bypassed validation' then raise; end if; end;
  begin
    perform public.send_mimo_screenshot(room,'invalid-keyword',jsonb_set(image,'{screenshot,keywords}','[42]'));
    raise exception 'Invalid keyword accepted';
  exception when raise_exception then if SQLERRM='Invalid keyword accepted' then raise; end if; end;
end; $$;
set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000003';
do $$ begin
  if exists(select 1 from storage.objects where bucket_id='mimo-screenshots') then raise exception 'RLS leaked image'; end if;
  if exists(select 1 from public.get_mimo_received_memories() where link_data #>> '{screenshot,place,name}'='솔다방') then raise exception 'RPC leaked place'; end if;
  begin
    insert into storage.objects(bucket_id,name) values('mimo-screenshots','00000000-0000-0000-0000-000000000001/22222222-2222-4222-8222-222222222222.png');
    raise exception 'RLS accepted another owner upload';
  exception when insufficient_privilege then null; end;
end; $$;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
do $$ begin
  if (select count(*) from storage.objects where bucket_id='mimo-screenshots') <> 1 then raise exception 'RLS blocked recipient'; end if;
  if not exists(select 1 from public.get_mimo_received_memories() where link_data #>> '{screenshot,place,name}'='솔다방') then raise exception 'Recipient lost place'; end if;
end; $$;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
do $$ begin
  if (select count(*) from storage.objects where bucket_id='mimo-screenshots') <> 1 then raise exception 'RLS blocked owner'; end if;
  insert into storage.objects(bucket_id,name) values('mimo-screenshots','00000000-0000-0000-0000-000000000001/22222222-2222-4222-8222-222222222222.png');
end; $$;
reset role;
rollback;
