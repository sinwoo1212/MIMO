begin;

alter table public.mimo_chat_messages
  add column if not exists photo_share jsonb;

alter table public.mimo_chat_messages drop constraint if exists mimo_chat_photo_has_no_other_attachment;
alter table public.mimo_chat_messages add constraint mimo_chat_photo_has_no_other_attachment
  check (photo_share is null or (link_share is null and schedule_id is null));

create index if not exists mimo_chat_photo_object_idx on public.mimo_chat_messages ((photo_share->>'path'))
  where photo_share is not null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mimo-chat-photos', 'mimo-chat-photos', false, 15728640,
  array['image/jpeg','image/png','image/webp','image/gif','image/heic','image/heif'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.mimo_can_read_chat_photo(object_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.mimo_chat_messages m
    where m.photo_share is not null and m.photo_share->>'path' = object_path
      and public.mimo_is_chat_member(m.room_id)
  );
$$;

revoke all on function public.mimo_can_read_chat_photo(text) from public, anon;
grant execute on function public.mimo_can_read_chat_photo(text) to authenticated;

drop policy if exists mimo_chat_photos_upload on storage.objects;
create policy mimo_chat_photos_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'mimo-chat-photos'
  and name ~ ('^' || (select auth.uid())::text || '/[a-z0-9-]{12,100}$')
);

drop policy if exists mimo_chat_photos_read on storage.objects;
create policy mimo_chat_photos_read on storage.objects for select to authenticated using (
  bucket_id = 'mimo-chat-photos' and (
    split_part(name, '/', 1) = (select auth.uid())::text
    or public.mimo_can_read_chat_photo(name)
  )
);

create or replace function public.send_mimo_photo(chat_id uuid, dedupe_id text, photo_data jsonb)
returns public.mimo_chat_messages language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  attachment text := photo_data->>'path';
  result public.mimo_chat_messages;
begin
  if not public.mimo_is_chat_member(chat_id) then
    raise exception 'Not a participant' using errcode = '42501';
  end if;
  if jsonb_typeof(photo_data) is distinct from 'object'
     or dedupe_id is null or dedupe_id !~ '^[a-z0-9-]{12,100}$'
     or attachment is distinct from viewer::text || '/' || dedupe_id
     or jsonb_typeof(photo_data->'title') is distinct from 'string'
     or length(photo_data->>'title') > 120
     or jsonb_typeof(photo_data->'note') is distinct from 'string'
     or length(photo_data->>'note') > 100
     or jsonb_typeof(photo_data->'tags') is distinct from 'array'
     or photo_data->'tags' not in ('["사고 싶어"]'::jsonb, '["가고 싶어"]'::jsonb, '["재미있어"]'::jsonb)
  then
    raise exception 'Invalid photo share';
  end if;
  if not exists (select 1 from storage.objects
    where bucket_id = 'mimo-chat-photos' and name = attachment)
  then
    raise exception 'Photo upload missing';
  end if;

  -- Match the room's existing cursor ordering. Insert metadata in the same row.
  perform 1 from public.mimo_chat_rooms where id = chat_id for update;
  insert into public.mimo_chat_messages (room_id, sender_id, client_id, body, photo_share)
    values (chat_id, viewer, dedupe_id, coalesce(nullif(btrim(photo_data->>'title'), ''), '사진'), photo_data)
    on conflict (sender_id, client_id) do nothing
    returning * into result;
  if not found then
    select * into strict result from public.mimo_chat_messages
      where sender_id = viewer and client_id = dedupe_id;
    if result.room_id <> chat_id or result.photo_share is distinct from photo_data then
      raise exception 'Idempotency key reused';
    end if;
  end if;
  return result;
end;
$$;

revoke all on function public.send_mimo_photo(uuid,text,jsonb) from public, anon;
grant execute on function public.send_mimo_photo(uuid,text,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
