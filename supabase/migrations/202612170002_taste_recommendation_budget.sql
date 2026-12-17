begin;

-- Bound paid provider traffic per authenticated account. No location is stored.
create table public.mimo_taste_request_budget (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_start timestamptz not null,
  request_count integer not null check (request_count between 1 and 12)
);
alter table public.mimo_taste_request_budget enable row level security;
revoke all on public.mimo_taste_request_budget from public, anon, authenticated;

create function public.claim_mimo_taste_request() returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  started timestamptz := date_trunc('hour', now());
  allowed boolean;
begin
  if viewer is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  insert into public.mimo_taste_request_budget as budget (user_id, window_start, request_count)
  values (viewer, started, 1)
  on conflict (user_id) do update set
    window_start = excluded.window_start,
    request_count = case when budget.window_start = excluded.window_start then budget.request_count + 1 else 1 end
  where budget.window_start <> excluded.window_start or budget.request_count < 12
  returning true into allowed;
  return coalesce(allowed, false);
end;
$$;
revoke all on function public.claim_mimo_taste_request() from public, anon, authenticated;
grant execute on function public.claim_mimo_taste_request() to authenticated;
notify pgrst, 'reload schema';
commit;
