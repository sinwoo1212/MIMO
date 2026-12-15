-- Apply manually after the existing chat/shared-memory migrations.
begin;
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('mimo-screenshots', 'mimo-screenshots', false, 10485760, array['image/png','image/jpeg','image/webp'])
on conflict (id) do nothing;

-- No new memory table: own memories use the existing local repository;
-- shared metadata remains in mimo_shared_memories.link_data.
create or replace function public.mimo_can_read_screenshot(object_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and (
    split_part(object_path, '/', 1) = (select auth.uid())::text
    or exists (select 1 from public.mimo_shared_memories m
      where m.link_data->'screenshot'->>'path' = object_path and public.mimo_is_chat_member(m.room_id))
  );
$$;
revoke all on function public.mimo_can_read_screenshot(text) from public, anon;
grant execute on function public.mimo_can_read_screenshot(text) to authenticated;

drop policy if exists mimo_screenshot_insert on storage.objects;
create policy mimo_screenshot_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'mimo-screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$'
);
drop policy if exists mimo_screenshot_read on storage.objects;
create policy mimo_screenshot_read on storage.objects for select to authenticated using (
  bucket_id = 'mimo-screenshots' and public.mimo_can_read_screenshot(name)
);
-- Immutable uploads: no client update/delete policy, so shared originals survive retries.

create or replace function public.mimo_validate_screenshot_share()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s jsonb := new.link_share->'screenshot'; p text := s->>'path';
begin
  if s is null then return new; end if;
  if jsonb_typeof(s) is distinct from 'object'
    or jsonb_typeof(s->'path') is distinct from 'string'
    or p !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$'
    or new.link_share->>'url' is distinct from 'https://mimo.internal/screenshots/' || p
    or jsonb_typeof(s->'title') is distinct from 'string' or length(btrim(s->>'title')) not between 1 and 120
    or s->>'title' is distinct from new.link_share->>'title'
    or jsonb_typeof(s->'description') is distinct from 'string' or length(s->>'description') > 1000
    or jsonb_typeof(s->'text') is distinct from 'string' or length(s->>'text') > 12000
    or jsonb_typeof(s->'keywords') is distinct from 'array'
  then raise exception 'Invalid screenshot'; end if;
  if jsonb_array_length(s->'keywords') > 30 or exists (
    select 1 from jsonb_array_elements(s->'keywords') k where jsonb_typeof(k) <> 'string' or length(k #>> '{}') not between 1 and 80
  ) then raise exception 'Invalid screenshot keywords'; end if;
  if not public.mimo_can_read_screenshot(p) or not exists (
    select 1 from storage.objects where bucket_id='mimo-screenshots' and name=p
  ) then raise exception 'Screenshot access denied' using errcode='42501'; end if;
  return new;
end; $$;
revoke all on function public.mimo_validate_screenshot_share() from public, anon, authenticated;
-- Runs before the shared-memory registry, also protecting direct send_mimo_link calls.
drop trigger if exists mimo_a_validate_screenshot on public.mimo_chat_messages;
create trigger mimo_a_validate_screenshot before insert or update of link_share on public.mimo_chat_messages
for each row when (new.link_share is not null) execute function public.mimo_validate_screenshot_share();

create or replace function public.send_mimo_screenshot(chat_id uuid, dedupe_id text, image_data jsonb)
returns public.mimo_chat_messages language plpgsql security definer set search_path = '' as $$
begin
  if not (image_data ? 'screenshot') or image_data->>'note' is distinct from '' then raise exception 'Invalid screenshot share'; end if;
  return public.send_mimo_link(chat_id, image_data->>'url', dedupe_id, image_data);
end; $$;
revoke all on function public.send_mimo_screenshot(uuid,text,jsonb) from public, anon;
grant execute on function public.send_mimo_screenshot(uuid,text,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
