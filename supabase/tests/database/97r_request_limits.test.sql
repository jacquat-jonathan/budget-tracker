-- What the API refuses before the database works on it (R-SECURITY-346, R-SECURITY-347).
begin;
select plan(18);

-- a request as PostgREST announces it to public.check_request
create function pg_temp.request(p_method text, p_headers json) returns void language sql as $$
  select set_config('request.method', p_method, true), set_config('request.headers', p_headers::text, true) $$;
-- its answer: 'passed', or the status and message of the refusal
create function pg_temp.answer() returns text language plpgsql as $$
declare v_message text; v_detail text;
begin
  perform public.check_request();
  return 'passed';
exception when sqlstate 'PGRST' then
  get stacked diagnostics v_message = message_text, v_detail = pg_exception_detail;
  return (v_detail::json ->> 'status') || ' ' || (v_message::json ->> 'message');
end $$;
-- p_calls anonymous calls, each undone like a refused import: how many got past the limit
create function pg_temp.passed(p_headers json, p_calls integer) returns integer language plpgsql as $$
declare v_passed integer := 0;
begin
  perform pg_temp.request('POST', p_headers);
  for i in 1 .. p_calls loop
    begin
      perform public.check_request();
      raise exception 'undone' using errcode = 'P0001';
    exception when sqlstate 'P0001' then v_passed := v_passed + 1; when sqlstate 'PGRST' then null;
    end;
  end loop;
  return v_passed;
end $$;
-- 60 in one minute; up to 120 when the minute changes on the way. A function, because BETWEEN
-- would evaluate its operand, and so make the calls, twice
create function pg_temp.about_sixty(p_passed bigint) returns boolean language plpgsql as $$
begin return p_passed between 60 and 120; end $$;
-- the counts outlive this test's rollback, and other addresses share the 256 counters: an
-- address whose counter was not used in this minute, looked up before the visitor's calls
create function pg_temp.address() returns text language plpgsql volatile as $$
declare v_address text;
begin
  loop
    v_address := format('10.%s.%s.%s', floor(random() * 256), floor(random() * 256), floor(random() * 256));
    exit when coalesce(pg_sequence_last_value(format('private.anonymous_calls_%s', hashtextextended(v_address, 0) & 255)::regclass), 0)
      < floor(extract(epoch from clock_timestamp()) / 60) * 1000000000;
  end loop;
  return v_address;
end $$;

select is((select count(*)::integer from pg_db_role_setting as s join pg_roles as r on r.oid = s.setrole
           where r.rolname = 'authenticator' and 'pgrst.db_pre_request=public.check_request' = any (s.setconfig)), 1,
  'R-SECURITY-346 R-SECURITY-347: the API runs the check before every request');

select set_config('tests.address_1', pg_temp.address(), true);
select set_config('tests.address_2', a, true) from (select pg_temp.address() as a from generate_series(1, 9)) as q
where hashtextextended(a, 0) & 255 <> hashtextextended(current_setting('tests.address_1'), 0) & 255 limit 1;
select tests.create_user('rob', 'Rob');
select tests.authenticate_as('rob');
select pg_temp.request('POST', '{"content-length": "3000000"}');
select is(pg_temp.answer(), 'passed', 'R-SECURITY-346: a member''s request of 3 MB passes');
select pg_temp.request('POST', '{"content-length": "3000001"}');
select is(pg_temp.answer(), '413 request_too_large', 'R-SECURITY-346: a larger one is refused');
select pg_temp.request('PATCH', '{"content-length": "99999999999999999999999999"}');
select is(pg_temp.answer(), '413 request_too_large', 'R-SECURITY-346: whatever the method, and however large');
select pg_temp.request('POST', '{}');
select is(pg_temp.answer(), 'passed', 'R-SECURITY-346: a member''s request without a length passes');
select pg_temp.request('POST', '{"content-length": "abc"}');
select is(pg_temp.answer(), 'passed', 'R-SECURITY-346: an unreadable length is no error');
select is(pg_temp.passed('{"content-length": "10"}', 200), 200, 'R-SECURITY-347: a member''s calls are not counted');

select tests.authenticate_as_anon();
select pg_temp.request('POST', '{"content-length": "3000001"}');
select is(pg_temp.answer(), '413 request_too_large', 'R-SECURITY-346: a visitor''s large request is refused');
select pg_temp.request('POST', '{}');
select is(pg_temp.answer(), '411 length_required', 'R-SECURITY-346: a visitor must say the length');
select pg_temp.request('GET', '{}');
select is(pg_temp.answer(), 'passed', 'R-SECURITY-347: a read passes');
select set_config('request.method', '', true), set_config('request.headers', '', true);
select is(pg_temp.answer(), 'passed', 'R-SECURITY-347: outside the API nothing is checked');

select ok(pg_temp.about_sixty(pg_temp.passed(json_build_object('content-length', '10', 'cf-connecting-ip', current_setting('tests.address_1')), 300)),
  'R-SECURITY-347: about 60 calls a minute pass from one address, undone calls counted');
select ok(pg_temp.about_sixty(sum(pg_temp.passed(json_build_object('content-length', '10', 'cf-connecting-ip', current_setting('tests.address_2'),
                                               'x-forwarded-for', '9.9.9.' || n), 1))),
  'R-SECURITY-347: an invented x-forwarded-for does not escape the count')
from generate_series(1, 200) as n;
select pg_temp.request('POST', '{"content-length": "10", "cf-connecting-ip": "not:an:address"}');
select isnt(pg_temp.answer(), null, 'R-SECURITY-347: an unreadable address is no error');
select throws_ok('select last_value from private.anonymous_calls_0', '42501', null, 'R-SECURITY-347: a visitor cannot read the counts');
select throws_ok($$select private.request_address('{}')$$, '42501', null, 'R-SECURITY-347: nor call the helpers');

select tests.clear_authentication();
select is(private.request_address('{"cf-connecting-ip": "2a05:d018:184f:1e00:9733:28fe:f00f:7fae"}'),
  private.request_address('{"cf-connecting-ip": "2a05:d018:184f:1e00::1"}'), 'R-SECURITY-347: one IPv6 network counts as one address');
select is(private.request_address('{"x-forwarded-for": "1.2.3.4, 5.6.7.8"}'), '1.2.3.4',
  'R-SECURITY-347: without the edge''s header, the first forwarded address');

select * from finish();
rollback;
