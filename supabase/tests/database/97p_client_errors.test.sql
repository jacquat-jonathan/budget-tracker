-- Unexpected errors reported by the app (R-APP-542).
begin;
select plan(10);

select tests.create_user('pia', 'Pia');
select tests.create_user('quin', 'Quin');

select tests.authenticate_as_anon();
select throws_ok($$select public.report_client_error('r', '/', 'Error', 'm', 's')$$, '42501', null,
  'R-APP-542: an anonymous visitor cannot report');

select tests.authenticate_as('pia');
select is(public.report_client_error('abc', '/transactions', 'TypeError', 'x is undefined', 'at f (index.js:1:2)'), true,
  'R-APP-542: a signed-in member can');
select throws_ok('select * from private.client_errors', '42501', null, 'R-APP-542: but cannot read the reports, their own included');
select throws_ok($$insert into private.client_errors (user_id, release, page, name, message, stack)
    values (auth.uid(), '', '', '', '', '')$$, '42501', null, 'R-APP-542: nor write the table directly');
select is(public.report_client_error(repeat('r', 99), repeat('p', 999), repeat('n', 999), repeat('m', 9999), repeat('s', 99999)), true,
  'R-APP-542: long fields are accepted');
select is(public.report_client_error(null, null, null, null, null), true, 'R-APP-542: and missing ones');
select tests.clear_authentication();
select is((select row(max(length(release)), max(length(page)), max(length(name)), max(length(message)), max(length(stack)))::text
           from private.client_errors where user_id = tests.get_user_id('pia')),
  '(40,200,100,500,4000)', 'R-APP-542: every field is cut to its bound');

insert into private.client_errors (user_id, created_at, release, page, name, message, stack)
values (tests.get_user_id('quin'), now() - interval '91 days', '', '', 'old', '', '');
select tests.authenticate_as('pia');
select is((select count(*) filter (where public.report_client_error('r', '/', 'E', n::text, ''))::integer
           from generate_series(1, 25) as n), 17, 'R-APP-542: 20 reports a day, then no more');
select tests.authenticate_as('quin');
select is(public.report_client_error('r', '/', 'E', 'm', ''), true, 'R-APP-542: another member''s day is their own');
select tests.clear_authentication();
select is((select count(*)::integer from private.client_errors where user_id = tests.get_user_id('quin') and name = 'old'), 0,
  'R-APP-542: a report older than 90 days is gone');

select * from finish();
rollback;
