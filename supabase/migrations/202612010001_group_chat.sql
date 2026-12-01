begin;

-- A direct room retains its canonical pair and unique constraint. Group rooms
-- use only the membership table, so account deletion cannot delete the group.
alter table public.mimo_chat_rooms
  alter column user_low drop not null,
  alter column user_high drop not null,
  add constraint mimo_chat_room_complete_pair check ((user_low is null) = (user_high is null));

create or replace function public.mimo_is_chat_member(chat_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.mimo_chat_members member
    where member.room_id = chat_id and member.user_id = (select auth.uid())
  );
$$;

drop policy mimo_chat_rooms_read on public.mimo_chat_rooms;
create policy mimo_chat_rooms_read on public.mimo_chat_rooms for select to authenticated
  using (public.mimo_is_chat_member(id));

create function public.start_mimo_chat(friend_ids uuid[], request_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  friends uuid[];
  chat uuid;
begin
  if viewer is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select array_agg(distinct friend order by friend) into friends from unnest(friend_ids) friend;
  if request_id is null or friends is null or array_position(friends, null) is not null or viewer = any(friends) then
    raise exception 'Invalid chat participants' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(friends) friend
    where not exists (select 1 from public.mimo_friendships f
      where f.user_low = least(viewer, friend) and f.user_high = greatest(viewer, friend))
  ) then raise exception 'All invitees must be friends' using errcode = '42501'; end if;

  if cardinality(friends) = 1 then
    insert into public.mimo_chat_rooms(user_low, user_high)
      values (least(viewer, friends[1]), greatest(viewer, friends[1]))
      on conflict (user_low, user_high) do update set user_low = excluded.user_low
      returning id into chat;
    insert into public.mimo_chat_members(room_id, user_id) values (chat, viewer), (chat, friends[1])
      on conflict do nothing;
    return chat;
  end if;

  insert into public.mimo_chat_rooms(id) values (request_id)
    on conflict (id) do nothing returning id into chat;
  if chat is not null then
    insert into public.mimo_chat_members(room_id, user_id)
      select chat, member from unnest(array_append(friends, viewer)) member;
  elsif not exists (
    select 1 from public.mimo_chat_rooms r where r.id = request_id and r.user_low is null
      and (select array_agg(m.user_id order by m.user_id) from public.mimo_chat_members m where m.room_id = r.id)
        = array(select member from unnest(array_append(friends, viewer)) member order by member)
  ) then raise exception 'Chat request is no longer valid' using errcode = '42501';
  end if;
  return request_id;
end;
$$;

-- Older app builds and Android's friend-share overlay continue to call the
-- direct-only get_mimo_chats RPC, which returns a peer for every room.
create function public.get_mimo_chat_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare viewer uuid := auth.uid(); result jsonb;
begin
  if viewer is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'kind', 'group',
    'createdAt', r.created_at, 'lastMessage', msg.body, 'lastMessageAt', msg.created_at,
    'peerReadSeq', coalesce(others.read_seq, 0),
    'unreadCount', (select count(*) from public.mimo_chat_messages m
      where m.room_id = r.id and m.sender_id <> viewer and m.seq > self.last_read_seq),
    'participants', coalesce(others.profiles, '[]'::jsonb),
    'lastSenderName', case when msg.sender_id <> viewer then public.mimo_profile(msg.sender_id)->>'name' end
  )
  order by msg.seq desc nulls last, r.created_at desc, r.id), '[]'::jsonb) into result
  from public.mimo_chat_members self
  join public.mimo_chat_rooms r on r.id = self.room_id
  left join lateral (
    select min(m.last_read_seq) as read_seq,
      jsonb_agg(public.mimo_profile(m.user_id) order by m.user_id) as profiles
    from public.mimo_chat_members m where m.room_id = r.id and m.user_id <> viewer
  ) others on true
  left join lateral (select m.seq, m.body, m.created_at, m.sender_id
    from public.mimo_chat_messages m where m.room_id = r.id order by m.seq desc limit 1) msg on true
  where self.user_id = viewer and r.user_low is null;
  return public.get_mimo_chats() || result;
end;
$$;

create or replace function public.get_mimo_received_memories(after_seq bigint default 0)
returns setof public.mimo_shared_memories language sql stable security definer set search_path = '' as $$
  select s.* from public.mimo_chat_members m
  join public.mimo_shared_memories s on s.room_id = m.room_id
  where m.user_id = (select auth.uid()) and s.sender_id <> m.user_id and s.first_message_seq > after_seq
  order by s.first_message_seq
  limit 200;
$$;

create function public.leave_mimo_group_chat(chat_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.mimo_chat_rooms r where r.id = chat_id and r.user_low is null
    and public.mimo_is_chat_member(r.id) for update;
  if not found then raise exception 'Not a group participant' using errcode = '42501'; end if;
  delete from public.mimo_chat_members where room_id = chat_id and user_id = auth.uid();
  return true;
end;
$$;

-- A send may pass the RPC membership check just before a concurrent leave.
-- The room lock serializes the final membership check with that leave.
create function public.mimo_check_group_sender()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform 1 from public.mimo_chat_rooms r where r.id = new.room_id and r.user_low is null for update;
  if found and not exists (
    select 1 from public.mimo_chat_members m where m.room_id = new.room_id and m.user_id = new.sender_id
  ) then raise exception 'Not a group participant' using errcode = '42501'; end if;
  return new;
end;
$$;
create trigger mimo_check_group_sender before insert on public.mimo_chat_messages
  for each row execute function public.mimo_check_group_sender();
revoke all on function public.mimo_check_group_sender() from public, anon, authenticated;

-- The existing schedule has one organizer and one guest.
create function public.mimo_require_direct_schedule_room()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.mimo_chat_rooms r where r.id = new.room_id and r.user_low is null) then
    raise exception 'Schedules require a direct chat' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger mimo_schedule_direct_room before insert or update of room_id on public.mimo_schedules
  for each row execute function public.mimo_require_direct_schedule_room();
revoke all on function public.mimo_require_direct_schedule_room() from public, anon, authenticated;

revoke all on function public.start_mimo_chat(uuid[], uuid), public.get_mimo_chat_list() from public, anon;
grant execute on function public.start_mimo_chat(uuid[], uuid), public.get_mimo_chat_list() to authenticated;
revoke all on function public.leave_mimo_group_chat(uuid) from public, anon;
grant execute on function public.leave_mimo_group_chat(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
