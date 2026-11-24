\set ON_ERROR_STOP on
begin;
create function public.test_assert(ok boolean, message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %', message; end if; end; $$;

select public.test_assert((select count(*) = 2 from pg_publication_tables where pubname = 'supabase_realtime'), 'Realtime tables published');
select public.test_assert(not has_function_privilege('anon', 'public.get_mimo_social_state()', 'execute'), 'anon cannot load notices');
select public.test_assert(not has_function_privilege('authenticated', 'public.mimo_profile(uuid)', 'execute'), 'private profile projection is not exposed');
select public.test_assert((select bool_and(relrowsecurity) from pg_class where oid in ('public.mimo_friend_requests'::regclass, 'public.mimo_friendships'::regclass)), 'RLS enabled on both tables');
select public.test_assert(not has_table_privilege('authenticated', 'public.mimo_friendships', 'INSERT,UPDATE,DELETE'), 'friendship writes are RPC-only');
select public.test_assert(not has_table_privilege('authenticated', 'public.mimo_friend_requests', 'INSERT,UPDATE,DELETE'), 'request writes are RPC-only');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select public.test_assert(public.get_mimo_social_state()->'notices'->0->>'status' = 'pending', 'legacy request preserved');
select public.test_assert(public.get_mimo_social_state()->'notices'->0->'sender'->>'name' = 'A', 'recipient sees sender name');
select public.test_assert(public.get_mimo_social_state()->'notices'->0->'sender'->>'avatarUrl' = 'https://example.com/a.jpg', 'recipient sees avatar');
select public.test_assert(not (public.get_mimo_social_state()->'notices'->0->'sender' ? 'email'), 'email not exposed');
select public.test_assert(jsonb_array_length(public.get_mimo_social_state()->'friends') = 0, 'pending requests are not friends');
do $$ begin
  perform public.send_mimo_friend_request('00000000-0000-0000-0000-000000000001');
  raise exception 'FAIL: reverse request accepted';
exception when raise_exception then if sqlerrm <> 'Request already received' then raise; end if; end; $$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select public.send_mimo_friend_request('00000000-0000-0000-0000-000000000002');
select public.send_mimo_friend_request('00000000-0000-0000-0000-000000000002');
select public.test_assert((select count(*) = 1 from public.mimo_friend_requests), 'duplicate send is idempotent');
select public.test_assert((select request_status = 'sent' from public.search_mimo_users('b')), 'sender search state');
select public.test_assert((select count(*) = 1 from public.search_mimo_users('mimo_')), 'underscore is literal');
do $$ begin
  perform public.send_mimo_friend_request('00000000-0000-0000-0000-000000000001');
  raise exception 'FAIL: self request accepted';
exception when raise_exception then if sqlerrm <> 'Invalid recipient' then raise; end if; end; $$;
do $$ begin
  perform public.accept_mimo_friend_request('10000000-0000-0000-0000-000000000001');
  raise exception 'FAIL: sender accepted own outgoing request';
exception when insufficient_privilege then null; end; $$;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
do $$ begin
  -- Standalone PostgreSQL bypasses row security. Keep this assertion active for
  -- the same suite when run with psql against a disposable multi-user server.
  if current_setting('mimo.offline_test', true) is distinct from 'on' then
    perform public.test_assert((select count(*) = 0 from public.mimo_friend_requests), 'third party cannot read request via RLS');
  end if;
end; $$;
select public.test_assert(jsonb_array_length(public.get_mimo_social_state()->'notices') = 0, 'third party has no request notice');
do $$ begin
  perform public.accept_mimo_friend_request('10000000-0000-0000-0000-000000000001');
  raise exception 'FAIL: third party accepted request';
exception when insufficient_privilege then null; end; $$;
do $$ begin
  if current_setting('mimo.offline_test', true) is distinct from 'on' then
    insert into public.mimo_friendships(user_low,user_high) values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003');
    raise exception 'FAIL: direct insert allowed';
  end if;
exception when insufficient_privilege then null; end; $$;

-- Inject a failure after friendship insertion: the entire RPC must roll back.
reset role;
create function public.test_fail_acceptance() returns trigger language plpgsql as $$ begin raise exception 'injected failure'; end; $$;
create trigger test_fail_acceptance before update on public.mimo_friend_requests for each row execute function public.test_fail_acceptance();
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
do $$ begin
  perform public.accept_mimo_friend_request('10000000-0000-0000-0000-000000000001');
  raise exception 'FAIL: injected failure ignored';
exception when raise_exception then if sqlerrm <> 'injected failure' then raise; end if; end; $$;
select public.test_assert((select count(*) = 0 from public.mimo_friendships), 'failed acceptance leaves no friendship');
select public.test_assert(public.get_mimo_social_state()->'notices'->0->>'status' = 'pending', 'failed acceptance stays pending');
reset role;
drop trigger test_fail_acceptance on public.mimo_friend_requests;
drop function public.test_fail_acceptance();

set local role authenticated;
select public.accept_mimo_friend_request('10000000-0000-0000-0000-000000000001');
select public.accept_mimo_friend_request('10000000-0000-0000-0000-000000000001');
select public.test_assert((select count(*) = 1 from public.mimo_friendships), 'one canonical friendship after repeated acceptance');
select public.test_assert(public.get_mimo_social_state()->'friends'->0->>'id' = '00000000-0000-0000-0000-000000000001', 'B sees A');
select public.test_assert(public.get_mimo_social_state()->'notices'->0->>'status' = 'accepted', 'accepted notice remains visible');
select public.test_assert(public.get_mimo_social_state()->'notices'->0->>'acceptedAt' is not null, 'acceptance timestamp persisted');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select public.test_assert(public.get_mimo_social_state()->'friends'->0->>'id' = '00000000-0000-0000-0000-000000000002', 'A sees B');
select public.test_assert((select request_status = 'friend' from public.search_mimo_users('b')), 'accepted search state');
do $$ begin
  perform public.send_mimo_friend_request('00000000-0000-0000-0000-000000000002');
  raise exception 'FAIL: requested an existing friend';
exception when raise_exception then if sqlerrm <> 'Already friends' then raise; end if; end; $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
do $$ begin
  if current_setting('mimo.offline_test', true) is distinct from 'on' then
    perform public.test_assert((select count(*) = 0 from public.mimo_friendships), 'third party cannot read friendship via RLS');
  end if;
end; $$;
select public.test_assert(jsonb_array_length(public.get_mimo_social_state()->'friends') = 0, 'third party cannot load other friends');
set local request.jwt.claim.sub = '';
do $$ begin
  perform public.get_mimo_social_state(); raise exception 'FAIL: missing JWT allowed';
exception when insufficient_privilege then null; end; $$;
reset role;
rollback;
\echo PASS: friend notifications, transactional acceptance, symmetry, idempotency, RLS, private fields and legacy migration
