begin;
insert into public.mimo_friendships(user_low,user_high) values
  ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003') on conflict do nothing;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';

do $$
declare
  viewer uuid := auth.uid();
  peer uuid := '00000000-0000-0000-0000-000000000002';
  another uuid := '00000000-0000-0000-0000-000000000003';
  group_room uuid := '10000000-0000-0000-0000-000000000061';
  direct uuid;
  place_url text := 'https://place.map.kakao.com/654321';
  place_data jsonb := '{"provider":"kakao","provider_place_id":"654321","canonical_url":"https://place.map.kakao.com/654321","name":"강남역 식당","category":"일식","address":"서울 강남구 역삼동","region":"서울 강남구","latitude":37.498,"longitude":127.028}';
  link jsonb := jsonb_build_object('url', place_url,'title','강남역 식당','note','라멘 먹고 싶어','tags',jsonb_build_array('가고 싶어'));
  anchor bigint;
begin
  select id into strict direct from public.mimo_chat_rooms where user_low = viewer and user_high = peer;
  perform public.start_mimo_chat(array[peer,another], group_room);
  insert into public.mimo_chat_messages(room_id,sender_id,client_id,body,created_at) values
    (direct,peer,'natural-before-seoul','전날 대화','2026-12-05 14:59Z'),
    (direct,peer,'natural-yesterday','저녁에 라멘 먹자','2026-12-05 15:00Z'),
    (group_room,another,'natural-group-msg','주말 영화 이야기','2026-12-06 14:59Z'),
    (direct,peer,'natural-today','오늘 대화','2026-12-06 15:00Z');
  select seq into strict anchor from public.mimo_chat_messages where client_id = 'natural-yesterday';
  perform set_config('test.natural_anchor', anchor::text, true);
  perform set_config('test.natural_room', direct::text, true);
  insert into public.mimo_chat_messages(room_id,sender_id,client_id,body,created_at,link_share)
    values (direct,viewer,'natural-food-link',E'라멘 먹고 싶어\n' || place_url,'2026-12-03 08:00Z',link);
  insert into public.mimo_saved_map_memories values
    (viewer,'natural-saved',place_url,'강남역 식당','개인 기록',array['가고 싶어'],'2026-12-03 09:00Z');
  perform public.claim_mimo_map_links(viewer, place_url);
  perform public.finish_mimo_map_link(place_url, place_data, 3600);
  insert into public.mimo_schedules(id,room_id,created_by,memory,visit_date,time_zone,organizer_hours,created_at,proposed_start,confirmed_at) values
    ('natural-pending',direct,viewer,link,'2026-12-08','Asia/Seoul',array[12],'2026-12-01 08:00Z',720,null),
    ('natural-confirmed',direct,viewer,link,'2026-12-09','Asia/Seoul',array[12],'2026-12-01 08:00Z',720,'2026-12-02 08:00Z'),
    ('natural-no-coordinate',group_room,viewer,'{"title":"강남역 도서관","url":"https://example.com/library"}',
       '2026-12-10','Asia/Seoul',array[12],'2026-12-01 08:00Z',null,null);
end; $$;

create function pg_temp.natural(sources text[], first_day date default null, last_day date default null, peer uuid default null,
  place text default '', lat double precision default null, lng double precision default null, radius int default null,
  topic text[] default '{}', status text default 'any')
returns table (kind text, id text, snippet text, state text, distance double precision) language sql as $$
  select r.kind, r.id, r.snippet, r.status, r.distance_meters from public.search_mimo_natural_memories(
    sources, 'Asia/Seoul', first_day, last_day, '2026-12-07', peer, null, place, lat, lng, radius, '{}', topic, status) r;
$$;

set local role authenticated;
do $$ begin
  assert (select id = 'natural-pending' and state = 'pending' from pg_temp.natural(array['schedule']) limit 1), 'nearest pending appointment';
  assert (select count(*) = 2 from pg_temp.natural(array['message'],'2026-12-06','2026-12-07')), 'Seoul midnight interval includes two messages';
  assert exists (select 1 from pg_temp.natural(array['message'],'2026-12-06','2026-12-07') where snippet = '저녁에 라멘 먹자'), 'plain direct conversation evidence';
  assert exists (select 1 from pg_temp.natural(array['memory','message'],'2026-11-30','2026-12-07',topic => array['먹','라멘','일식']) where id = 'natural-saved'), 'food from saved place category';
  assert exists (select 1 from pg_temp.natural(array['schedule'],'2026-12-09','2026-12-10',status => 'confirmed')
    where id = 'natural-confirmed' and state = 'confirmed'), 'confirmed status and visit date';
  assert (select count(*) = 3 from pg_temp.natural(array['schedule','memory'],peer => '00000000-0000-0000-0000-000000000002',
    place => '강남역',lat => 37.498,lng => 127.028,radius => 1000) where distance is not null), 'nearby evidence belongs to requested friend';
  assert exists (select 1 from pg_temp.natural(array['schedule'],place => '강남역',lat => 37.498,lng => 127.028,radius => 1000)
    where id = 'natural-no-coordinate' and distance is null), 'text-only near match preserves null distance';
  assert exists (select 1 from public.get_mimo_message_context(current_setting('test.natural_room')::uuid,current_setting('test.natural_anchor')::bigint) m
    where m.seq = current_setting('test.natural_anchor')::bigint and m.body = '저녁에 라멘 먹자'), 'chat context keeps exact anchor';
end; $$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
do $$ begin
  assert (select count(*) = 1 from pg_temp.natural(array['schedule','message','memory'],'2026-12-06','2026-12-07')), 'group participant sees only group evidence';
  perform public.leave_mimo_group_chat('10000000-0000-0000-0000-000000000061');
  assert not exists (select 1 from pg_temp.natural(array['schedule','message','memory'],'2026-12-06','2026-12-07')), 'departed member sees no group evidence';
  assert not exists (select 1 from public.get_mimo_message_context(current_setting('test.natural_room')::uuid,current_setting('test.natural_anchor')::bigint)), 'outsider cannot read other chat context';
end; $$;
rollback;
