begin;

-- Preserve existing requests: every old row is still pending.
alter table public.mimo_friend_requests
  add column if not exists status text not null default 'pending'
    check (status in ('pending', 'accepted')),
  add column if not exists accepted_at timestamptz;

create table if not exists public.mimo_friendships (
  user_low uuid not null references auth.users(id) on delete cascade,
  user_high uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_low, user_high),
  constraint mimo_friendship_order check (user_low < user_high)
);
alter table public.mimo_friendships enable row level security;
revoke all on public.mimo_friendships from anon, authenticated;
grant select on public.mimo_friendships to authenticated;
drop policy if exists mimo_friendship_participants on public.mimo_friendships;
create policy mimo_friendship_participants on public.mimo_friendships
  for select to authenticated
  using ((select auth.uid()) in (user_low, user_high));

-- A private, minimal profile projection for use by the authenticated RPCs.
-- avatar_url is optional Auth user metadata; existing users need no backfill.
create or replace function public.mimo_profile(profile_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', u.id,
    'username', split_part(u.email, '@', 1),
    'name', coalesce(nullif(left(u.raw_user_meta_data->>'nickname', 80), ''), split_part(u.email, '@', 1)),
    'avatarUrl', case when length(u.raw_user_meta_data->>'avatar_url') <= 2048
      and (u.raw_user_meta_data->>'avatar_url') ~ '^https://[^[:space:]]+$'
      then u.raw_user_meta_data->>'avatar_url' else null end
  ) from auth.users u where u.id = profile_id;
$$;
revoke all on function public.mimo_profile(uuid) from public, anon, authenticated;

create or replace function public.get_mimo_social_state()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare viewer uuid := auth.uid(); result jsonb;
begin
  if viewer is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select jsonb_build_object(
    'friends', coalesce((
      select jsonb_agg(public.mimo_profile(case when f.user_low = viewer then f.user_high else f.user_low end)
        order by f.created_at, f.user_low, f.user_high)
      from public.mimo_friendships f where viewer in (f.user_low, f.user_high)
    ), '[]'::jsonb),
    'notices', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'title', '친구 요청이 왔어요', 'sender', public.mimo_profile(r.sender_id),
        'createdAt', r.created_at, 'status', r.status, 'acceptedAt', r.accepted_at
      ) order by r.created_at desc, r.id)
      from public.mimo_friend_requests r where r.recipient_id = viewer
    ), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;
revoke all on function public.get_mimo_social_state() from public, anon;
grant execute on function public.get_mimo_social_state() to authenticated;

-- Serialize all operations on the same unordered pair, including opposite
-- requests and acceptance. Unique constraints remain the final invariant.
create or replace function public.send_mimo_friend_request(target_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare viewer uuid := auth.uid(); lo uuid; hi uuid;
begin
  if viewer is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if target_id is null or target_id = viewer then raise exception 'Invalid recipient'; end if;
  lo := least(viewer, target_id); hi := greatest(viewer, target_id);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(lo::text || ':' || hi::text, 0));
  if not exists (select 1 from auth.users u where u.id = target_id
    and split_part(u.email, '@', 2) = 'login.mimo.invalid') then raise exception 'Recipient not found'; end if;
  if exists (select 1 from public.mimo_friendships f where f.user_low = lo and f.user_high = hi) then
    raise exception 'Already friends';
  end if;
  if exists (select 1 from public.mimo_friend_requests r where r.sender_id = target_id and r.recipient_id = viewer) then
    raise exception 'Request already received';
  end if;
  insert into public.mimo_friend_requests(sender_id, recipient_id)
    values (viewer, target_id) on conflict do nothing;
end;
$$;
revoke all on function public.send_mimo_friend_request(uuid) from public, anon;
grant execute on function public.send_mimo_friend_request(uuid) to authenticated;

create or replace function public.accept_mimo_friend_request(request_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare viewer uuid := auth.uid(); req public.mimo_friend_requests%rowtype; lo uuid; hi uuid;
begin
  if viewer is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select * into req from public.mimo_friend_requests r where r.id = request_id;
  if not found or req.recipient_id <> viewer then
    raise exception 'Request not found' using errcode = '42501';
  end if;
  lo := least(req.sender_id, req.recipient_id); hi := greatest(req.sender_id, req.recipient_id);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(lo::text || ':' || hi::text, 0));
  select * into req from public.mimo_friend_requests r where r.id = request_id for update;
  if not found or req.recipient_id <> viewer then raise exception 'Request not found' using errcode = '42501'; end if;
  if req.status = 'accepted' then return; end if;
  if req.status <> 'pending' or req.sender_id = viewer then raise exception 'Invalid request'; end if;
  insert into public.mimo_friendships(user_low, user_high) values (lo, hi) on conflict do nothing;
  update public.mimo_friend_requests set status = 'accepted', accepted_at = now() where id = req.id;
end;
$$;
revoke all on function public.accept_mimo_friend_request(uuid) from public, anon;
grant execute on function public.accept_mimo_friend_request(uuid) to authenticated;

-- Keep the existing search return signature so the first migration remains
-- compatible; avatar data is supplied through the social-state projection.
create or replace function public.search_mimo_users(search_term text)
returns table (id uuid, username text, nickname text, request_status text)
language plpgsql stable security definer set search_path = ''
as $$
declare viewer uuid := auth.uid(); term text := lower(btrim(search_term));
begin
  if viewer is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if term is null or term !~ '^[a-z0-9_]{1,32}$' then return; end if;
  return query
    select u.id, split_part(u.email, '@', 1)::text,
      coalesce(nullif(left(u.raw_user_meta_data->>'nickname', 80), ''), split_part(u.email, '@', 1))::text,
      case when f.user_low is not null then 'friend'
           when r.sender_id = viewer then 'sent'
           when r.recipient_id = viewer then 'received' else 'none' end::text
    from auth.users u
    left join public.mimo_friendships f on f.user_low = least(viewer, u.id) and f.user_high = greatest(viewer, u.id)
    left join public.mimo_friend_requests r on (r.sender_id = viewer and r.recipient_id = u.id)
      or (r.recipient_id = viewer and r.sender_id = u.id)
    where u.id <> viewer and split_part(u.email, '@', 2) = 'login.mimo.invalid'
      and split_part(u.email, '@', 1) ~ '^[a-z0-9_]{1,32}$'
      and left(split_part(u.email, '@', 1), length(term)) = term
    order by (split_part(u.email, '@', 1) = term) desc, u.email limit 20;
end;
$$;
revoke all on function public.search_mimo_users(text) from public, anon;
grant execute on function public.search_mimo_users(text) to authenticated;

-- Realtime is optional: the app also refreshes on focus, foreground and polls.
do $$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_catalog.pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'mimo_friend_requests') then
      alter publication supabase_realtime add table public.mimo_friend_requests;
    end if;
    if not exists (select 1 from pg_catalog.pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'mimo_friendships') then
      alter publication supabase_realtime add table public.mimo_friendships;
    end if;
  end if;
end;
$$;
notify pgrst, 'reload schema';
commit;
