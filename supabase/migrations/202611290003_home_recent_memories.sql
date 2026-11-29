begin;

create index if not exists mimo_chat_messages_room_shared_memory
  on public.mimo_chat_messages (room_id, shared_memory_id, created_at desc, seq desc)
  where shared_memory_id is not null and link_share is not null and schedule_id is null;

create or replace function public.get_mimo_recent_shared_memories()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  result jsonb;
begin
  if viewer is null then raise exception 'Authentication required' using errcode = '42501'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', latest.shared_memory_id, 'room_id', latest.room_id, 'sender_id', latest.sender_id,
    'created_at', latest.created_at, 'link_data', latest.link_share,
    'peer_name', public.mimo_profile(latest.peer_id)->>'name'
  ) order by latest.created_at desc, latest.seq desc), '[]'::jsonb) into result
  from (
    select unique_shares.*
    from (
      select distinct on (message.shared_memory_id) message.shared_memory_id, message.room_id,
        message.sender_id, message.created_at, message.seq, message.link_share,
        case when room.user_low = viewer then room.user_high else room.user_low end as peer_id
      from public.mimo_chat_members member
      join public.mimo_chat_rooms room on room.id = member.room_id
      join public.mimo_chat_messages message on message.room_id = room.id
      where member.user_id = viewer and viewer in (room.user_low, room.user_high)
        and message.shared_memory_id is not null and message.link_share is not null and message.schedule_id is null
      order by message.shared_memory_id, message.created_at desc, message.seq desc
    ) unique_shares
    order by unique_shares.created_at desc, unique_shares.seq desc
    limit 5
  ) latest;
  return result;
end; $$;

revoke all on function public.get_mimo_recent_shared_memories() from public, anon;
grant execute on function public.get_mimo_recent_shared_memories() to authenticated;
notify pgrst, 'reload schema';
commit;
