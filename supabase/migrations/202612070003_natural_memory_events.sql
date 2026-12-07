begin;

do $$
begin
  if to_regprocedure('public.search_mimo_natural_memories(text[],text,date,date,date,uuid,uuid,text,double precision,double precision,integer,text[],text[],text)') is null then
    raise exception 'Apply 202612070002_natural_memory_search.sql before natural memory events';
  end if;
end;
$$;

create or replace function public.search_mimo_memory_events(
  event_intent text, time_zone_name text, start_day date, end_day date, person_id uuid, chat_id uuid,
  place_text text, center_latitude double precision, center_longitude double precision, radius_meters integer,
  terms text[], topic_terms text[], page_offset integer
) returns table (
  kind text, id text, room_id uuid, room_name text, sender_name text, source_url text, title text, snippet text,
  created_at timestamptz, visit_date date, start_minute integer, status text,
  place_name text, place_address text, distance_meters double precision, event text
) language plpgsql stable security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  start_time timestamptz;
  end_time timestamptz;
  venue_url text := '^https?://(?:(?:map|m[.]map|place[.]map|m[.]place|pcmap[.]place)[.]naver[.]com/(?:p/|v5/)?(?:entry/)?(?:place|restaurant|cafe|hospital|hairshop|beauty|accommodation|attraction)/[0-9]+|place[.]map[.]kakao[.]com/[0-9]+|(?:m[.])?map[.]kakao[.]com/link/map/[0-9]+)(?:[/?#]|$)';
  wish_pattern text := '가고[[:space:]]*싶|가[[:space:]]*보고[[:space:]]*싶|방문하고[[:space:]]*싶|가보고[[:space:]]*싶|가볼래|가[[:space:]]*보자';
  negative_wish text := '(안|별로)[[:space:]]*가고[[:space:]]*싶|가고[[:space:]]*싶지|가[[:space:]]*보고[[:space:]]*싶지|방문하고[[:space:]]*싶지|가기[[:space:]]*싫';
begin
  if viewer is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if coalesce(event_intent, '') not in ('shared','shared_place','want_place')
    or time_zone_name is null or not exists (select 1 from pg_timezone_names z where z.name = time_zone_name)
    or ((start_day is null) <> (end_day is null)) or (start_day is not null and (end_day <= start_day or end_day - start_day > 367))
    or page_offset is null or page_offset not between 0 and 10000
    or coalesce(length(place_text), 0) > 100 or coalesce(cardinality(terms), 0) > 8 or coalesce(cardinality(topic_terms), 0) > 40
    or exists (select 1 from unnest(coalesce(terms, '{}') || coalesce(topic_terms, '{}')) t where t is null or length(btrim(t)) not between 1 and 70)
    or num_nonnulls(center_latitude, center_longitude, radius_meters) not in (0, 3)
    or (radius_meters is not null and (nullif(btrim(place_text), '') is null or not (
      center_latitude between -90 and 90 and center_longitude between -180 and 180 and radius_meters between 100 and 20000))) then
    raise exception 'Invalid event filters' using errcode = '22023';
  end if;
  start_time := start_day::timestamp at time zone time_zone_name;
  end_time := end_day::timestamp at time zone time_zone_name;

  return query
  with allowed_rooms as materialized (
    select member.room_id from public.mimo_chat_members member where member.user_id = viewer
      and (chat_id is null or member.room_id = chat_id)
      and (person_id is null or exists (select 1 from public.mimo_chat_members peer where peer.room_id = member.room_id and peer.user_id = person_id))
  ), messages as (
    select m.seq, m.room_id, m.sender_id, m.created_at, m.body, m.link_share, m.photo_share,
      coalesce(m.link_share->>'note', m.photo_share->>'note', m.body) as snippet,
      coalesce(m.link_share->'tags', m.photo_share->'tags', '[]') ? '가고 싶어' as tagged_wish
    from allowed_rooms ar join public.mimo_chat_messages m on m.room_id = ar.room_id
    where m.schedule_id is null and (event_intent = 'want_place' or m.sender_id = viewer)
      and (m.link_share is not null or m.photo_share is not null or m.body ~* 'https?://' or (event_intent = 'want_place' and m.body ~ wish_pattern))
      and (start_time is null or (m.created_at >= start_time and m.created_at < end_time))
  ), events as (
    select m.*, coalesce(m.link_share->>'url', raw.url, preceding.link_share->>'url') as url,
      coalesce(nullif(m.link_share->>'title', ''), nullif(m.photo_share->>'title', ''), preceding.link_share->>'title') as title,
      coalesce(m.link_share->'screenshot'->'place', preceding.link_share->'screenshot'->'place') as screenshot_place,
      m.tagged_wish or (m.snippet ~ wish_pattern and m.snippet !~ negative_wish) as is_wish,
      m.link_share is not null or m.photo_share is not null or raw.url is not null as is_share
    from messages m
    left join lateral (
      select distinct rtrim((match.value)[1], '.,!?)]}') as url
      from regexp_matches(m.body, '(https?://[^[:space:]<>"“”]+)', 'gi') as match(value)
      where m.link_share is null and m.photo_share is null
    ) raw on true
    left join lateral (
      select p.link_share from (
        select previous.link_share, previous.schedule_id from public.mimo_chat_messages previous
        where event_intent = 'want_place' and m.link_share is null and m.photo_share is null and raw.url is null
          and m.snippet ~ '(여기|거기|저기|저곳|이곳|그곳)' and m.snippet ~ wish_pattern
          and previous.room_id = m.room_id and previous.seq < m.seq and previous.created_at >= m.created_at - interval '3 minutes'
          and previous.created_at <= m.created_at
        order by previous.seq desc limit 1
      ) p where p.schedule_id is null and (p.link_share->>'url' ~* venue_url or p.link_share #>> '{screenshot,place,name}' is not null
        or exists (select 1 from public.mimo_map_link_resolutions r where r.url_key = sha256(convert_to(p.link_share->>'url', 'UTF8'))
          and r.url = p.link_share->>'url' and r.place_id is not null))
    ) preceding on true
  ), matches as (
    select e.*, coalesce(p.name, e.screenshot_place->>'name') as name, coalesce(p.address, e.screenshot_place->>'address') as address,
      calc.distance, case when e.is_share and e.is_wish then 'share_wish' when e.is_share then 'share' else 'wish' end as label
    from events e
    left join public.mimo_map_link_resolutions r on r.url_key = sha256(convert_to(e.url, 'UTF8')) and r.url = e.url
    left join public.mimo_map_places p on p.id = r.place_id
    cross join lateral (select
      regexp_replace(lower(concat_ws(' ', e.title, e.snippet, p.name, p.category, p.region, p.address, e.screenshot_place::text)), '\s+', '', 'g') as searchable,
      case when center_latitude is not null and p.latitude is not null then 12742000 * asin(sqrt(least(1.0,
        sin(radians(p.latitude - center_latitude) / 2)^2 + cos(radians(center_latitude)) * cos(radians(p.latitude)) * sin(radians(p.longitude - center_longitude) / 2)^2))) end as distance
    ) calc
    where case event_intent
      when 'shared' then e.is_share
      when 'shared_place' then e.is_share and (p.id is not null or e.screenshot_place is not null or e.url ~* venue_url
        or e.title ~ '(카페|식당|맛집|공원|박물관|미술관|호텔|베이커리)')
      else e.is_wish end
      and (nullif(btrim(place_text), '') is null or case when calc.distance is not null then calc.distance <= radius_meters
        else strpos(calc.searchable, regexp_replace(lower(btrim(place_text)), '\s+', '', 'g')) > 0 end)
      and (coalesce(cardinality(terms), 0) = 0 or exists (select 1 from unnest(terms) t where strpos(calc.searchable, regexp_replace(lower(t), '\s+', '', 'g')) > 0))
      and (coalesce(cardinality(topic_terms), 0) = 0 or exists (select 1 from unnest(topic_terms) t where strpos(calc.searchable, regexp_replace(lower(t), '\s+', '', 'g')) > 0))
    order by calc.distance nulls last, e.created_at desc, e.seq desc, e.url nulls last
    limit 25 offset page_offset
  )
  select 'message'::text, m.seq::text, m.room_id, people.names,
    case when m.sender_id = viewer then '나' else public.mimo_profile(m.sender_id)->>'name' end,
    m.url, coalesce(m.name, m.title, ''), left(m.snippet, 300), m.created_at,
    null::date, null::integer, null::text, m.name, m.address, m.distance, m.label
  from matches m
  left join lateral (
    select string_agg(public.mimo_profile(member.user_id)->>'name', ', ' order by member.user_id) as names
    from public.mimo_chat_members member where member.room_id = m.room_id and member.user_id <> viewer
  ) people on true
  order by m.distance nulls last, m.created_at desc, m.seq desc, m.url nulls last;
end;
$$;

revoke all on function public.search_mimo_memory_events(text,text,date,date,uuid,uuid,text,double precision,double precision,integer,text[],text[],integer) from public, anon;
grant execute on function public.search_mimo_memory_events(text,text,date,date,uuid,uuid,text,double precision,double precision,integer,text[],text[],integer) to authenticated;
notify pgrst, 'reload schema';
commit;
