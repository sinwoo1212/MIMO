begin;

create function public.mimo_is_map_link(url text) returns boolean
language sql immutable set search_path = '' as $$
  select length(url) <= 8192 and url ~* '^https?://(?:naver[.]me|kko[.]to|kko[.]kakao[.]com|(?:m[.]|place[.])?map[.]naver[.]com|(?:m[.]|pcmap[.])place[.]naver[.]com|(?:m[.]|place[.])?map[.]kakao[.]com)/';
$$;

create table public.mimo_map_places (
  id bigint generated always as identity primary key,
  provider text not null check (provider in ('naver','kakao')),
  provider_place_id text not null check (provider_place_id ~ '^[0-9]{1,20}$'),
  canonical_url text not null,
  name text check (length(name) <= 160),
  category text check (length(category) <= 160),
  region text check (length(region) <= 160),
  address text check (length(address) <= 300),
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  check ((latitude is null) = (longitude is null)),
  unique (provider, provider_place_id)
);

-- The same original URL can occur in multiple personal records and shared memories.
create table public.mimo_map_link_resolutions (
  url_key bytea primary key,
  url text not null check (public.mimo_is_map_link(url)),
  place_id bigint references public.mimo_map_places(id),
  retry_at timestamptz not null,
  check (url_key = sha256(convert_to(url, 'UTF8')))
);

-- The source link and note stay attached to the original local memory identity.
create table public.mimo_saved_map_memories (
  user_id uuid not null references auth.users(id) on delete cascade,
  local_id text not null check (length(local_id) between 1 and 180),
  url text not null check (public.mimo_is_map_link(url)),
  title text not null check (length(title) <= 120),
  note text not null check (length(note) <= 100),
  tags text[] not null check (cardinality(tags) <= 3 and tags <@ array['사고 싶어','가고 싶어','재미있어']),
  created_at timestamptz not null,
  primary key (user_id, local_id)
);

create index mimo_shared_map_memories_room_idx on public.mimo_shared_memories (room_id, first_message_seq)
  where public.mimo_is_map_link(link_data->>'url');

alter table public.mimo_map_places enable row level security;
alter table public.mimo_map_link_resolutions enable row level security;
alter table public.mimo_saved_map_memories enable row level security;
revoke all on public.mimo_map_places, public.mimo_map_link_resolutions, public.mimo_saved_map_memories from public, anon, authenticated;
grant select, insert, update on public.mimo_saved_map_memories to authenticated;
create policy mimo_saved_map_memories_owner on public.mimo_saved_map_memories for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create function public.mimo_accessible_map_memories(viewer uuid)
returns table (kind text, memory_id text, room_id uuid, sender_id uuid, url text, title text, note text, tags jsonb, created_at timestamptz)
language sql stable set search_path = '' as $$
  select 'saved'::text, m.local_id, null::uuid, m.user_id, m.url, m.title, m.note, to_jsonb(m.tags), m.created_at
  from public.mimo_saved_map_memories m where m.user_id = viewer
  union all
  select 'shared'::text, s.id::text, s.room_id, s.sender_id, s.link_data->>'url', s.link_data->>'title',
    s.link_data->>'note', s.link_data->'tags', s.created_at
  from public.mimo_chat_members member join public.mimo_shared_memories s on s.room_id = member.room_id
  where member.user_id = viewer and public.mimo_is_map_link(s.link_data->>'url');
$$;

create function public.claim_mimo_map_links(viewer uuid, requested_url text default null)
returns table (url text) language sql volatile security definer set search_path = '' as $$
  with pending as (
    select distinct m.url from public.mimo_accessible_map_memories(viewer) m
    left join public.mimo_map_link_resolutions r on r.url_key = sha256(convert_to(m.url, 'UTF8'))
    where (requested_url is null or m.url = requested_url) and (r.retry_at is null or r.retry_at <= now())
    order by m.url limit 6
  )
  insert into public.mimo_map_link_resolutions as r (url_key, url, retry_at)
    select sha256(convert_to(p.url, 'UTF8')), p.url, now() + interval '2 minutes' from pending p
    on conflict (url_key) do update set retry_at = excluded.retry_at
    where r.retry_at <= now() and r.url = excluded.url
    returning r.url;
$$;

create function public.finish_mimo_map_link(original_url text, place_data jsonb, retry_seconds integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  resolved_id bigint;
  resolution_key bytea := sha256(convert_to(original_url, 'UTF8'));
begin
  if not exists (select 1 from public.mimo_map_link_resolutions r where r.url_key = resolution_key and r.url = original_url) then return; end if;
  if jsonb_typeof(place_data) = 'object' then
    insert into public.mimo_map_places as p (provider, provider_place_id, canonical_url, name, category, region, address, latitude, longitude)
      values (place_data->>'provider', place_data->>'provider_place_id', place_data->>'canonical_url',
        place_data->>'name', place_data->>'category', place_data->>'region', place_data->>'address',
        (place_data->>'latitude')::double precision, (place_data->>'longitude')::double precision)
      on conflict (provider, provider_place_id) do update set
        name = coalesce(excluded.name, p.name), category = coalesce(excluded.category, p.category),
        region = coalesce(excluded.region, p.region), address = coalesce(excluded.address, p.address),
        latitude = coalesce(excluded.latitude, p.latitude), longitude = coalesce(excluded.longitude, p.longitude)
      returning p.id into resolved_id;
  end if;
  update public.mimo_map_link_resolutions r
    set place_id = coalesce(resolved_id, r.place_id), retry_at = now() + make_interval(secs => greatest(120, least(retry_seconds, 2592000)))
    where r.url_key = resolution_key and r.url = original_url;
end;
$$;

create function public.get_mimo_map_memory_place(saved_id text default null, shared_id uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(p) - 'id'
  from public.mimo_accessible_map_memories((select auth.uid())) m
  join public.mimo_map_link_resolutions r on r.url_key = sha256(convert_to(m.url, 'UTF8')) and r.url = m.url
  join public.mimo_map_places p on p.id = r.place_id
  where (shared_id is null and m.kind = 'saved' and m.memory_id = saved_id)
     or (saved_id is null and m.kind = 'shared' and m.memory_id = shared_id::text);
$$;

create function public.search_mimo_map_memories(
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
    cross join lateral (select case when center_latitude is not null and p.latitude is not null then
      12742000 * asin(sqrt(least(1.0, sin(radians(p.latitude - center_latitude) / 2)^2
        + cos(radians(center_latitude)) * cos(radians(p.latitude)) * sin(radians(p.longitude - center_longitude) / 2)^2)))
      end as meters) d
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

revoke all on function public.mimo_accessible_map_memories(uuid), public.claim_mimo_map_links(uuid,text),
  public.finish_mimo_map_link(text,jsonb,integer), public.get_mimo_map_memory_place(text,uuid),
  public.search_mimo_map_memories(text,text,text,text,double precision,double precision,double precision,text,uuid,integer,integer) from public, anon, authenticated;
grant execute on function public.claim_mimo_map_links(uuid,text), public.finish_mimo_map_link(text,jsonb,integer) to service_role;
grant execute on function public.get_mimo_map_memory_place(text,uuid),
  public.search_mimo_map_memories(text,text,text,text,double precision,double precision,double precision,text,uuid,integer,integer) to authenticated;

notify pgrst, 'reload schema';
commit;
