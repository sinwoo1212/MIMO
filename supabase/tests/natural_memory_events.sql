begin;

insert into public.mimo_friendships(user_low,user_high) values
  ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003') on conflict do nothing;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
do $$
declare
  viewer uuid := auth.uid();
  peer uuid := '00000000-0000-0000-0000-000000000002';
  other uuid := '00000000-0000-0000-0000-000000000003';
  room uuid;
  group_room uuid := '10000000-0000-0000-0000-000000000071';
  url text := 'https://place.map.kakao.com/654321';
  attachment jsonb := jsonb_build_object('url', url, 'title', '성수 책방', 'note', '', 'tags', jsonb_build_array('가고 싶어'));
begin
  select id into strict room from public.mimo_chat_rooms where user_low = viewer and user_high = peer;
  perform set_config('test.events_direct_room', room::text, true);
  perform public.start_mimo_chat(array[peer,other], group_room);
  insert into public.mimo_chat_messages(room_id,sender_id,client_id,body,created_at,link_share) values
    (room,viewer,'events-first-share',url,'2025-09-01 08:00Z',attachment),
    (room,viewer,'events-repeat-share',url,'2026-12-01 08:00Z',attachment),
    (group_room,viewer,'events-group-share',url,'2026-12-03 08:00Z',attachment),
    (room,peer,'events-received-share',url,'2026-12-04 08:00Z',attachment),
    (room,viewer,'events-non-place-share','https://example.com/story','2026-12-05 08:00Z',
      '{"url":"https://example.com/story","title":"뉴스","note":"","tags":["재미있어"]}');
  insert into public.mimo_chat_messages(room_id,sender_id,client_id,body,created_at) values
    (room,peer,'events-nearby-wish','여기 가고 싶어','2026-12-04 08:01Z'),
    (room,peer,'events-plain-wish','민수랑 한강공원 가고 싶어','2026-12-05 08:00Z'),
    (room,peer,'events-negative-wish','북촌 안 가고 싶어','2026-12-05 09:00Z');
end; $$;

create function pg_temp.event_search(intent text, first_day date default null, last_day date default null, peer uuid default null, at_offset integer default 0)
returns table (seq text, room_id uuid, created_at timestamptz, event text, title text, snippet text) language sql as $$
  select r.id, r.room_id, r.created_at, r.event, r.title, r.snippet
  from public.search_mimo_memory_events(intent, 'Asia/Seoul', first_day, last_day, peer, null, '', null, null, null, '{}', '{}', at_offset) r;
$$;

set local role authenticated;
do $$ begin
  assert (select count(*) = 3 and count(distinct seq) = 3 from pg_temp.event_search('shared_place')), 'repeated outgoing shares and groups remain distinct';
  assert exists (select 1 from pg_temp.event_search('shared_place') where created_at = '2025-09-01 08:00Z'), 'undated searches retain older history';
  assert (select count(*) = 1 from pg_temp.event_search('shared_place','2026-12-01','2026-12-02')), 'reference day matches the actual send date';
  assert (select count(*) = 2 from pg_temp.event_search('shared_place',at_offset => 1)), 'event pagination';
  assert exists (select 1 from pg_temp.event_search('want_place') where event = 'wish' and snippet = '민수랑 한강공원 가고 싶어'), 'plain conversation works without any schedule';
  assert not exists (select 1 from pg_temp.event_search('want_place') where snippet = '북촌 안 가고 싶어'), 'negative statements are not wish evidence';
  assert exists (select 1 from pg_temp.event_search('want_place',peer => '00000000-0000-0000-0000-000000000002')
    where event = 'wish' and title = '성수 책방' and snippet = '여기 가고 싶어'), 'a nearby place share gives the wish message context';
end; $$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
do $$ begin
  assert (select count(*) = 1 from pg_temp.event_search('want_place') where room_id = '10000000-0000-0000-0000-000000000071'), 'group participant can see the group evidence';
  assert not exists (select 1 from pg_temp.event_search('want_place') where room_id = current_setting('test.events_direct_room')::uuid), 'group participant cannot see the direct chat';
  perform public.leave_mimo_group_chat('10000000-0000-0000-0000-000000000071');
  assert not exists (select 1 from pg_temp.event_search('want_place') where room_id = '10000000-0000-0000-0000-000000000071'), 'a departed participant cannot see group evidence';
end; $$;
rollback;
