-- Forgot password: the edge function "forgot-password" emails the customer a
-- temporary password, and the app asks for a new one after the next login.
-- Everything here is used by the edge function alone (service role).

begin;

-- Every request, to slow down abuse: one email at most every 10 minutes and 3
-- a day for the same address, 10 requests an hour from the same IP.
-- Rows older than 7 days are removed by the edge function.
create table if not exists public.password_reset_requests (
  id bigserial primary key,
  email text not null,
  ip text not null default '',
  outcome text not null,
  created_at timestamptz not null default now()
);
create index if not exists password_reset_requests_email_idx
  on public.password_reset_requests (email, created_at desc);
create index if not exists password_reset_requests_ip_idx
  on public.password_reset_requests (ip, created_at desc);

alter table public.password_reset_requests enable row level security;
revoke all on public.password_reset_requests from public, anon, authenticated;
grant all on public.password_reset_requests to service_role;
grant usage, select on sequence public.password_reset_requests_id_seq to service_role;

-- The account behind an email. Staff accounts (admins and the owner) are
-- marked blocked: their password is never reset by email.
create or replace function public._reset_target(p_email text)
returns table (user_id uuid, blocked boolean)
language sql
stable
security definer
set search_path = public, auth
as $$
  select u.id,
         coalesce(p.is_admin, false) or coalesce(p.is_owner, false)
    from auth.users u
    left join public.profiles p on p.id = u.id
   where lower(u.email) = lower(trim(p_email))
   limit 1;
$$;
revoke all on function public._reset_target(text) from public, anon, authenticated;
grant execute on function public._reset_target(text) to service_role;

commit;
