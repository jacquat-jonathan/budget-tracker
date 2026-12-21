-- Unexpected errors of the app, reported by signed-in members' browsers (D-671).
--
-- R-APP-542: what is kept says where the app failed, never what was in the budget. The browser
-- removes digits and quoted text from the message and sends no address parameters
-- (src/lib/error-report.ts); here every field is bounded, a member can write 20 a day, and rows
-- go after 90 days. Nothing reads them through the API: the owner does, in the dashboard.
create table private.client_errors (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  release text not null,
  page text not null,
  name text not null,
  message text not null,
  stack text not null
);
create index client_errors_user_idx on private.client_errors (user_id, created_at);
create index client_errors_created_idx on private.client_errors (created_at);
alter table private.client_errors enable row level security;
-- no policy: only the function below writes it
revoke all on table private.client_errors from public, anon, authenticated, service_role;

create function private.limit_client_errors_per_day() returns integer
language sql immutable set search_path = '' as $$ select 20 $$;
revoke all on function private.limit_client_errors_per_day() from public, anon, authenticated;

-- Answers whether it was kept. Never an error for a full day: the app has nothing to do about it.
create function public.report_client_error(p_release text, p_page text, p_name text, p_message text, p_stack text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  -- one report of a member at a time, so parallel ones cannot pass the limit together
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('client_errors:' || v_user::text, 0));
  if (select pg_catalog.count(*) from private.client_errors as e
      where e.user_id = v_user and e.created_at > pg_catalog.now() - interval '1 day') >= private.limit_client_errors_per_day() then
    return false;
  end if;
  delete from private.client_errors as e where e.created_at < pg_catalog.now() - interval '90 days';
  insert into private.client_errors (user_id, release, page, name, message, stack)
  values (v_user, pg_catalog.left(coalesce(p_release, ''), 40), pg_catalog.left(coalesce(p_page, ''), 200),
          pg_catalog.left(coalesce(p_name, ''), 100), pg_catalog.left(coalesce(p_message, ''), 500),
          pg_catalog.left(coalesce(p_stack, ''), 4000));
  return true;
end;
$$;
revoke all on function public.report_client_error(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.report_client_error(text, text, text, text, text) to authenticated;
