begin;

-- Existing message readers return this nullable field automatically, including
-- old messages and cursor pagination. Ordinary text sends remain compatible.
alter table public.mimo_chat_messages add column if not exists link_share jsonb;

create or replace function public.send_mimo_link(chat_id uuid, message_body text, dedupe_id text, link_data jsonb)
returns public.mimo_chat_messages language plpgsql security definer set search_path = '' as $$
declare
  result public.mimo_chat_messages;
  address text := link_data->>'url';
  memo text := link_data->>'note';
  expected_body text;
begin
  if not public.mimo_is_chat_member(chat_id) then raise exception 'Not a participant' using errcode='42501'; end if;
  if jsonb_typeof(link_data) is distinct from 'object'
    or jsonb_typeof(link_data->'url') is distinct from 'string'
    or address !~ '^https?://[^/@[:space:]]+\.[^/[:space:]]+'
    or length(address) > 8192
    or jsonb_typeof(link_data->'title') is distinct from 'string'
    or length(link_data->>'title') not between 1 and 120
    or jsonb_typeof(link_data->'note') is distinct from 'string'
    or length(memo) > 100
    or jsonb_typeof(link_data->'tags') is distinct from 'array'
    or (link_data->'tags') not in ('["사고 싶어"]'::jsonb, '["가고 싶어"]'::jsonb, '["재미있어"]'::jsonb)
    or (link_data ? 'thumbnailUrl' and (jsonb_typeof(link_data->'thumbnailUrl') is distinct from 'string'
      or (link_data->>'thumbnailUrl') !~ '^https://'))
  then raise exception 'Invalid link share'; end if;
  expected_body := case when btrim(memo) = '' then address else btrim(memo) || E'\n' || address end;
  if btrim(message_body) is distinct from expected_body then raise exception 'Link and message do not match'; end if;

  -- Membership, room locking and message identity reuse are enforced by the
  -- existing RPC. Metadata and the message commit in the same transaction.
  result := public.send_mimo_message(chat_id, message_body, dedupe_id);
  if result.link_share is not null then
    if result.link_share <> link_data then raise exception 'Idempotency key reused'; end if;
    return result;
  end if;
  update public.mimo_chat_messages set link_share=link_data where seq=result.seq returning * into result;
  return result;
end; $$;

revoke all on function public.send_mimo_link(uuid,text,text,jsonb) from public, anon;
grant execute on function public.send_mimo_link(uuid,text,text,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
