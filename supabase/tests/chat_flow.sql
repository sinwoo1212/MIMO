-- Run only on the disposable database created by run-chat-postgres.mjs.
create function public.chat_assert(ok boolean, message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %', message; end if; end; $$;
select public.chat_assert((select count(*)=1 from public.mimo_chat_rooms), 'existing friendship backfilled once');
select public.chat_assert((select count(*)=2 from public.mimo_chat_members), 'exactly two participants');
select public.chat_assert((select count(*)=5 from pg_publication_tables where pubname='supabase_realtime'), 'Realtime publication');
select public.chat_assert(not has_table_privilege('authenticated','public.mimo_chat_messages','INSERT,UPDATE,DELETE'), 'no direct message mutation');
select public.chat_assert(not has_table_privilege('authenticated','public.mimo_chat_members','INSERT,UPDATE,DELETE'), 'no direct participant mutation');
select public.chat_assert((select bool_and(relrowsecurity) from pg_class where oid in ('public.mimo_chat_rooms'::regclass,'public.mimo_chat_members'::regclass,'public.mimo_chat_messages'::regclass)), 'RLS enabled on all chat tables');
select public.chat_assert(not has_function_privilege('anon','public.get_mimo_chats()','execute'), 'anonymous RPC denied');
select set_config('test.chat_id',(select id::text from public.mimo_chat_rooms),false);

set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
select public.chat_assert(jsonb_array_length(public.get_mimo_chats())=1, 'A sees empty default room');
select public.chat_assert(public.get_mimo_chats()->0->>'lastMessage' is null, 'empty room has no fake message');
select public.chat_assert(public.get_mimo_chats()->0->'peer'->>'name'='B', 'profile projection');
select public.send_mimo_friend_request('00000000-0000-0000-0000-000000000003');
select public.chat_assert(jsonb_array_length(public.get_mimo_chats())=1, 'pending request creates no room');

set request.jwt.claim.sub='00000000-0000-0000-0000-000000000003';
select public.accept_mimo_friend_request((select id from public.mimo_friend_requests where sender_id='00000000-0000-0000-0000-000000000001' and recipient_id=auth.uid()));
select public.accept_mimo_friend_request((select id from public.mimo_friend_requests where sender_id='00000000-0000-0000-0000-000000000001' and recipient_id=auth.uid()));
select public.chat_assert(jsonb_array_length(public.get_mimo_chats())=1, 'newly accepted friend sees room');
reset role;
select public.chat_assert((select count(*)=2 from public.mimo_chat_rooms), 'repeated acceptance creates exactly one additional room');
select public.chat_assert((select count(*)=4 from public.mimo_chat_members), 'new room has two participants');

-- A later failure in acceptance must also roll back the room and participants.
set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
select public.send_mimo_friend_request('00000000-0000-0000-0000-000000000004');
reset role;
create function public.chat_fail_acceptance() returns trigger language plpgsql as $$ begin raise exception 'injected failure'; end; $$;
create trigger chat_fail_acceptance before update on public.mimo_friend_requests for each row execute function public.chat_fail_acceptance();
set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000004';
do $$ begin
  perform public.accept_mimo_friend_request((select id from public.mimo_friend_requests where recipient_id=auth.uid()));
  raise exception 'FAIL: acceptance failure ignored';
exception when raise_exception then if sqlerrm<>'injected failure' then raise; end if; end; $$;
select public.chat_assert(jsonb_array_length(public.get_mimo_chats())=0, 'failed acceptance has no partial room');
reset role;
drop trigger chat_fail_acceptance on public.mimo_friend_requests;
drop function public.chat_fail_acceptance();

set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
select public.chat_assert(public.get_mimo_chats()->0->>'id'=current_setting('test.chat_id'), 'B sees the same empty room');
select public.send_mimo_message(current_setting('test.chat_id')::uuid,'hello','stable-key-0001');
select public.send_mimo_message(current_setting('test.chat_id')::uuid,'hello','stable-key-0001');
select public.chat_assert((select count(*)=1 from public.mimo_chat_messages), 'retry stores one message');
do $$ begin
  perform public.send_mimo_message(current_setting('test.chat_id')::uuid,'changed','stable-key-0001');
  raise exception 'FAIL: idempotency key changed content';
exception when raise_exception then if sqlerrm<>'Idempotency key reused' then raise; end if; end; $$;
do $$ begin
  perform public.send_mimo_message(current_setting('test.chat_id')::uuid,'   ','blank-key-00001');
  raise exception 'FAIL: empty message accepted';
exception when check_violation then null; end; $$;

set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
select public.chat_assert((public.get_mimo_chats()->0->>'unreadCount')::int=1, 'incoming increments unread count and sorts room first');
select public.chat_assert(public.get_mimo_chats()->0->>'lastMessage'='hello','list shows latest body');
select public.read_mimo_chat(current_setting('test.chat_id')::uuid,(select max(seq) from public.mimo_chat_messages));
select public.chat_assert((public.get_mimo_chats()->0->>'unreadCount')::int=0, 'read clears unread count');
select public.chat_assert((select last_read_seq=0 from public.mimo_chat_members where room_id=current_setting('test.chat_id')::uuid and user_id='00000000-0000-0000-0000-000000000002'), 'read does not alter peer cursor');

-- Real server sessions exercise RLS, not standalone mode (which bypasses it).
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000005';
do $$ begin
  if current_setting('mimo.offline_test',true) is distinct from 'on' then
    perform public.chat_assert((select count(*)=0 from public.mimo_chat_rooms), 'outsider cannot select rooms');
    perform public.chat_assert((select count(*)=0 from public.mimo_chat_members), 'outsider cannot select participants');
    perform public.chat_assert((select count(*)=0 from public.mimo_chat_messages), 'outsider cannot select messages');
  end if;
end; $$;
do $$ begin
  perform public.get_mimo_messages(current_setting('test.chat_id')::uuid);
  raise exception 'FAIL: outsider loaded messages';
exception when insufficient_privilege then null; end; $$;
do $$ begin
  perform public.send_mimo_message(current_setting('test.chat_id')::uuid,'forged','forged-key-0001');
  raise exception 'FAIL: outsider sent message';
exception when insufficient_privilege then null; end; $$;
do $$ begin
  perform public.read_mimo_chat(current_setting('test.chat_id')::uuid,1);
  raise exception 'FAIL: outsider changed read cursor';
exception when insufficient_privilege then null; end; $$;
do $$ begin
  if current_setting('mimo.offline_test',true)='on' then return; end if;
  insert into public.mimo_chat_messages(room_id,sender_id,client_id,body)
    values(current_setting('test.chat_id')::uuid,'00000000-0000-0000-0000-000000000001','spoofed-key-0001','forged');
  raise exception 'FAIL: spoofed sender';
exception when insufficient_privilege then null; end; $$;
do $$ begin
  if current_setting('mimo.offline_test',true)='on' then return; end if;
  update public.mimo_chat_members set last_read_seq=999;
  raise exception 'FAIL: direct read modification';
exception when insufficient_privilege then null; end; $$;
set request.jwt.claim.sub='';
do $$ begin
  perform public.get_mimo_chats(); raise exception 'FAIL: missing JWT';
exception when insufficient_privilege then null; end; $$;

set request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
select public.send_mimo_message(current_setting('test.chat_id')::uuid,'page '||i,'page-key-'||i) from generate_series(1,120) i;
select public.chat_assert((select count(*)=50 from public.get_mimo_messages(current_setting('test.chat_id')::uuid)), 'latest page limited');
select public.chat_assert((select count(*)=50 from public.get_mimo_messages(current_setting('test.chat_id')::uuid,(select min(seq) from public.get_mimo_messages(current_setting('test.chat_id')::uuid)))), 'older cursor page');
select public.chat_assert((select count(*)=50 from public.get_mimo_messages(current_setting('test.chat_id')::uuid,null,0)), 'reconnect cursor page');
select public.chat_assert((select min(seq)=1 from public.get_mimo_messages(current_setting('test.chat_id')::uuid,null,0)), 'reconnect returns earliest missed first');
select public.read_mimo_chat(current_setting('test.chat_id')::uuid,(select max(seq) from public.mimo_chat_messages));
select public.read_mimo_chat(current_setting('test.chat_id')::uuid,(select min(seq) from public.mimo_chat_messages));
select public.chat_assert((select last_read_seq=(select max(seq) from public.mimo_chat_messages) from public.mimo_chat_members where room_id=current_setting('test.chat_id')::uuid and user_id=auth.uid()), 'read cursor never regresses');
reset role;
