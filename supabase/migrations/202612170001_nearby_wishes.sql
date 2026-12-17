begin;

alter table public.mimo_saved_map_memories add column thumbnail_url text check (length(thumbnail_url) <= 8192);

-- Extract the existing map search's Haversine calculation for both callers.
create function public.mimo_map_distance_meters(lat double precision, lng double precision,
  center_lat double precision, center_lng double precision) returns double precision
language sql immutable strict set search_path = '' as $$
  select 12742000 * asin(sqrt(least(1.0, sin(radians(lat - center_lat) / 2)^2
    + cos(radians(center_lat)) * cos(radians(lat)) * sin(radians(lng - center_lng) / 2)^2)));
$$;
revoke all on function public.mimo_map_distance_meters(double precision,double precision,double precision,double precision) from public, anon, authenticated;

create or replace function public.search_mimo_map_memories(
  place_name text default null, place_category text default null, place_region text default null, place_address text default null,
  center_latitude double precision default null, center_longitude double precision default null, radius_meters double precision default null,
  memory_kind text default null, chat_id uuid default null, page_size integer default 50, page_offset integer default 0
) returns table (
  kind text, memory_id text, room_id uuid, sender_id uuid, original_url text, title text, note text, tags jsonb,
  created_at timestamptz, place jsonb, distance_meters double precision
) language plpgsql stable security definer set search_path = '' as $$
begin
  if num_nonnulls(center_latitude, center_longitude, radius_meters) not in (0, 3)
    or (radius_meters is not null and not (center_latitude between -90 and 90 and center_longitude between -180 and 180 and radius_meters > 0 and radius_meters <= 20000000))
    or (memory_kind is not null and memory_kind not in ('saved', 'shared')) then
    raise exception 'Invalid map filter' using errcode = '22023';
  end if;
  return query
    select m.kind, m.memory_id, m.room_id, m.sender_id, m.url, m.title, m.note, m.tags, m.created_at, to_jsonb(p) - 'id', d.meters
    from public.mimo_accessible_map_memories((select auth.uid())) m
    join public.mimo_map_link_resolutions r on r.url_key = sha256(convert_to(m.url, 'UTF8')) and r.url = m.url
    join public.mimo_map_places p on p.id = r.place_id
    cross join lateral (select public.mimo_map_distance_meters(p.latitude, p.longitude, center_latitude, center_longitude) as meters) d
    where (memory_kind is null or m.kind = memory_kind) and (chat_id is null or m.room_id = chat_id)
      and (nullif(btrim(place_name), '') is null or strpos(lower(p.name), lower(btrim(place_name))) > 0)
      and (nullif(btrim(place_category), '') is null or strpos(lower(p.category), lower(btrim(place_category))) > 0)
      and (nullif(btrim(place_region), '') is null or strpos(lower(p.region), lower(btrim(place_region))) > 0)
      and (nullif(btrim(place_address), '') is null or strpos(lower(p.address), lower(btrim(place_address))) > 0)
      and (radius_meters is null or d.meters <= radius_meters)
    order by d.meters nulls last, m.created_at desc, m.kind, m.memory_id
    limit greatest(1, least(page_size, 100)) offset greatest(0, coalesce(page_offset, 0));
end;
$$;

-- Nearby discovery is independent of the natural-language search pagination.
-- Filter and collapse provider identities before applying the page limit.
create function public.nearby_mimo_wishes(
  center_latitude double precision, center_longitude double precision,
  radius_meters integer default 5000, page_size integer default 20,
  page_offset integer default 0, confirmed_photos jsonb default '[]'::jsonb
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  wish text := U&'\AC00\ACE0 \C2F6\C5B4';
begin
  if viewer is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if center_latitude is null or center_longitude is null or
     not (center_latitude between -90 and 90 and center_longitude between -180 and 180)
     or radius_meters is null or radius_meters not in (1000,3000,5000,10000)
     or page_size is null or page_size not between 1 and 100 or page_offset is null or page_offset < 0
     or confirmed_photos is null or jsonb_typeof(confirmed_photos) <> 'array'
     or jsonb_array_length(confirmed_photos) > 200 then
    raise exception 'Invalid nearby filter' using errcode = '22023';
  end if;
  return (
    with memories as (
      select m.*, p.id as place_id, to_jsonb(p) - 'id' as place,
        p.latitude, p.longitude,
        case when m.kind = 'shared' then s.link_data->>'thumbnailUrl' else saved.thumbnail_url end as thumbnail_url
      from public.mimo_accessible_map_memories(viewer) m
      left join public.mimo_map_link_resolutions r on r.url_key = sha256(convert_to(m.url, 'UTF8')) and r.url = m.url
      left join public.mimo_map_places p on p.id = r.place_id
      left join public.mimo_shared_memories s on m.kind = 'shared' and s.id::text = m.memory_id
      left join public.mimo_saved_map_memories saved on m.kind = 'saved' and saved.user_id = viewer and saved.local_id = m.memory_id
      where m.tags ? wish
    ), photo_inputs as (
      select 'local'::text as kind, f.id as memory_id, null::uuid as room_id, viewer as sender_id,
        ''::text as url, f.name as title, f.name, f.address, f.created_at, null::text as thumbnail_url
      from jsonb_to_recordset(confirmed_photos) as f(id text, name text, address text, created_at timestamptz)
      union all
      select 'shared', s.id::text, s.room_id, s.sender_id, s.link_data->>'url', s.link_data->>'title',
        s.link_data->'screenshot'->'place'->>'name', s.link_data->'screenshot'->'place'->>'address', s.created_at,
        'mimo-image:' || (s.link_data->'screenshot'->>'path')
      from public.mimo_shared_memories s join public.mimo_chat_members member on member.room_id = s.room_id
      where member.user_id = viewer and s.link_data->'tags' ? wish
        and s.link_data->'screenshot'->'place'->>'verification' = 'user_confirmed'
        and s.link_data->'screenshot'->>'path' ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$'
    ), photo_matches as (
      -- A confirmed photo must match an existing unique exact name AND address;
      -- never infer a coordinate from OCR, region, or a similar business name.
      select f.kind, f.memory_id, f.room_id, f.sender_id,
        f.url, f.title, ''::text as note, jsonb_build_array(wish) as tags,
        f.created_at, p.id as place_id, to_jsonb(p) - 'id' as place, p.latitude, p.longitude,
        f.thumbnail_url
      from photo_inputs f
      join lateral (
        select min(candidate.id) as id from public.mimo_map_places candidate
        where candidate.latitude is not null and candidate.longitude is not null
          and lower(btrim(candidate.name)) = lower(btrim(f.name))
          and lower(btrim(candidate.address)) = lower(btrim(f.address))
        having count(*) = 1
      ) match on true
      join public.mimo_map_places p on p.id = match.id
      where length(f.memory_id) between 1 and 180 and nullif(btrim(f.name),'') is not null
        and nullif(btrim(f.address),'') is not null and f.created_at is not null
    ), candidates as (
      select * from memories union all select * from photo_matches
    ), distances as (
      select c.*, public.mimo_map_distance_meters(c.latitude, c.longitude, center_latitude, center_longitude) as distance_meters
      from candidates c where c.latitude is not null and c.longitude is not null
    ), unique_places as (
      select distinct on (place_id) * from distances where distance_meters <= radius_meters
      order by place_id, distance_meters, created_at desc, kind, memory_id
    ), page as (
      select * from unique_places order by distance_meters, created_at desc, kind, memory_id
      limit page_size offset page_offset
    ) select jsonb_build_object(
      'rows', coalesce((select jsonb_agg(to_jsonb(page) - 'place_id' - 'latitude' - 'longitude' order by distance_meters, created_at desc, kind, memory_id) from page), '[]'::jsonb),
      'total', (select count(*) from unique_places),
      'located', (select count(*) from distances),
      'unlocated', (select count(*) from memories where latitude is null or longitude is null)
        + (select count(*) from public.mimo_shared_memories s join public.mimo_chat_members member on member.room_id = s.room_id
          where member.user_id = viewer and s.link_data->'tags' ? wish and not public.mimo_is_map_link(s.link_data->>'url')
            and not exists (select 1 from photo_matches p where p.kind = 'shared' and p.memory_id = s.id::text))
        + (select count(*) from public.mimo_chat_messages m join public.mimo_chat_members member on member.room_id = m.room_id
          where member.user_id = viewer and m.photo_share->'tags' ? wish)
    )
  );
end;
$$;
revoke all on function public.nearby_mimo_wishes(double precision,double precision,integer,integer,integer,jsonb) from public, anon, authenticated;
grant execute on function public.nearby_mimo_wishes(double precision,double precision,integer,integer,integer,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
