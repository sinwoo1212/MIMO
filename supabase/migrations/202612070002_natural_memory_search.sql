begin;

-- This migration can be applied independently when an existing project has
-- the prerequisite schema but does not have its older migration history.
do $$
begin
  if to_regclass('public.mimo_chat_members') is null
    or to_regclass('public.mimo_chat_messages') is null
    or to_regclass('public.mimo_shared_memories') is null
    or to_regprocedure('public.mimo_is_chat_member(uuid)') is null
    or to_regprocedure('public.mimo_schedule_visible(public.mimo_schedules)') is null then
    raise exception 'Natural memory search requires the group chat, shared memories and group schedule schema';
  end if;
  if to_regclass('public.mimo_map_places') is null
    or to_regclass('public.mimo_map_link_resolutions') is null
    or to_regclass('public.mimo_saved_map_memories') is null
    or not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'search_mimo_map_memories') then
    raise exception 'Natural memory search requires the complete map places schema';
  end if;
end;
$$;

create index if not exists mimo_chat_messages_room_date_idx on public.mimo_chat_messages (room_id, created_at desc, seq desc);
create index if not exists mimo_schedules_room_visit_date_idx on public.mimo_schedules (room_id, visit_date);

create or replace function public.search_mimo_natural_memories(
  sources text[], time_zone_name text, start_day date, end_day date, current_day date,
  person_id uuid, chat_id uuid, place_text text, center_latitude double precision, center_longitude double precision,
  radius_meters integer, terms text[], topic_terms text[], schedule_status text
) returns table (
  kind text, id text, room_id uuid, room_name text, sender_name text, source_url text, title text, snippet text,
  created_at timestamptz, visit_date date, start_minute integer, status text,
  place_name text, place_address text, distance_meters double precision
) language plpgsql stable security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  start_time timestamptz;
  end_time timestamptz;
begin
  if viewer is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if time_zone_name is null or not exists (select 1 from pg_timezone_names z where z.name = time_zone_name)
    or current_day is null or ((start_day is null) <> (end_day is null))
    or (start_day is not null and (end_day <= start_day or end_day - start_day > 367))
    or coalesce(cardinality(sources), 0) not between 1 and 3 or not sources <@ array['schedule','message','memory']
    or coalesce(schedule_status, '') not in ('any','confirmed','pending','cancelled')
    or coalesce(length(place_text), 0) > 100 or coalesce(cardinality(terms), 0) > 8 or coalesce(cardinality(topic_terms), 0) > 40
    or exists (select 1 from unnest(coalesce(terms, '{}') || coalesce(topic_terms, '{}')) t where t is null or length(btrim(t)) not between 1 and 70)
    or num_nonnulls(center_latitude, center_longitude, radius_meters) not in (0, 3)
    or (radius_meters is not null and (nullif(btrim(place_text), '') is null or not (
      center_latitude between -90 and 90 and center_longitude between -180 and 180 and radius_meters between 100 and 20000))) then
    raise exception 'Invalid search filters' using errcode = '22023';
  end if;
  start_time := start_day::timestamp at time zone time_zone_name;
  end_time := end_day::timestamp at time zone time_zone_name;

  return query
  with allowed_rooms as materialized (
    select member.room_id from public.mimo_chat_members member
    where member.user_id = viewer and (chat_id is null or member.room_id = chat_id)
      and (person_id is null or exists (select 1 from public.mimo_chat_members peer where peer.room_id = member.room_id and peer.user_id = person_id))
  ), records as (
    select 'schedule'::text as kind, s.id, s.room_id, s.created_by as sender_id, s.memory->>'url' as url,
      s.memory->>'title' as title, coalesce(link.link_data->>'note', '') as snippet, coalesce(link.link_data->'tags', '[]')::text as tags,
      s.created_at, s.visit_date, s.proposed_start as start_minute,
      case when s.cancelled_at is not null then 'cancelled' when s.confirmed_at is not null then 'confirmed' else 'pending' end as status,
      ''::text as extra
    from allowed_rooms ar join public.mimo_schedules s on s.room_id = ar.room_id
    left join public.mimo_shared_memories link on link.id = s.shared_memory_id and link.room_id = s.room_id
    where 'schedule' = any(sources) and public.mimo_schedule_visible(s)
      and (person_id is null or s.group_participants is null or s.group_participants ? person_id::text)
      and (start_day is null or (s.visit_date >= start_day and s.visit_date < end_day))
      and (schedule_status = 'any' or schedule_status = case when s.cancelled_at is not null then 'cancelled' when s.confirmed_at is not null then 'confirmed' else 'pending' end)
    union all
    select 'message', m.seq::text, m.room_id, m.sender_id, m.link_share->>'url',
      coalesce(nullif(m.photo_share->>'title',''), m.link_share->>'title', ''),
      case when m.photo_share is not null then coalesce(m.photo_share->>'note','') else m.body end,
      coalesce(m.photo_share->'tags', m.link_share->'tags', '[]')::text,
      m.created_at, null, null, null, ''
    from allowed_rooms ar join public.mimo_chat_messages m on m.room_id = ar.room_id
    where ('message' = any(sources) or ('memory' = any(sources) and m.photo_share is not null)) and m.schedule_id is null
      and (start_time is null or (m.created_at >= start_time and m.created_at < end_time))
    union all
    select 'shared', s.id::text, s.room_id, s.sender_id, s.link_data->>'url', s.link_data->>'title',
      coalesce(s.link_data->>'note',''), coalesce(s.link_data->'tags','[]')::text, s.created_at, null, null, null,
      concat_ws(' ', s.link_data #>> '{screenshot,description}', s.link_data #>> '{screenshot,text}',
        s.link_data #>> '{screenshot,place,name}', s.link_data #>> '{screenshot,place,region}', s.link_data #>> '{screenshot,place,address}',
        s.link_data #>> '{screenshot,place,type}', s.link_data #>> '{screenshot,keywords}')
    from allowed_rooms ar join public.mimo_shared_memories s on s.room_id = ar.room_id
    where 'memory' = any(sources) and (start_time is null or (s.created_at >= start_time and s.created_at < end_time))
    union all
    select 'saved', m.local_id, null, viewer, m.url, m.title, m.note, m.tags::text, m.created_at, null, null, null, ''
    from public.mimo_saved_map_memories m where 'memory' = any(sources) and m.user_id = viewer and person_id is null and chat_id is null
      and (start_time is null or (m.created_at >= start_time and m.created_at < end_time))
  ), matched as (
    select r.*, p.name as place_name, p.address as place_address, calc.distance,
      row_number() over (partition by r.kind order by
        case when r.kind = 'schedule' and start_day is null then
          case when r.status <> 'cancelled' and r.visit_date >= current_day then 0 else 1 end end,
        case when r.kind = 'schedule' and start_day is null and r.visit_date >= current_day then r.visit_date end asc,
        calc.distance asc nulls last, r.created_at desc, r.id) as rank
    from records r
    left join public.mimo_map_link_resolutions resolution on resolution.url_key = sha256(convert_to(r.url, 'UTF8')) and resolution.url = r.url
    left join public.mimo_map_places p on p.id = resolution.place_id
    cross join lateral (select
      case when center_latitude is not null and p.latitude is not null then 12742000 * asin(sqrt(least(1.0,
        sin(radians(p.latitude - center_latitude) / 2)^2 + cos(radians(center_latitude)) * cos(radians(p.latitude)) * sin(radians(p.longitude - center_longitude) / 2)^2))) end as distance,
      regexp_replace(lower(concat_ws(' ', r.title, r.snippet, r.tags, r.extra, p.name, p.category, p.region, p.address)), '\s+', '', 'g') as searchable,
      regexp_replace(lower(concat_ws(' ', r.title, r.snippet, r.extra, p.name, p.region, p.address)), '\s+', '', 'g') as location
    ) calc
    where (nullif(btrim(place_text), '') is null or
        case when calc.distance is not null then calc.distance <= radius_meters
        else strpos(calc.location, regexp_replace(lower(btrim(place_text)), '\s+', '', 'g')) > 0 end)
      and (coalesce(cardinality(terms), 0) = 0 or exists (select 1 from unnest(terms) t where strpos(calc.searchable, regexp_replace(lower(t), '\s+', '', 'g')) > 0))
      and (coalesce(cardinality(topic_terms), 0) = 0 or exists (select 1 from unnest(topic_terms) t where strpos(calc.searchable, regexp_replace(lower(t), '\s+', '', 'g')) > 0))
  )
  select m.kind, m.id, m.room_id, people.names,
    case when m.sender_id = viewer then '나' else public.mimo_profile(m.sender_id)->>'name' end,
    m.url, coalesce(m.title, ''), left(m.snippet, 300), m.created_at, m.visit_date, m.start_minute, m.status,
    m.place_name, m.place_address, m.distance
  from matched m
  left join lateral (
    select string_agg(public.mimo_profile(member.user_id)->>'name', ', ' order by member.user_id) as names
    from public.mimo_chat_members member where member.room_id = m.room_id and member.user_id <> viewer
  ) people on true
  where m.rank <= case when m.kind = 'message' then 24 else 12 end
  order by case m.kind when 'schedule' then 0 when 'message' then 1 else 2 end, m.rank, m.kind;
end;
$$;

create or replace function public.get_mimo_message_context(chat_id uuid, around_seq bigint)
returns setof public.mimo_chat_messages language sql stable security definer set search_path = '' as $$
  with anchor as (
    select m.seq from public.mimo_chat_messages m where m.room_id = chat_id and m.seq = around_seq
      and public.mimo_is_chat_member(chat_id)
      and (m.schedule_id is null or exists (select 1 from public.mimo_schedules s where s.id = m.schedule_id and public.mimo_schedule_visible(s)))
  ), nearby as (
    (select m.* from anchor a join public.mimo_chat_messages m on m.room_id = chat_id and m.seq <= a.seq
     where m.schedule_id is null or exists (select 1 from public.mimo_schedules s where s.id = m.schedule_id and public.mimo_schedule_visible(s))
     order by m.seq desc limit 8)
    union all
    (select m.* from anchor a join public.mimo_chat_messages m on m.room_id = chat_id and m.seq > a.seq
     where m.schedule_id is null or exists (select 1 from public.mimo_schedules s where s.id = m.schedule_id and public.mimo_schedule_visible(s))
     order by m.seq limit 7)
  ) select * from nearby order by seq;
$$;

revoke all on function public.search_mimo_natural_memories(text[],text,date,date,date,uuid,uuid,text,double precision,double precision,integer,text[],text[],text),
  public.get_mimo_message_context(uuid,bigint) from public, anon;
grant execute on function public.search_mimo_natural_memories(text[],text,date,date,date,uuid,uuid,text,double precision,double precision,integer,text[],text[],text),
  public.get_mimo_message_context(uuid,bigint) to authenticated;

notify pgrst, 'reload schema';
commit;
