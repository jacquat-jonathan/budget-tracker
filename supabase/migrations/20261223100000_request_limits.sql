-- Limits on what reaches the database through the API (D-673, Q-280, Q-281).
--
-- PostgREST runs public.check_request before every request, in the request's transaction and as
-- its role, and hands the body to Postgres only afterwards. An error here refuses the request,
-- so an unexpected one would refuse them all: every header is checked before it is converted.
-- To switch the limits off: alter role authenticator reset pgrst.db_pre_request;
--                           notify pgrst, 'reload config';

-- a member's largest call (500 rows) is about 1.6 MB, and rows above 2 MB are refused anyway
create function private.limit_request_bytes() returns integer
language sql immutable set search_path = '' as $$ select 3000000 $$;
-- the only thing a visitor without a session can call is import_with_token: a token works 60
-- times an hour, the rest leaves room for its "busy" answers
create function private.limit_anonymous_calls_per_minute() returns integer
language sql immutable set search_path = '' as $$ select 60 $$;
revoke all on function private.limit_request_bytes() from public, anon, authenticated;
revoke all on function private.limit_anonymous_calls_per_minute() from public, anon, authenticated;

-- Calls are counted in sequences, not in a table: a refused call (an unknown token) rolls its
-- transaction back, and only a sequence keeps the count; nor does one call wait for another.
-- An address counts in one of 256 of them, chosen by its hash, so no address is stored. The
-- value is the minute * 10^9 + the calls in that minute.
do $$
begin
  for i in 0 .. 255 loop
    execute pg_catalog.format('create unlogged sequence private.anonymous_calls_%s as bigint minvalue 0 start 0', i);
    execute pg_catalog.format('revoke all on sequence private.anonymous_calls_%s from public, anon, authenticated, service_role', i);
  end loop;
end;
$$;

-- The caller's address as the limit sees it. cf-connecting-ip is set by the platform's edge,
-- whatever the caller sends; the first x-forwarded-for entry (what Supabase documents) can be
-- made up, so it only serves where the other is missing (the local stack). An IPv6 caller
-- usually holds a whole /64: it counts as one.
create function private.request_address(p_headers json) returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_address text := pg_catalog.left(pg_catalog.btrim(coalesce(
    p_headers ->> 'cf-connecting-ip', pg_catalog.split_part(p_headers ->> 'x-forwarded-for', ',', 1), '')), 64);
begin
  if v_address like '%:%' then
    return pg_catalog.network(pg_catalog.set_masklen(v_address::inet, 64))::text;
  end if;
  return v_address;
exception when others then
  return v_address;
end;
$$;
revoke all on function private.request_address(json) from public, anon, authenticated;

create function private.refuse_request(p_status integer, p_error text, p_headers json) returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  raise sqlstate 'PGRST' using
    message = pg_catalog.json_build_object('code', 'P0001', 'message', p_error, 'details', null, 'hint', null)::text,
    detail = pg_catalog.json_build_object('status', p_status, 'headers', p_headers)::text;
end;
$$;
revoke all on function private.refuse_request(integer, text, json) from public, anon, authenticated;

create function public.check_request() returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_minute constant bigint := 1000000000;
  v_headers json;
  v_length text;
  v_anonymous boolean;
  v_now bigint;
  v_sequence regclass;
  v_value bigint;
begin
  -- reads run in a read-only transaction and carry no body
  if coalesce(pg_catalog.current_setting('request.method', true), '') in ('', 'GET', 'HEAD') then
    return;
  end if;
  v_headers := nullif(pg_catalog.current_setting('request.headers', true), '')::json;
  v_length := v_headers ->> 'content-length';
  v_anonymous := coalesce(nullif(pg_catalog.current_setting('role', true), 'none'), '') = 'anon';

  -- R-SECURITY-346: refused before Postgres reads the body
  if v_length ~ '^[0-9]+$' and v_length::numeric > private.limit_request_bytes() then
    perform private.refuse_request(413, 'request_too_large', '{}');
  end if;
  if not v_anonymous then
    return;
  end if;
  if v_length is null or v_length !~ '^[0-9]+$' then
    perform private.refuse_request(411, 'length_required', '{}');
  end if;

  -- R-SECURITY-347: calls without a session, per address and minute
  v_now := pg_catalog.floor(extract(epoch from pg_catalog.clock_timestamp()) / 60);
  v_sequence := pg_catalog.format('private.anonymous_calls_%s',
    pg_catalog.hashtextextended(private.request_address(v_headers), 0) & 255)::regclass;
  v_value := pg_catalog.nextval(v_sequence);
  if v_value / c_minute <> v_now then
    v_value := pg_catalog.setval(v_sequence, v_now * c_minute + 1);
  end if;
  if v_value % c_minute > private.limit_anonymous_calls_per_minute() then
    perform private.refuse_request(429, 'too_many_calls', pg_catalog.json_build_object('Retry-After', '60'));
  end if;
end;
$$;
revoke all on function public.check_request() from public;
grant execute on function public.check_request() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'public.check_request';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
