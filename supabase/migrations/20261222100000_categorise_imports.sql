-- One category for several imported transactions to review, in one call (Q-366, D-668).
--
-- R-IMPORT-536: all or nothing. Each row goes through update_transaction and confirm_import, so
-- every rule of those two calls holds unchanged; the first refusal undoes the whole call, keeps
-- its message and names the row in the error's detail.
create function public.categorise_imports(
  p_budget_id uuid,
  p_category_id uuid,
  p_transaction_ids uuid[],
  p_expected_revisions integer[]
)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer := coalesce(pg_catalog.cardinality(p_transaction_ids), 0);
  v_id uuid;
  v_tx public.transactions;
  v_revision integer;
begin
  perform private.assert_member(p_budget_id);
  if v_count not between 1 and private.limit_import_rows_per_call()
     or v_count is distinct from pg_catalog.cardinality(p_expected_revisions) then
    raise exception 'invalid_rows' using errcode = 'P0001';
  end if;
  -- once, before the rows: a budget far behind answers catching_up for the call, not for a row
  perform private.lock_and_catch_up(p_budget_id);
  for i in 1 .. v_count loop
    v_id := p_transaction_ids[i];
    begin
      select t.* into v_tx from public.transactions as t where t.id = v_id and t.budget_id = p_budget_id;
      if v_tx.id is null then
        raise exception 'transaction_not_found' using errcode = 'P0001';
      end if;
      if v_tx.review_state <> 'to_review' then
        raise exception 'not_to_review' using errcode = 'P0001';
      end if;
      select u.revision into v_revision
      from public.update_transaction(v_id, p_expected_revisions[i], v_tx.kind, v_tx.amount, v_tx.date, p_category_id,
                                     v_tx.description) as u;
      perform public.confirm_import(v_id, v_revision);
    exception when raise_exception then
      raise exception '%', sqlerrm using errcode = 'P0001', detail = pg_catalog.jsonb_build_object('transaction_id', v_id)::text;
    end;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.categorise_imports(uuid, uuid, uuid[], integer[]) from public, anon, authenticated;
grant execute on function public.categorise_imports(uuid, uuid, uuid[], integer[]) to authenticated;
