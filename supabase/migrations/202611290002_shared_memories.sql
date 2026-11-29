begin;

create table if not exists public.mimo_shared_memories (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.mimo_chat_rooms(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  first_message_seq bigint not null unique,
  url_key bytea not null,
  link_data jsonb not null,
  created_at timestamptz not null,
  unique (room_id, sender_id, url_key)
);

alter table public.mimo_chat_messages
  add column if not exists shared_memory_id uuid references public.mimo_shared_memories(id);

alter table public.mimo_shared_memories enable row level security;
revoke all on public.mimo_shared_memories from public, anon, authenticated;

-- One memory per sender, room and URL. Index the digest so long URLs fit.
-- The first confirmed share supplies the stable detail and its original memo.
insert into public.mimo_shared_memories (room_id, sender_id, first_message_seq, url_key, link_data, created_at)
  select distinct on (room_id, sender_id, link_share->>'url') room_id, sender_id, seq,
    sha256(convert_to(link_share->>'url', 'UTF8')), link_share, created_at
  from public.mimo_chat_messages
  where link_share is not null and schedule_id is null
  order by room_id, sender_id, link_share->>'url', seq
  on conflict (room_id, sender_id, url_key) do nothing;

update public.mimo_chat_messages m set shared_memory_id = s.id
  from public.mimo_shared_memories s
  where m.shared_memory_id is null and m.schedule_id is null and m.link_share is not null
    and m.room_id = s.room_id and m.sender_id = s.sender_id
    and sha256(convert_to(m.link_share->>'url', 'UTF8')) = s.url_key
    and m.link_share->>'url' = s.link_data->>'url';

create or replace function public.mimo_register_shared_memory()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  address text := new.link_share->>'url';
  address_key bytea := sha256(convert_to(address, 'UTF8'));
begin
  if new.schedule_id is not null then
    raise exception 'A schedule cannot carry a shared memory';
  end if;

  -- send_mimo_link already holds the room lock. The registry and the message
  -- become visible together, including shares from the Android overlay.
  insert into public.mimo_shared_memories (room_id, sender_id, first_message_seq, url_key, link_data, created_at)
    values (new.room_id, new.sender_id, new.seq, address_key, new.link_share, new.created_at)
    on conflict (room_id, sender_id, url_key) do nothing;
  select id into strict new.shared_memory_id from public.mimo_shared_memories
    where room_id = new.room_id and sender_id = new.sender_id and url_key = address_key
      and link_data->>'url' = address;
  return new;
end; $$;

revoke all on function public.mimo_register_shared_memory() from public, anon, authenticated;
drop trigger if exists mimo_register_shared_memory on public.mimo_chat_messages;
create trigger mimo_register_shared_memory before insert or update of link_share on public.mimo_chat_messages
  for each row when (new.link_share is not null) execute function public.mimo_register_shared_memory();

create or replace function public.get_mimo_received_memories(after_seq bigint default 0)
returns setof public.mimo_shared_memories language sql stable security definer set search_path = '' as $$
  select s.*
  from public.mimo_chat_rooms r join public.mimo_shared_memories s on s.room_id = r.id
  where (select auth.uid()) in (r.user_low, r.user_high)
    and s.sender_id <> (select auth.uid()) and s.first_message_seq > after_seq
  order by s.first_message_seq
  limit 200;
$$;

create or replace function public.get_mimo_shared_memory(memory_id uuid)
returns setof public.mimo_shared_memories language sql stable security definer set search_path = '' as $$
  select s.* from public.mimo_shared_memories s
  where s.id = memory_id and public.mimo_is_chat_member(s.room_id);
$$;

revoke all on function public.get_mimo_received_memories(bigint), public.get_mimo_shared_memory(uuid) from public, anon;
grant execute on function public.get_mimo_received_memories(bigint), public.get_mimo_shared_memory(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
