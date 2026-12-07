begin;
insert into public.mimo_friendships(user_low, user_high)
values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003') on conflict do nothing;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
do $$
declare
  direct uuid;
  group_room uuid := '10000000-0000-0000-0000-000000000051';
  short text := 'https://naver.me/alreadyShared';
  full_url text := 'https://map.naver.com/p/entry/place/123456?c=15&lat=37&lng=127';
  kakao text := 'https://place.map.kakao.com/654321';
  payload jsonb := '{"title":"장소 기억","note":"주말에 방문","tags":["가고 싶어"]}';
  shared public.mimo_chat_messages;
begin
  select id into strict direct from public.mimo_chat_rooms where user_low = auth.uid() and user_high = '00000000-0000-0000-0000-000000000002';
  perform public.start_mimo_chat(array['00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003']::uuid[], group_room);
  shared := public.send_mimo_link(direct, E'주말에 방문\n' || short, 'older-map-share-001', payload || jsonb_build_object('url', short));
  perform set_config('test.map_memory', shared.shared_memory_id::text, true);
  perform public.send_mimo_link(group_room, E'주말에 방문\n' || full_url, 'group-map-share-001', payload || jsonb_build_object('url', full_url));
  insert into public.mimo_saved_map_memories values (auth.uid(), 'my-naver', full_url, '개인 기억', '개인 메모', array['가고 싶어'], now()),
    (auth.uid(), 'my-kakao', kakao, '카카오 기억', '', array['가고 싶어'], now());
  insert into public.mimo_saved_map_memories values (auth.uid(), 'my-naver', full_url, '개인 기억', '수정 메모', array['가고 싶어'], now())
    on conflict (user_id, local_id) do update set note = excluded.note;
  if current_setting('mimo.offline_test', true) is distinct from 'on' then
    begin
    insert into public.mimo_saved_map_memories values ('00000000-0000-0000-0000-000000000002', 'wrong-owner', kakao, '타인 기억', '', array['가고 싶어'], now());
    raise exception 'Another account was allowed to write a private map memory';
  exception when insufficient_privilege then null;
    end;
    begin
    perform public.claim_mimo_map_links(auth.uid());
    raise exception 'Untrusted role was allowed to claim jobs';
  exception when insufficient_privilege then null;
    end;
  end if;
  assert not exists (select 1 from public.search_mimo_map_memories());
end; $$;

reset role;
set local role service_role;
do $$
declare
  owner uuid := '00000000-0000-0000-0000-000000000001';
  receiver uuid := '00000000-0000-0000-0000-000000000002';
  short text := 'https://naver.me/alreadyShared';
  full_url text := 'https://map.naver.com/p/entry/place/123456?c=15&lat=37&lng=127';
  kakao text := 'https://place.map.kakao.com/654321';
  result jsonb := '{"provider":"naver","provider_place_id":"123456","canonical_url":"https://m.place.naver.com/place/123456/home","name":"성수 카페","category":"카페","region":"서울 성동구 성수동2가","address":"서울 성동구 성수이로 123","latitude":37.54456,"longitude":127.05123}';
begin
  assert not exists (select 1 from public.claim_mimo_map_links('00000000-0000-0000-0000-000000000004', short));
  assert (select count(*) = 3 from public.claim_mimo_map_links(owner));
  assert not exists (select 1 from public.claim_mimo_map_links(receiver));
  perform public.finish_mimo_map_link(short, result, 3600);
  perform public.finish_mimo_map_link(full_url, result || '{"latitude":null,"longitude":null}', 3600);
  perform public.finish_mimo_map_link(kakao, result || '{"provider":"kakao","provider_place_id":"654321","canonical_url":"https://place.map.kakao.com/654321","latitude":null,"longitude":null}', 3600);
end; $$;

reset role;
do $$ begin
  assert (select count(*) = 2 from public.mimo_map_places);
  assert not has_table_privilege('authenticated', 'public.mimo_map_places', 'SELECT');
  assert not has_function_privilege('authenticated', 'public.claim_mimo_map_links(uuid,text)', 'EXECUTE');
  assert (select relrowsecurity from pg_class where oid = 'public.mimo_saved_map_memories'::regclass);
end; $$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
do $$ begin
  assert (select count(*) = 4 from public.search_mimo_map_memories(place_name => '성수', place_category => '카페', place_region => '성수동', place_address => '성수이로'));
  assert (select count(*) = 3 from public.search_mimo_map_memories(center_latitude => 37.54456, center_longitude => 127.05123, radius_meters => 100));
  assert not exists (select 1 from public.search_mimo_map_memories(center_latitude => 35.18, center_longitude => 129.08, radius_meters => 100));
  assert (select note = '수정 메모' from public.search_mimo_map_memories(memory_kind => 'saved') where memory_id = 'my-naver');
  assert (public.get_mimo_map_memory_place(saved_id => 'my-naver')->>'latitude')::numeric = 37.54456;
  begin
    perform public.search_mimo_map_memories(center_latitude => 37.54, radius_meters => 100);
    raise exception 'Incomplete radius input accepted';
  exception when invalid_parameter_value then null;
  end;
end; $$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
do $$ begin
  assert (select count(*) = 2 from public.search_mimo_map_memories());
  assert public.get_mimo_map_memory_place(saved_id => 'my-naver') is null;
  assert public.get_mimo_map_memory_place(shared_id => current_setting('test.map_memory')::uuid)->>'name' = '성수 카페';
  if current_setting('mimo.offline_test', true) is distinct from 'on' then
    assert not exists (select 1 from public.mimo_saved_map_memories);
  end if;
end; $$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
do $$ begin
  assert (select count(*) = 1 from public.search_mimo_map_memories());
  perform public.leave_mimo_group_chat('10000000-0000-0000-0000-000000000051');
  assert not exists (select 1 from public.search_mimo_map_memories());
end; $$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000004';
do $$ begin
  assert not exists (select 1 from public.search_mimo_map_memories());
  assert public.get_mimo_map_memory_place(shared_id => current_setting('test.map_memory')::uuid) is null;
  if current_setting('mimo.offline_test', true) is distinct from 'on' then
    begin
      perform 1 from public.mimo_map_places;
      raise exception 'Untrusted role was allowed to read the global catalogue';
    exception when insufficient_privilege then null;
    end;
  end if;
end; $$;
rollback;
