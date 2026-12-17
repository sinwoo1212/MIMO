begin;
do $$ begin
  assert not has_function_privilege('anon','public.claim_mimo_taste_request()','EXECUTE');
  assert not has_table_privilege('authenticated','public.mimo_taste_request_budget','SELECT');
end; $$;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
do $$ begin
  for i in 1..12 loop assert public.claim_mimo_taste_request(); end loop;
  assert not public.claim_mimo_taste_request();
end; $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
do $$ begin
  assert public.claim_mimo_taste_request();
end; $$;
reset role;
update public.mimo_taste_request_budget set window_start = window_start - interval '1 hour' where user_id = '00000000-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
do $$ begin
  assert public.claim_mimo_taste_request();
end; $$;
rollback;
