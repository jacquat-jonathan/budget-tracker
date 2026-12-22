-- Planned transfers and the money flow: the deliberate breaks that no test noticed, found by the
-- independent review. Each test below fails when its break is put in the code.
begin;
select no_plan();

select tests.create_user('ria', 'Ria');
create function pg_temp.day(d date) returns void language plpgsql as $$
begin
  perform tests.clear_authentication();
  perform tests.set_today(d);
  perform tests.authenticate_as('ria');
end $$;
select pg_temp.day('2026-10-20');

-- a budget paid on the 25th, started in September 2026, with two accounts, a category and a
-- second salary on the 5th
create function pg_temp.budget(n text) returns void language plpgsql as $$
declare
  b uuid;
  p1 uuid;
begin
  b := public.create_budget('Budget ' || n, 'Salary', 600000, 25, 'none', '2026-09-01');
  p1 := (select id from public.periods where budget_id = b and seq = 1);
  perform tests.remember(n, b);
  perform tests.remember(n || '_p1', p1);
  perform tests.remember(n || '_main', (select id from public.create_account(b, 'Main', 'current', p_from_period_id => p1)));
  perform tests.remember(n || '_sav', (select id from public.create_account(b, 'Savings', 'savings', p_from_period_id => p1)));
  perform tests.remember(n || '_cat', (select id from public.create_category(b, 'Saving', p_amount => 100000, p_from_period_id => p1)));
  perform tests.remember(n || '_side', public.add_income(b, 'Side', 50000, 5, 'none', p_from_period_id => p1));
end $$;
create function pg_temp.cur(n text) returns public.periods language sql as $$
  select p.* from public.periods as p
  where p.budget_id = tests.id(n) and (select public.get_today()) between p.start_date and p.end_date $$;
create function pg_temp.txs(t uuid) returns text language sql as $$
  select coalesce(string_agg(x.date::text, ',' order by x.date), '') from public.transaction_list as x where x.transfer_id = t $$;
create function pg_temp.next_due(t uuid) returns date language sql as $$
  select next_due_date from public.transfer_overview where id = t $$;

-- ===========================================================================
-- The catch-up records automatic occurrences only
-- ===========================================================================
select pg_temp.budget('m');
select tests.remember('m_t', (select id from public.create_transfer(tests.id('m'), 'Auto then manual', tests.id('m_main'), tests.id('m_sav'),
  10000, 'day_of_month', p_day_of_month => 28, p_is_automatic => true, p_category_id => tests.id('m_cat'))));
select pg_temp.day('2026-11-01');
select public.ensure_periods(tests.id('m'));
select lives_ok(format('select * from public.update_transfer(%L, 1, p_is_automatic => false)', tests.id('m_t')), 'R-ACCOUNT-074: (setup: manual from now on)');
select pg_temp.day('2026-11-29');
select public.ensure_periods(tests.id('m'));
select is(pg_temp.txs(tests.id('m_t')), '2026-10-28',
  'R-ACCOUNT-074: once automatic, now manual: the catch-up records nothing for the new period');
select is((select status from public.get_transfer_checklist((pg_temp.cur('m')).id) where transfer_id = tests.id('m_t')), 'to_do',
  'R-ACCOUNT-074: it is to do');

-- ===========================================================================
-- The next due date
-- ===========================================================================
select pg_temp.day('2026-10-20');
select pg_temp.budget('n');
select tests.remember('n_t', (select id from public.create_transfer(tests.id('n'), 'Moved', tests.id('n_main'), tests.id('n_sav'),
  10000, 'day_of_month', p_day_of_month => 5)));
select tests.remember('n_w', (select id from public.create_transfer(tests.id('n'), 'After the weekend', tests.id('n_main'), tests.id('n_sav'),
  10000, 'day_of_month', p_day_of_month => 24, p_weekend_rule => 'next')));
select pg_temp.day('2026-10-25');
select public.ensure_periods(tests.id('n'));
select is(pg_temp.next_due(tests.id('n_w')), '2026-10-26'::date,
  'R-ACCOUNT-464: Saturday 24 Oct, due Monday 26 Oct: the occurrence of the period before is still the next one');
select pg_temp.day('2026-11-20');
select public.ensure_periods(tests.id('n'));
select lives_ok(format('select * from public.update_transfer(%L, 1, p_day_of_month => 12)', tests.id('n_t')), 'R-ACCOUNT-464: (setup: moved to the 12th)');
select is(pg_temp.next_due(tests.id('n_t')), '2026-12-12'::date,
  'R-ACCOUNT-464: with no date left in this period, the next period''s, at the terms in force now');

-- ===========================================================================
-- An automatic transfer without a category, on its due date
-- ===========================================================================
select pg_temp.day('2026-10-20');
select pg_temp.budget('d');
select tests.remember('d_t', (select id from public.create_transfer(tests.id('d'), 'Unlinked', tests.id('d_main'), tests.id('d_sav'),
  10000, 'day_of_month', p_day_of_month => 28, p_is_automatic => true)));
select pg_temp.day('2026-10-27');
select public.ensure_periods(tests.id('d'));
select is((select status from public.get_transfer_checklist((pg_temp.cur('d')).id) where transfer_id = tests.id('d_t')), 'upcoming',
  'R-ACCOUNT-004: the day before it is due, upcoming');
select pg_temp.day('2026-10-28');
select is((select status from public.get_transfer_checklist((pg_temp.cur('d')).id) where transfer_id = tests.id('d_t')), 'done',
  'R-ACCOUNT-004: the day it is due, assumed done');

-- ===========================================================================
-- Made today for today's day of the month
-- ===========================================================================
select pg_temp.day('2026-10-20');
select tests.remember('d_today', (select id from public.create_transfer(tests.id('d'), 'Today', tests.id('d_main'), tests.id('d_sav'),
  10000, 'day_of_month', p_day_of_month => 20, p_is_automatic => true, p_category_id => tests.id('d_cat'))));
select is((select first_date from public.transfer_overview where id = tests.id('d_today')), '2026-10-20'::date,
  'R-ACCOUNT-315: made on its own day, the first date is today, not next month');
select is(pg_temp.txs(tests.id('d_today')), '2026-10-20', 'R-ACCOUNT-315: and today''s transaction is made');

-- ===========================================================================
-- A chosen income is named only on its own pay dates
-- ===========================================================================
select tests.remember('d_i', (select id from public.create_transfer(tests.id('d'), 'Side saving', tests.id('d_main'), tests.id('d_sav'),
  10000, 'pay_date', p_income_id => tests.id('d_side'))));
select pg_temp.day('2026-11-20');
select public.ensure_periods(tests.id('d'));
select is((select row(occurrence_kind, income_id = tests.id('d_side'), income_name)::text
           from public.get_transfer_checklist((pg_temp.cur('d')).id) where transfer_id = tests.id('d_i')),
  row('income_payday', true, 'Side')::text, 'R-ACCOUNT-510: a chosen income''s pay date names the income');
select public.remove_income(tests.id('d_side'), (select revision from public.incomes where id = tests.id('d_side')));
select pg_temp.day('2026-11-26');
select public.ensure_periods(tests.id('d'));
select is((select row(occurrence_kind, follows_primary, income_id, income_name)::text
           from public.get_transfer_checklist((pg_temp.cur('d')).id) where transfer_id = tests.id('d_i')),
  row('period', true, null, null)::text,
  'R-ACCOUNT-510: that income ended, the transfer follows the main one: its row names no income');

-- ===========================================================================
-- A mark names the period's own occurrence by its number
-- ===========================================================================
select pg_temp.day('2026-11-26');
select pg_temp.budget('s');
select tests.remember('s_t', (select id from public.create_transfer(tests.id('s'), 'Every payday', tests.id('s_main'), tests.id('s_sav'),
  10000, 'pay_date', p_from_period_id => tests.id('s_p1'))));
select tests.remember('s_cur', (pg_temp.cur('s')).id);
create temp table s_seq on commit drop as select (pg_temp.cur('s')).seq as n;
select is((select status from public.mark_transfer_done(tests.id('s_t'), tests.id('s_cur'), 0) limit 1), 'done', 'R-ACCOUNT-301: (setup: done)');
select public.reopen_previous_period(tests.id('s'), (pg_temp.cur('s')).id, (pg_temp.cur('s')).revision);
select results_eq(format('select occurrence_seq, status, planned from public.get_transfer_checklist(%L) order by 1', (pg_temp.cur('s')).id),
  $$select n - 1, 'to_do', true from s_seq union all select n, 'done', false from s_seq order by 1$$,
  'R-ACCOUNT-301: reopened, the period lists its own occurrence and the mark kept for the next number');
select throws_ok(format('select * from public.mark_transfer_done(%L, %L, 0)', tests.id('s_t'), (pg_temp.cur('s')).id),
  'P0001', 'occurrence_required', 'R-ACCOUNT-301: two of them, so a mark says which');
select lives_ok(format('select * from public.mark_transfer_done(%L, %L, 0, p_occurrence_kind => ''period'', p_occurrence_seq => %s)',
                       tests.id('s_t'), (pg_temp.cur('s')).id, (select n - 1 from s_seq)),
  'R-ACCOUNT-301: by its number, the period''s own is found');
select is((select string_agg(occurrence_seq - (select n from s_seq) || ' ' || status, ', ' order by occurrence_seq)
           from public.get_transfer_checklist((pg_temp.cur('s')).id)), '-1 done, 0 done', 'R-ACCOUNT-301: and it alone was marked');

-- ===========================================================================
-- An edit that changes the kind carries the marks of every period it governs, by scheduled day
-- ===========================================================================
select pg_temp.budget('c');
select tests.remember('c_t', (select id from public.create_transfer(tests.id('c'), 'On the 5th', tests.id('c_main'), tests.id('c_sav'),
  10000, 'day_of_month', p_day_of_month => 5, p_is_automatic => false, p_category_id => tests.id('c_cat'), p_from_period_id => tests.id('c_p1'))));
create temp table c_marks on commit drop as
  select p.id, p.seq from public.periods as p where p.budget_id = tests.id('c')
    and exists (select 1 from public.get_transfer_checklist(p.id) as k where k.transfer_id = tests.id('c_t') and k.due_date <= '2026-11-26');
select cmp_ok((select count(*)::integer from c_marks), '>=', 2, 'R-ACCOUNT-305: (setup: due in several periods)');
select count(*) from c_marks as c cross join lateral public.mark_transfer_done(tests.id('c_t'), c.id, 0) as m;
select tests.remember('c_first', (select id from public.transaction_list where transfer_id = tests.id('c_t') order by date limit 1));
create temp table c_before on commit drop as select id, date from public.transaction_list where transfer_id = tests.id('c_t');
select lives_ok(format($$select * from public.update_transfer(%L, 1, p_schedule => 'pay_date', p_offset_days => 2, p_income_id => %L,
                         p_from_period_id => %L)$$, tests.id('c_t'), tests.id('c_side'), tests.id('c_p1')),
  'R-ACCOUNT-305: (from the 5th to two days after the side salary, paid on the 5th)');
select is((select string_agg(distinct k.occurrence_kind || ' ' || k.status || ' ' || k.planned, ', ')
           from c_marks as c cross join lateral public.get_transfer_checklist(c.id) as k where k.transfer_id = tests.id('c_t')),
  'income_payday done true',
  'R-ACCOUNT-305: the same scheduled day, another due date: in every period the mark is the new occurrence''s, nothing is to do again');
select results_eq(format('select id, date from public.transaction_list where transfer_id = %L order by date', tests.id('c_t')),
  'select id, date from c_before order by date', 'R-ACCOUNT-305: with the same transactions');

-- ===========================================================================
-- The preview of an income corrected from an earlier period counts from that period
-- ===========================================================================
select pg_temp.budget('i');
select tests.remember('i_t', (select id from public.create_transfer(tests.id('i'), 'After the side salary', tests.id('i_main'), tests.id('i_sav'),
  10000, 'pay_date', p_income_id => tests.id('i_side'), p_is_automatic => true, p_category_id => tests.id('i_cat'),
  p_from_period_id => tests.id('i_p1'))));
create temp table i_before on commit drop as select id, date from public.transaction_list where transfer_id = tests.id('i_t');
create temp table i_preview on commit drop as
  select * from public.preview_update_income(tests.id('i_side'), p_pay_day => 8, p_from_period_id => tests.id('i_p1'));
select lives_ok(format('select public.update_income(%L, 1, p_pay_day => 8, p_from_period_id => %L)', tests.id('i_side'), tests.id('i_p1')),
  'R-ACCOUNT-303: (the correction)');
select cmp_ok((select count(*)::integer from i_before where date < (pg_temp.cur('i')).start_date), '>=', 1, 'R-ACCOUNT-303: (setup: some in earlier periods)');
select is((select row(transfer_transactions_removed, transfer_transactions_created)::text from i_preview),
  (select row((select count(*) from i_before as b where not exists (select 1 from public.transactions as t where t.id = b.id)),
              (select count(*) from public.transaction_list as t where t.transfer_id = tests.id('i_t')
                 and not exists (select 1 from i_before as b where b.id = t.id)))::text),
  'R-ACCOUNT-303: the preview counts the earlier periods'' transactions too, as the write moves them');

-- ===========================================================================
-- The money flow's reconciling figures (R-ACCOUNT-520)
-- ===========================================================================
select pg_temp.budget('f');
select tests.remember('f_cat2', (select id from public.create_category(tests.id('f'), 'Zoo', p_amount => 70000, p_from_period_id => tests.id('f_p1'))));
select tests.remember('f_p', (select id from public.periods where budget_id = tests.id('f') and seq = (pg_temp.cur('f')).seq - 1));
-- one linked transfer in each category, so that the category left out below has one
select count(*) from (values ('One', 'f_cat', 20000), ('Two', 'f_cat2', 30000)) as v (name, cat, amount)
  cross join lateral public.create_transfer(tests.id('f'), v.name, tests.id('f_main'), tests.id('f_sav'), v.amount, 'pay_date',
    p_is_automatic => true, p_category_id => tests.id(v.cat), p_from_period_id => tests.id('f_p1')) as t;
select count(*) from public.add_transaction(tests.id('f'), 'expense', 1100, (select end_date from public.periods where id = tests.id('f_p')), tests.id('f_cat'), 'Last day');
select count(*) from public.add_transaction(tests.id('f'), 'extra_income', 4200, (select start_date from public.periods where id = tests.id('f_p')), null, 'Bonus');
create function pg_temp.totals() returns text language sql as $$
  select row(summary_income_total, extra_income_left_out, summary_planned_total, set_aside_transfers_planned,
             summary_spent_total, set_aside_transfers_spent, spending_rows_omitted)::text
  from public.get_money_flow(tests.id('f'), tests.id('f_p')) where row_kind = 'total' $$;
select is(pg_temp.totals(), row(654200, 4200, 170000, 50000, 51100, 50000, 0)::text,
  'R-ACCOUNT-520: extra income is told apart, and spending on the period''s last day counts');
select tests.clear_authentication();
create or replace function private.limit_money_flow_rows() returns integer language sql immutable set search_path = '' as $f$ select 8 $f$;
select tests.authenticate_as('ria');
select is(pg_temp.totals(), row(654200, 4200, 170000, 50000, 51100, 50000, 1)::text,
  'R-ACCOUNT-520: with a spending row left out at the row limit, the figures still cover it');

select * from finish();
rollback;
