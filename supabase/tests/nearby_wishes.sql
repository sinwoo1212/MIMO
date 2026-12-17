begin;
do $$ begin
  assert not has_function_privilege('anon','public.nearby_mimo_wishes(double precision,double precision,integer,integer,integer,jsonb)','EXECUTE');
end; $$;
insert into public.mimo_friendships(user_low,user_high)
values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003') on conflict do nothing;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
do $$
declare
  direct uuid;
  group_room uuid := '10000000-0000-0000-0000-000000000061';
  wish text := U&'\AC00\ACE0 \C2F6\C5B4';
  tag jsonb := jsonb_build_object('title','Cafe','note','', 'tags', jsonb_build_array(wish));
begin
  select id into strict direct from public.mimo_chat_rooms where user_low = auth.uid() and user_high = '00000000-0000-0000-0000-000000000002';
  perform public.start_mimo_chat(array['00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003']::uuid[], group_room);
  perform public.send_mimo_link(direct, 'https://naver.me/nearbyOne', 'nearby-direct-0001', tag || '{"url":"https://naver.me/nearbyOne"}');
  perform public.send_mimo_link(group_room, 'https://place.map.kakao.com/654322', 'nearby-group-0001', tag || '{"url":"https://place.map.kakao.com/654322"}');
  insert into public.mimo_saved_map_memories(user_id,local_id,url,title,note,tags,created_at) values
    (auth.uid(),'near','https://m.place.naver.com/place/123457/home','Cafe','',array[wish],now()),
    (auth.uid(),'far','https://m.place.naver.com/place/123458/home','Cafe','',array[wish],now()),
    (auth.uid(),'ignored','https://m.place.naver.com/place/123459/home','Cafe','',array[U&'\C0AC\ACE0 \C2F6\C5B4'],now()),
    (auth.uid(),'unresolved','https://m.place.naver.com/place/123460/home','Cafe','',array[wish],now());
end; $$;
reset role;
set local role service_role;
do $$
declare
  owner uuid := '00000000-0000-0000-0000-000000000001';
  base jsonb := '{"provider":"naver","provider_place_id":"123457","canonical_url":"https://m.place.naver.com/place/123457/home","name":"Cafe","address":"Address 1","latitude":37,"longitude":127}';
begin
  perform public.claim_mimo_map_links(owner);
  perform public.finish_mimo_map_link('https://naver.me/nearbyOne',base,3600);
  perform public.finish_mimo_map_link('https://m.place.naver.com/place/123457/home',base,3600);
  perform public.finish_mimo_map_link('https://m.place.naver.com/place/123458/home',base || '{"provider_place_id":"123458","canonical_url":"https://m.place.naver.com/place/123458/home","address":"Address 2","latitude":37.04}',3600);
  perform public.finish_mimo_map_link('https://m.place.naver.com/place/123459/home',base || '{"provider_place_id":"123459","canonical_url":"https://m.place.naver.com/place/123459/home","address":"Address 3"}',3600);
  perform public.finish_mimo_map_link('https://place.map.kakao.com/654322',base || '{"provider":"kakao","provider_place_id":"654322","canonical_url":"https://place.map.kakao.com/654322","address":"Address 4","latitude":37.02}',3600);
end; $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
do $$
declare direct uuid;
  image_path text := '00000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-000000000111.png';
  image_url text := 'https://mimo.internal/screenshots/' || image_path;
begin
  select id into strict direct from public.mimo_chat_rooms where user_low = auth.uid() and user_high = '00000000-0000-0000-0000-000000000002';
  perform public.send_mimo_link(direct, image_url, 'nearby-photo-0001', jsonb_build_object('url',image_url,'title','Cafe','note','',
    'tags',jsonb_build_array(U&'\AC00\ACE0 \C2F6\C5B4'),'screenshot',jsonb_build_object('path',image_path,'title','Cafe','description','',
    'keywords','[]'::jsonb,'text','Cafe Address 2','place','{"name":"Cafe","address":"Address 2","type":"","region":"","verification":"user_confirmed"}'::jsonb)));
end; $$;
do $$
declare result jsonb;
begin
  result := public.nearby_mimo_wishes(37,127,5000,2,0);
  assert (result->>'total')::int = 3;
  assert (result->'rows'->0->>'distance_meters')::numeric = 0;
  assert result->'rows'->1->'place'->>'provider' = 'kakao';
  assert (result->>'unlocated')::int >= 1;
  assert public.nearby_mimo_wishes(37,127,5000,2,2)->'rows'->0->'place'->>'provider_place_id' = '123458';
  assert (public.nearby_mimo_wishes(37,127,1000)->>'total')::int = 1;
  assert (public.nearby_mimo_wishes(37,127,3000)->>'total')::int = 2;
  assert (public.nearby_mimo_wishes(37,127,5000,20,0,'[{"id":"photo","name":"Cafe","address":"Address 1","created_at":"2030-01-01T00:00:00Z"}]')->'rows'->0->>'kind') = 'local';
  assert (public.nearby_mimo_wishes(37,127,5000,20,0,'[{"id":"photo","name":"Cafe","address":"Unknown address","created_at":"2030-01-01T00:00:00Z"}]')->'rows'->0->>'kind') <> 'local';
  assert (select count(*) = 5 from public.search_mimo_map_memories(center_latitude => 37, center_longitude => 127, radius_meters => 5000));
  begin
    perform public.nearby_mimo_wishes(91,127); raise exception 'Invalid latitude accepted';
  exception when invalid_parameter_value then null;
  end;
end; $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
do $$ begin
  assert (public.nearby_mimo_wishes(37,127)->>'total')::int = 3;
  assert (public.nearby_mimo_wishes(37,127)->'rows'->2->>'thumbnail_url') like 'mimo-image:%';
end; $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
do $$ begin
  assert (public.nearby_mimo_wishes(37,127)->>'total')::int = 1;
  perform public.leave_mimo_group_chat('10000000-0000-0000-0000-000000000061');
  assert (public.nearby_mimo_wishes(37,127)->>'total')::int = 0;
end; $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000004';
do $$ begin
  assert (public.nearby_mimo_wishes(37,127)->>'total')::int = 0;
end; $$;
rollback;
