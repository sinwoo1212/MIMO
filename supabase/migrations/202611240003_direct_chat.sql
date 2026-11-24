begin;

create table if not exists public.mimo_chat_rooms (
  id uuid primary key default gen_random_uuid(),
  user_low uuid not null references auth.users(id) on delete cascade,
  user_high uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(user_low, user_high), check(user_low < user_high)
);
create table if not exists public.mimo_chat_members (
  room_id uuid not null references public.mimo_chat_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  last_read_seq bigint not null default 0 check(last_read_seq >= 0),
  primary key(room_id, user_id)
);
create index if not exists mimo_chat_members_user on public.mimo_chat_members(user_id, room_id);
create table if not exists public.mimo_chat_messages (
  seq bigint generated always as identity primary key,
  room_id uuid not null references public.mimo_chat_rooms(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  client_id text not null check(length(client_id) between 8 and 160),
  body text not null check(length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default clock_timestamp(),
  unique(sender_id, client_id)
);
create index if not exists mimo_chat_messages_room_seq on public.mimo_chat_messages(room_id, seq desc);

-- Only trusted server writes create rooms and their two participants.
create or replace function public.mimo_create_friend_chat()
returns trigger language plpgsql security definer set search_path = '' as $$
declare chat_id uuid;
begin
  insert into public.mimo_chat_rooms(user_low,user_high,created_at)
    values(new.user_low,new.user_high,new.created_at)
    on conflict(user_low,user_high) do update set user_low = excluded.user_low
    returning id into chat_id;
  insert into public.mimo_chat_members(room_id,user_id) values(chat_id,new.user_low),(chat_id,new.user_high)
    on conflict do nothing;
  return new;
end; $$;
revoke all on function public.mimo_create_friend_chat() from public, anon, authenticated;
drop trigger if exists mimo_friend_chat on public.mimo_friendships;
create trigger mimo_friend_chat after insert on public.mimo_friendships
  for each row execute function public.mimo_create_friend_chat();

-- Existing friends, including pairs whose accepted request predates this release.
insert into public.mimo_chat_rooms(user_low,user_high,created_at)
  select user_low,user_high,created_at from public.mimo_friendships on conflict do nothing;
insert into public.mimo_chat_members(room_id,user_id)
  select id,user_low from public.mimo_chat_rooms union all select id,user_high from public.mimo_chat_rooms
  on conflict do nothing;

alter table public.mimo_chat_rooms enable row level security;
alter table public.mimo_chat_members enable row level security;
alter table public.mimo_chat_messages enable row level security;
revoke all on public.mimo_chat_rooms, public.mimo_chat_members, public.mimo_chat_messages from anon, authenticated;
grant select on public.mimo_chat_rooms, public.mimo_chat_members, public.mimo_chat_messages to authenticated;

create or replace function public.mimo_is_chat_member(chat_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.mimo_chat_rooms r where r.id = chat_id and auth.uid() in (r.user_low,r.user_high));
$$;
revoke all on function public.mimo_is_chat_member(uuid) from public, anon;
grant execute on function public.mimo_is_chat_member(uuid) to authenticated;
drop policy if exists mimo_chat_rooms_read on public.mimo_chat_rooms;
create policy mimo_chat_rooms_read on public.mimo_chat_rooms for select to authenticated
  using ((select auth.uid()) in (user_low,user_high));
drop policy if exists mimo_chat_members_read on public.mimo_chat_members;
create policy mimo_chat_members_read on public.mimo_chat_members for select to authenticated
  using (public.mimo_is_chat_member(room_id));
drop policy if exists mimo_chat_messages_read on public.mimo_chat_messages;
create policy mimo_chat_messages_read on public.mimo_chat_messages for select to authenticated
  using (public.mimo_is_chat_member(room_id));

create or replace function public.get_mimo_chats()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare viewer uuid := auth.uid(); result jsonb;
begin
  if viewer is null then raise exception 'Authentication required' using errcode='42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',r.id,'peer',public.mimo_profile(case when r.user_low=viewer then r.user_high else r.user_low end),
    'createdAt',r.created_at,'lastMessage',msg.body,'lastMessageAt',msg.created_at,
    'peerReadSeq',peer.last_read_seq,
    'unreadCount',(select count(*) from public.mimo_chat_messages m where m.room_id=r.id and m.sender_id<>viewer and m.seq>self.last_read_seq)
  ) order by (msg.seq is not null) desc, msg.seq desc nulls last,r.created_at desc,r.id), '[]'::jsonb) into result
  from public.mimo_chat_rooms r
  join public.mimo_chat_members self on self.room_id=r.id and self.user_id=viewer
  join public.mimo_chat_members peer on peer.room_id=r.id and peer.user_id<>viewer
  left join lateral (select m.* from public.mimo_chat_messages m where m.room_id=r.id order by m.seq desc limit 1) msg on true
  where viewer in (r.user_low,r.user_high);
  return result;
end; $$;

-- Monotonic cursor avoids timestamps colliding and losing messages at page edges.
create or replace function public.get_mimo_messages(chat_id uuid, before_seq bigint default null, after_seq bigint default null)
returns setof public.mimo_chat_messages language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.mimo_is_chat_member(chat_id) then raise exception 'Not a participant' using errcode='42501'; end if;
  if before_seq is not null and after_seq is not null then raise exception 'Invalid cursor'; end if;
  if after_seq is not null then
    return query select m.* from public.mimo_chat_messages m where m.room_id=chat_id and m.seq>after_seq order by m.seq limit 50;
  else
    return query select m.* from public.mimo_chat_messages m where m.room_id=chat_id and (before_seq is null or m.seq<before_seq) order by m.seq desc limit 50;
  end if;
end; $$;

create or replace function public.send_mimo_message(chat_id uuid, message_body text, dedupe_id text)
returns public.mimo_chat_messages language plpgsql security definer set search_path = '' as $$
declare viewer uuid := auth.uid(); result public.mimo_chat_messages;
begin
  if not public.mimo_is_chat_member(chat_id) then raise exception 'Not a participant' using errcode='42501'; end if;
  -- Assign sequence numbers while holding the room lock until commit. A cursor
  -- can never jump over a lower sequence that has not committed yet.
  perform 1 from public.mimo_chat_rooms where id=chat_id for update;
  select * into result from public.mimo_chat_messages where sender_id=viewer and client_id=dedupe_id;
  if found then
    if result.room_id<>chat_id or result.body<>btrim(message_body) then raise exception 'Idempotency key reused'; end if;
    return result;
  end if;
  insert into public.mimo_chat_messages(room_id,sender_id,client_id,body)
    values(chat_id,viewer,dedupe_id,btrim(message_body)) returning * into result;
  return result;
end; $$;

create or replace function public.read_mimo_chat(chat_id uuid, through_seq bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.mimo_is_chat_member(chat_id) then raise exception 'Not a participant' using errcode='42501'; end if;
  if not exists(select 1 from public.mimo_chat_messages where room_id=chat_id and seq=through_seq) then raise exception 'Invalid read cursor'; end if;
  update public.mimo_chat_members set last_read_seq=greatest(last_read_seq,through_seq)
    where room_id=chat_id and user_id=auth.uid() and last_read_seq<through_seq;
end; $$;

revoke all on function public.get_mimo_chats(),public.get_mimo_messages(uuid,bigint,bigint),
  public.send_mimo_message(uuid,text,text),public.read_mimo_chat(uuid,bigint) from public,anon;
grant execute on function public.get_mimo_chats(),public.get_mimo_messages(uuid,bigint,bigint),
  public.send_mimo_message(uuid,text,text),public.read_mimo_chat(uuid,bigint) to authenticated;
do $$ declare table_name text;
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    foreach table_name in array array['mimo_chat_rooms','mimo_chat_members','mimo_chat_messages'] loop
      if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=table_name) then
        execute format('alter publication supabase_realtime add table public.%I',table_name);
      end if;
    end loop;
  end if;
end; $$;
notify pgrst,'reload schema';
commit;
