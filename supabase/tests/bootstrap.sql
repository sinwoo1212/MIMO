-- Test fixture for an EMPTY disposable PostgreSQL database, never Supabase/live.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create schema auth;
create table auth.users (id uuid primary key, email text unique, raw_user_meta_data jsonb not null default '{}');
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
insert into auth.users(id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-000000000001', 'a@login.mimo.invalid', '{"nickname":"A","avatar_url":"https://example.com/a.jpg"}'),
 ('00000000-0000-0000-0000-000000000002', 'b@login.mimo.invalid', '{"nickname":"B"}'),
 ('00000000-0000-0000-0000-000000000003', 'c@login.mimo.invalid', '{"nickname":"C"}'),
 ('00000000-0000-0000-0000-000000000004', 'mimo_day@login.mimo.invalid', '{}'),
 ('00000000-0000-0000-0000-000000000005', 'mimoxday@login.mimo.invalid', '{}');
create publication supabase_realtime;
