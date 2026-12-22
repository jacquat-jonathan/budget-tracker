-- One category for several imported transactions to review, all or nothing (R-IMPORT-536).
begin;
select plan(17);

select tests.create_user('nia', 'Nia');
select tests.create_user('oli', 'Oli');
select tests.set_today('2026-11-16');

-- error code of a call, and the row its detail names
create function pg_temp.refusal(q text) returns text language plpgsql as $$
declare
  v_detail text;
begin
  execute q;
  return 'no error';
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail;
  return sqlerrm || coalesce(' ' || (nullif(v_detail, '')::jsonb ->> 'transaction_id'), '');
end $$;

select tests.authenticate_as('oli');
select tests.remember('ob', public.create_budget('Oli', 'Salary', 400000, 25, 'nearest', '2026-09-01'));
select count(*) from public.import_transactions(tests.id('ob'), gen_random_uuid(), 1,
  '[{"date": "2026-11-12", "amount": 100, "direction": "debit", "description": "Oli shop"}]', 'csv');
select tests.remember('ot', (select id from public.transactions where budget_id = tests.id('ob')));

select tests.authenticate_as('nia');
select tests.remember('b', public.create_budget('Bulk', 'Salary', 612300, 25, 'nearest', '2026-09-01'));
select tests.remember('p1', (select id from public.periods where budget_id = tests.id('b') and seq = 1));
select tests.remember('food', (select id from public.create_category(tests.id('b'), 'Food', p_amount => 60000, p_from_period_id => tests.id('p1'))));
select tests.remember('typed', (select id from public.add_transaction(tests.id('b'), 'expense', 900, '2026-11-10', tests.id('food'), 'Typed')));
select count(*) from public.import_transactions(tests.id('b'), gen_random_uuid(), 1,
  '[{"date": "2026-11-09", "amount": 1000, "direction": "debit", "description": "Shop 1"},
    {"date": "2026-11-10", "amount": 2000, "direction": "debit", "description": "Shop 2"},
    {"date": "2026-11-11", "amount": 3000, "direction": "debit", "description": "Shop 3"}]', 'csv');
select tests.remember('t' || right(description, 1), id) from public.transactions
where budget_id = tests.id('b') and description like 'Shop _';
select tests.remember('todo', (select id from public.categories where budget_id = tests.id('b') and is_to_categorise));

-- the call for rows of this test, with the revisions they have now
create function pg_temp.bulk(p_category uuid, variadic p_ids uuid[]) returns text language sql as $$
  select format('select public.categorise_imports(%L, %L, %L, %L)', tests.id('b'), p_category, p_ids,
    (select array_agg(coalesce(t.revision, 1) order by i.n)
     from unnest(p_ids) with ordinality as i (id, n) left join public.transactions as t on t.id = i.id))
$$;
create function pg_temp.states() returns text language sql as $$
  select string_agg(format('%s:%s:%s', t.description, t.review_state, c.name), ', ' order by t.description)
  from public.transactions as t join public.categories as c on c.id = t.category_id
  where t.budget_id = tests.id('b') and t.description like 'Shop _'
$$;
select tests.remember('unknown', gen_random_uuid());

-- refusals: the reason, the row in the detail, and nothing changed
select is(pg_temp.refusal(pg_temp.bulk(tests.id('food'), tests.id('t1'), tests.id('typed'), tests.id('t2'))),
  'not_to_review ' || tests.id('typed'), 'R-IMPORT-536: a row not to review refuses the call and is named');
select is(pg_temp.refusal(pg_temp.bulk(tests.id('food'), tests.id('t1'), tests.id('unknown'))),
  'transaction_not_found ' || tests.id('unknown'), 'R-IMPORT-536: an unknown row is refused and named');
select is(pg_temp.refusal(pg_temp.bulk(tests.id('food'), tests.id('t1'), tests.id('ot'))),
  'transaction_not_found ' || tests.id('ot'), 'R-IMPORT-536: another budget''s row looks like an unknown one');
select is(pg_temp.refusal(pg_temp.bulk(tests.id('food'), tests.id('t1'), tests.id('t1'))),
  'not_to_review ' || tests.id('t1'), 'R-IMPORT-536: the same row twice is refused');
select is(pg_temp.refusal(pg_temp.bulk(tests.id('todo'), tests.id('t1'))),
  'category_to_categorise ' || tests.id('t1'), 'R-IMPORT-536: "to categorise" is no category to confirm with');
select is(pg_temp.refusal(format('select public.categorise_imports(%L, %L, %L, %L)', tests.id('b'), tests.id('food'),
    array[tests.id('t1'), tests.id('t2')], array[(select revision from public.transactions where id = tests.id('t1')), 99])),
  'record_changed ' || tests.id('t2'), 'R-IMPORT-536: a row changed meanwhile refuses the call and is named');
select is(pg_temp.states(), 'Shop 1:to_review:To categorise, Shop 2:to_review:To categorise, Shop 3:to_review:To categorise',
  'R-IMPORT-536: after the refusals nothing was changed, the rows before the refused one included');

-- the arguments
select is(pg_temp.refusal(format('select public.categorise_imports(%L, %L, %L, %L)', tests.id('b'), tests.id('food'), '{}', '{}')),
  'invalid_rows', 'R-IMPORT-536: no row is refused');
select is(pg_temp.refusal(format('select public.categorise_imports(%L, %L, %L, %L)', tests.id('b'), tests.id('food'),
    array[tests.id('t1'), tests.id('t2')], '{1}')),
  'invalid_rows', 'R-IMPORT-536: a revision is needed for each row');
select is(pg_temp.refusal(format('select public.categorise_imports(%L, %L, %L, %L)', tests.id('b'), tests.id('food'),
    array_fill(tests.id('t1'), array[501]), array_fill(1, array[501]))),
  'invalid_rows', 'R-IMPORT-536: at most 500 rows a call');

-- another user and an anonymous visitor
select tests.authenticate_as('oli');
select is(pg_temp.refusal(format('select public.categorise_imports(%L, %L, %L, %L)', tests.id('b'), tests.id('food'),
    array[tests.id('t1')], '{1}')),
  'budget_not_found', 'R-IMPORT-536: a non-member learns nothing');
select tests.authenticate_as_anon();
select throws_ok(format('select public.categorise_imports(%L, %L, %L, %L)', tests.id('b'), tests.id('food'),
    array[tests.id('t1')], '{1}'), '42501', null, 'R-IMPORT-536: an anonymous visitor cannot call it');
select tests.authenticate_as('nia');
select is(pg_temp.states(), 'Shop 1:to_review:To categorise, Shop 2:to_review:To categorise, Shop 3:to_review:To categorise',
  'R-IMPORT-536: and neither changed anything');

-- the whole selection at once
create temp table revisions on commit drop as
  select id, revision from public.transactions where budget_id = tests.id('b');
select lives_ok(pg_temp.bulk(tests.id('food'), tests.id('t3'), tests.id('t1')), 'R-IMPORT-536: several rows in one call');
select is(pg_temp.states(), 'Shop 1:confirmed:Food, Shop 2:to_review:To categorise, Shop 3:confirmed:Food',
  'R-IMPORT-536: the rows sent have the category and are confirmed, the others are as they were');
select is((select string_agg(format('%s %s %s', t.kind, t.amount, t.date), ', ' order by t.date) from public.transactions as t
           where t.id in (tests.id('t1'), tests.id('t3'))),
  'expense 1000 2026-11-09, expense 3000 2026-11-11', 'R-IMPORT-536: their kind, amount and date stay');
select ok((select bool_and(t.revision > r.revision) from public.transactions as t join revisions as r using (id)
           where t.id in (tests.id('t1'), tests.id('t3'))), 'R-IMPORT-536: and another member''s edit notices the change');

select * from finish();
rollback;
