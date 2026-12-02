-- Run on a disposable cluster after chat_flow.sql.
select set_config('test.group_room', '10000000-0000-0000-0000-000000000001', false);
select public.chat_assert(not has_function_privilege('anon', 'public.start_mimo_chat(uuid[], uuid)', 'execute'),
  'anonymous room creation denied');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';

select public.chat_assert(public.start_mimo_chat(
  array['00000000-0000-0000-0000-000000000002']::uuid[],
  '10000000-0000-0000-0000-000000000010'
)::text = current_setting('test.chat_id'), 'direct creation reuses the existing canonical room');

do $$ begin
  perform public.start_mimo_chat(array[
    '00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000005'
  ]::uuid[], current_setting('test.group_room')::uuid);
  raise exception 'FAIL: non-friend invited';
exception when insufficient_privilege then null; end; $$;
reset role;
select public.chat_assert(not exists(select 1 from public.mimo_chat_rooms
  where id::text = current_setting('test.group_room')), 'invalid invite leaves no partial room');

set role authenticated;
select public.start_mimo_chat(array[
  '00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003'
]::uuid[], current_setting('test.group_room')::uuid);
select public.start_mimo_chat(array[
  '00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000002',
  '00000000-0000-0000-0000-000000000002'
]::uuid[], current_setting('test.group_room')::uuid);
select public.chat_assert((select count(*) = 3 from public.mimo_chat_members
  where room_id::text = current_setting('test.group_room')), 'idempotent creation with three participants');
select public.send_mimo_message(current_setting('test.group_room')::uuid, 'Hello group', 'group-message-001');
select public.chat_assert(not exists(select 1 from jsonb_array_elements(public.get_mimo_chats()) c
  where c->>'id' = current_setting('test.group_room')), 'legacy direct-only RPC preserves its contract');

set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select public.chat_assert((select count(*) = 1 from jsonb_array_elements(public.get_mimo_chat_list()) as c
  where c->>'id' = current_setting('test.group_room') and c->>'kind' = 'group'
    and jsonb_array_length(c->'participants') = 2 and c->>'lastSenderName' = 'A'
    and c->>'lastMessage' = 'Hello group' and (c->>'unreadCount')::int = 1), 'invitee sees group, sender, preview and unread count');
select public.read_mimo_chat(current_setting('test.group_room')::uuid,
  (select seq from public.get_mimo_messages(current_setting('test.group_room')::uuid)));
select public.send_mimo_message(current_setting('test.group_room')::uuid, 'Reply from B', 'group-message-002');

set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
select public.chat_assert((select count(*) = 2 from public.get_mimo_messages(current_setting('test.group_room')::uuid)),
  'second invitee can read both participants messages');
select public.chat_assert((select count(*) = 1 from jsonb_array_elements(public.get_mimo_chat_list()) as c
  where c->>'id' = current_setting('test.group_room') and (c->>'unreadCount')::int = 2), 'member unread cursors are independent');
select public.send_mimo_link(current_setting('test.group_room')::uuid, 'https://example.com/group', 'group-link-001',
  '{"url":"https://example.com/group","title":"Group link","note":"","tags":["가고 싶어"]}');
insert into storage.objects(bucket_id, name)
  values ('mimo-chat-photos', '00000000-0000-0000-0000-000000000003/group-photo-001');
select public.send_mimo_photo(current_setting('test.group_room')::uuid, 'group-photo-001',
  '{"path":"00000000-0000-0000-0000-000000000003/group-photo-001","title":"Group photo","note":"","tags":["가고 싶어"]}');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select public.chat_assert((select count(*) = 2 from public.get_mimo_messages(current_setting('test.group_room')::uuid)
  where link_share->>'title' = 'Group link' or photo_share->>'title' = 'Group photo'), 'member receives group link and photo');
select public.chat_assert(public.mimo_can_read_chat_photo('00000000-0000-0000-0000-000000000003/group-photo-001'),
  'group member can access uploaded photo');

set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
select public.leave_mimo_group_chat(current_setting('test.group_room')::uuid);
select public.chat_assert(not public.mimo_is_chat_member(current_setting('test.group_room')::uuid), 'leaving revokes membership');
select public.chat_assert(not exists(select 1 from jsonb_array_elements(public.get_mimo_chat_list()) as c
  where c->>'id' = current_setting('test.group_room')), 'room disappears from the departing member list');

set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000005';
select public.chat_assert(jsonb_array_length(public.get_mimo_chat_list()) = 0, 'outsider cannot list group');
select public.chat_assert(not public.mimo_can_read_chat_photo('00000000-0000-0000-0000-000000000003/group-photo-001'),
  'outsider cannot access group photo');
do $$ begin
  perform public.get_mimo_messages(current_setting('test.group_room')::uuid);
  raise exception 'FAIL: outsider loaded group messages';
exception when insufficient_privilege then null; end; $$;
do $$ begin
  perform public.send_mimo_message(current_setting('test.group_room')::uuid, 'Denied', 'group-outsider-001');
  raise exception 'FAIL: outsider sent a group message';
exception when insufficient_privilege then null; end; $$;
do $$ begin
  if current_setting('mimo.offline_test', true) = 'on' then return; end if;
  perform public.chat_assert(not exists(select 1 from public.mimo_chat_rooms where id::text = current_setting('test.group_room')),
    'RLS blocks direct group room reads by an outsider');
  perform public.chat_assert(not exists(select 1 from public.mimo_chat_members where room_id::text = current_setting('test.group_room')),
    'RLS blocks direct group membership reads by an outsider');
  perform public.chat_assert(not exists(select 1 from public.mimo_chat_messages where room_id::text = current_setting('test.group_room')),
    'RLS blocks direct group message reads by an outsider');
end; $$;
reset role;
