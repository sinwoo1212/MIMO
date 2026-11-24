begin;

-- Private request data is readable only by its two participants. Writes go
-- through an authenticated RPC, which derives the sender from the JWT.
create table if not exists public.mimo_friend_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint mimo_no_self_request check (sender_id <> recipient_id)
);
create unique index if not exists mimo_friend_request_pair
  on public.mimo_friend_requests (least(sender_id, recipient_id), greatest(sender_id, recipient_id));
alter table public.mimo_friend_requests enable row level security;
revoke all on public.mimo_friend_requests from anon, authenticated;
grant select on public.mimo_friend_requests to authenticated;
drop policy if exists mimo_request_participants on public.mimo_friend_requests;
create policy mimo_request_participants on public.mimo_friend_requests
  for select to authenticated
  using ((select auth.uid()) in (sender_id, recipient_id));

-- Search returns a bounded public projection, never email addresses or auth
-- metadata. Read the canonical login identifier, not editable username metadata.
create or replace function public.search_mimo_users(search_term text)
returns table (id uuid, username text, nickname text, request_status text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  viewer uuid := auth.uid();
  term text := lower(btrim(search_term));
begin
  if viewer is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if term is null or term !~ '^[a-z0-9_]{1,32}$' then return; end if;
  return query
    select u.id, split_part(u.email, '@', 1)::text,
      coalesce(nullif(left(u.raw_user_meta_data->>'nickname', 80), ''), split_part(u.email, '@', 1))::text,
      case when r.sender_id = viewer then 'sent'
           when r.recipient_id = viewer then 'received' else 'none' end::text
    from auth.users u
    left join public.mimo_friend_requests r
      on (r.sender_id = viewer and r.recipient_id = u.id)
      or (r.recipient_id = viewer and r.sender_id = u.id)
    where u.id <> viewer
      and split_part(u.email, '@', 2) = 'login.mimo.invalid'
      and split_part(u.email, '@', 1) ~ '^[a-z0-9_]{1,32}$'
      and left(split_part(u.email, '@', 1), length(term)) = term
    order by (split_part(u.email, '@', 1) = term) desc, u.email
    limit 20;
end;
$$;
revoke all on function public.search_mimo_users(text) from public, anon;
grant execute on function public.search_mimo_users(text) to authenticated;

create or replace function public.send_mimo_friend_request(target_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare viewer uuid := auth.uid();
begin
  if viewer is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if target_id is null or target_id = viewer then raise exception 'Invalid recipient'; end if;
  if not exists (select 1 from auth.users u where u.id = target_id
    and split_part(u.email, '@', 2) = 'login.mimo.invalid') then
    raise exception 'Recipient not found';
  end if;
  insert into public.mimo_friend_requests(sender_id, recipient_id)
    values (viewer, target_id) on conflict do nothing;
  if exists (select 1 from public.mimo_friend_requests r
    where r.sender_id = target_id and r.recipient_id = viewer) then
    raise exception 'Request already received';
  end if;
end;
$$;
revoke all on function public.send_mimo_friend_request(uuid) from public, anon;
grant execute on function public.send_mimo_friend_request(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
