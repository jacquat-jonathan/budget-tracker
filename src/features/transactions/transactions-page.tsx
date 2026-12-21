import {
  ArrowLeftRightIcon,
  CalendarOffIcon,
  ListChecksIcon,
  PlusIcon,
  TriangleAlertIcon,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { useBudgetEnded } from '@/features/budgets/budget-ended'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { useAnswerCharge } from '@/features/subscriptions/subscription-mutations'
import { EmptyState, ErrorState, LoadingState, PageHeader } from '@/components/states'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  useBudgetStatus,
  useCurrentPeriod,
  useFirstPeriodStart,
  usePeriodById,
  usePeriods,
} from '@/features/budgets/budget-queries'
import { ConfirmAllCharges } from '@/features/subscriptions/components/confirm-all-charges'
import { useAwaitingCharges } from '@/features/subscriptions/subscription-queries'
import { useCurrentBudget } from '@/features/budgets/current-budget-context'
import { useCategories } from '@/features/categories/category-queries'
import { isUuid } from '@/lib/uuid'
import { dbErrorCode } from '@/lib/db-errors'
import { ConfirmImportsButton, RuleOffer } from '@/features/import/components/review'
import { ReviewCategorise } from '@/features/import/components/review-categorise'
import {
  TransactionFormDialog,
  type DateRange,
} from '@/features/transactions/components/transaction-form-dialog'
import {
  TRANSACTION_KINDS,
  useTransactions,
  type Transaction,
  type TransactionKind,
} from '@/features/transactions/transaction-queries'
import { useRecord } from '@/features/budgets/record-queries'
import { formatCalendarDate } from '@/lib/date'
import { formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'
import { LinkFilters, Filters } from '@/features/transactions/components/transaction-filters'
import { TransactionList } from '@/features/transactions/components/transaction-list'
import { DeleteTransactionDialog } from '@/features/transactions/components/delete-transaction-dialog'
import { ALL } from '@/features/transactions/filter-values'

type DialogState =
  | { kind: 'closed' }
  | { kind: 'add' }
  | { kind: 'edit'; transaction: Transaction }
  | { kind: 'delete'; transaction: Transaction }
  | { kind: 'dismiss'; transaction: Transaction }

/**
 * Transactions, newest first, a page at a time (R-TRANSACTION-095), filtered by period (the
 * current one by default), category and kind; the filters live in the address so a link
 * (from the progress view) opens a filtered list. Adding is the main action of the app, with
 * a fast path for several receipts in a row.
 */
// R-TRANSACTION-051: newest first, by the database's cursor, filters in the address.
export function TransactionsPage() {
  const { t } = useTranslation()
  const { budgetId } = useCurrentBudget()
  const periods = usePeriods(budgetId)
  const current = useCurrentPeriod(budgetId)
  const ended = useBudgetEnded(budgetId)
  const firstStart = useFirstPeriodStart(budgetId)
  const categories = useCategories(budgetId)
  const [params, setParams] = useSearchParams()
  const [dialog, setDialog] = useState<DialogState>({ kind: 'closed' })
  const close = () => setDialog({ kind: 'closed' })
  const charges = useAnswerCharge(budgetId)

  const periodList = periods.data
  // The current period by default; once the budget has ended, its last period.
  const periodParam = params.get('period')
  const defaultPeriod = current.data ?? periodList?.[0] ?? null
  // A period older than the pages loaded (an old link) is read by its id, never replaced.
  const named = usePeriodById(budgetId, periodParam === ALL ? null : periodParam, periodList)
  const period = periodParam === ALL ? null : (named ?? defaultPeriod)
  const filterPeriods =
    named && periodList && !periodList.some((item) => item.id === named.id)
      ? [...periodList, named]
      : (periodList ?? [])
  // A category the budget does not have (another budget's, deleted, a stale link) falls back
  // to all categories, like an unknown period.
  const categoryParam = params.get('category')
  const categoryList = categories.data
  const categoryId =
    categoryParam && categoryList?.some((item) => item.id === categoryParam) ? categoryParam : null
  const kindParam = params.get('kind')
  const kind = (TRANSACTION_KINDS as readonly string[]).includes(kindParam ?? '')
    ? (kindParam as TransactionKind)
    : null
  // A link from a subscription, a debt or the charges card: one subscription's transactions,
  // one debt's payments, or the charges awaiting confirmation. Read only when asked for.
  const subscriptionParam = params.get('subscription')
  const debtParam = params.get('debt')
  const awaitingOnly = params.get('awaiting') === '1'
  // Step 6: the imported transactions to review, and one import's (a link from the import).
  const toReviewOnly = params.get('review') === '1'
  const batchParam = params.get('batch')
  const importBatchId = isUuid(batchParam) ? batchParam : null
  // Read by id (undefined while unknown, null when the budget has no such record).
  const subscriptionRow = useRecord(
    'subscription_overview',
    budgetId,
    isUuid(subscriptionParam) ? subscriptionParam : undefined,
  )
  const debtRow = useRecord('debt_overview', budgetId, isUuid(debtParam) ? debtParam : undefined)
  const subscription = !isUuid(subscriptionParam) ? null : subscriptionRow
  const debt = !isUuid(debtParam) ? null : debtRow
  // A link from a planned transfer (D-525): its transactions. A transfer that is gone, or not
  // this budget's, says so with a way back to the full list, rather than dropping the filter.
  const transferParam = params.get('transfer')
  const transferRow = useRecord(
    'transfer_overview',
    budgetId,
    isUuid(transferParam) ? transferParam : undefined,
  )
  const transfer = transferParam === null || !isUuid(transferParam) ? null : transferRow
  const filters = {
    from: period?.start_date ?? null,
    to: period?.end_date ?? null,
    categoryId,
    kind,
    subscriptionId: subscription?.id ?? null,
    debtId: debt?.id ?? null,
    awaitingOnly,
    toReviewOnly,
    importBatchId,
    transferId: transfer?.id ?? null,
  }
  const ready =
    periodList !== undefined &&
    named !== undefined &&
    current.data !== undefined &&
    categoryList !== undefined &&
    subscription !== undefined &&
    debt !== undefined &&
    transfer !== undefined
  // Read once the filters are known, never first for all periods.
  const transferMissing = transferParam !== null && transfer === null
  const list = useTransactions(budgetId, filters, ready && !transferMissing)
  // R-TRANSACTION-441: a transfer the budget does not have (deleted, another budget's, not an
  // id) never lists every transaction instead: the page says so and offers the full list.
  const transferGone =
    transferMissing || (transferParam !== null && dbErrorCode(list.error) === 'transfer_not_found')
  useEffect(() => {
    if (categoryList && categoryParam && categoryId === null) {
      const next = new URLSearchParams(params)
      next.delete('category')
      setParams(next, { replace: true })
    }
  }, [categoryList, categoryParam, categoryId, params, setParams])
  // Like a category: a subscription or debt the budget does not have drops its filter.
  const unknownSubscription = subscriptionParam !== null && subscription === null
  const unknownDebt = debtParam !== null && debt === null
  // A batch that is not an id is never sent: its filter goes.
  const badBatch = batchParam !== null && importBatchId === null
  useEffect(() => {
    if (!unknownSubscription && !unknownDebt && !badBatch) return
    const next = new URLSearchParams(params)
    if (unknownSubscription) next.delete('subscription')
    if (unknownDebt) next.delete('debt')
    if (badBatch) next.delete('batch')
    setParams(next, { replace: true })
  }, [unknownSubscription, unknownDebt, badBatch, params, setParams])
  const status = useBudgetStatus(budgetId)
  const toReviewCount = status.data?.to_review ?? 0
  const [ruleOffer, setRuleOffer] = useState<{ before: Transaction; after: Transaction } | null>(
    null,
  )
  // R-SUBSCRIPTION-191: after a chip is removed, focus goes to the chip now at its place, else
  // to the period filter, once the page shows the filters that remain (never the page's body).
  const chipRemoved = useRef<number | null>(null)
  const chipKeys = linkFilterKeys(params)
  useEffect(() => {
    const index = chipRemoved.current
    if (index === null) return
    chipRemoved.current = null
    const frame = window.requestAnimationFrame(() => {
      const buttons = document.querySelectorAll<HTMLElement>('[data-testid="link-filters"] button')
      const next = buttons[Math.min(index, buttons.length - 1)]
      ;(next ?? document.getElementById('filter-period'))?.focus()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [chipKeys])
  const setFilter = (key: string, value: string | null) => {
    const next = new URLSearchParams(params)
    if (value === null) next.delete(key)
    else next.set(key, value)
    setParams(next, { replace: true })
  }

  // R-TRANSACTION-090: from the first period's start to today, not after an ended budget's end.
  const today = current.data?.today ?? periodList?.[0]?.today ?? null
  // From the budget's first period (my_budgets): not the oldest of the pages loaded.
  const range = useMemo<DateRange | null>(() => {
    if (!periodList || periodList.length === 0 || !today || !firstStart) return null
    const last = periodList[0]
    if (!last) return null
    return { min: firstStart, max: today < last.end_date ? today : last.end_date }
  }, [periodList, today, firstStart])

  const header = (
    <PageHeader
      title={t('nav.transactions')}
      description={t('pages.transactions.description')}
      action={
        <Button onClick={() => setDialog({ kind: 'add' })} disabled={!range}>
          <PlusIcon />
          {t('transactions.add')}
        </Button>
      }
    />
  )

  const failed = [periods, current, categories].find((query) => query.isError)
  if (failed) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <ErrorState
          error={failed.error}
          onRetry={() => {
            periods.refetch()
            current.refetch()
            categories.refetch()
          }}
        />
      </div>
    )
  }

  const rows = list.data?.pages.flat() ?? []
  const filtered =
    periodParam !== null ||
    categoryId !== null ||
    kind !== null ||
    !!subscription ||
    !!debt ||
    awaitingOnly ||
    toReviewOnly ||
    importBatchId !== null ||
    !!transfer
  const linkFilters = [
    toReviewOnly && { key: 'review', label: t('import.review.filterChip') },
    importBatchId && { key: 'batch', label: t('import.review.batchChip') },
    subscription && {
      key: 'subscription',
      label: t('subscriptions.filterChip', { name: subscription.name }),
    },
    debt && { key: 'debt', label: t('debts.filterChip', { name: debt.name }) },
    awaitingOnly && { key: 'awaiting', label: t('charges.filterChip') },
    transfer && {
      key: 'transfer',
      label: t('transfers.filterChip', {
        name: transfer.name,
        from: transfer.from_account_name,
        to: transfer.to_account_name,
      }),
    },
  ].filter((item): item is { key: string; label: string } => !!item)

  return (
    // R-IMPORT-365: the rule offer is fixed at the bottom of the window from md up; the page ends
    // with room for it, so it never covers the last row's category picker.
    <div
      className={cn('flex flex-col gap-6', ruleOffer && 'md:pb-56')}
      data-rule-offer={ruleOffer ? '' : undefined}
    >
      {header}
      {ready && ended && (
        <Alert>
          <CalendarOffIcon aria-hidden />
          <AlertTitle>{t('budgetEnded.title')}</AlertTitle>
          <AlertDescription>{t('transactions.endedBudget')}</AlertDescription>
        </Alert>
      )}
      <div className="@container/filters">
        <Filters
          budgetId={budgetId}
          periods={filterPeriods}
          period={period}
          allPeriods={periodParam === ALL}
          categories={categories.data ?? []}
          categoryId={categoryId}
          kind={kind}
          onPeriod={(value) => setFilter('period', value)}
          onCategory={(value) => setFilter('category', value)}
          onKind={(value) => setFilter('kind', value)}
        />
      </div>
      {linkFilters.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <LinkFilters
            filters={linkFilters}
            onRemove={(key, index) => {
              chipRemoved.current = index
              setFilter(key, null)
            }}
          />
          {awaitingOnly && <ConfirmAllAwaiting budgetId={budgetId} today={today} />}
          {(toReviewOnly || importBatchId) && toReviewCount > 0 && (
            <ConfirmImportsButton budgetId={budgetId} batchId={importBatchId} />
          )}
        </div>
      )}
      {!toReviewOnly && toReviewCount > 0 && (
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-auto min-h-8 max-w-full py-1 text-left whitespace-normal"
            onClick={() => {
              // R-IMPORT-209: the count is the whole budget's, so the list shows all of them:
              // every period, no other filter.
              const next = new URLSearchParams({ period: ALL, review: '1' })
              setParams(next, { replace: true })
            }}
          >
            <ListChecksIcon aria-hidden />
            {t('import.review.showOnly', { count: toReviewCount })}
          </Button>
        </div>
      )}
      {ruleOffer && (
        <RuleOffer
          budgetId={budgetId}
          before={ruleOffer.before}
          after={ruleOffer.after}
          onClose={() => setRuleOffer(null)}
        />
      )}
      {/* The review's tools stay while the list empties, so a run's outcome stays in view. */}
      <ReviewTools active={toReviewOnly || importBatchId !== null} budgetId={budgetId} rows={rows}>
        {transferGone ? (
          <Alert data-testid="transfer-gone">
            <TriangleAlertIcon aria-hidden />
            <AlertTitle>{t('transfers.filterGone.title')}</AlertTitle>
            <AlertDescription className="flex flex-col items-start gap-2">
              <p>{t('transfers.filterGone.body')}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setFilter('transfer', null)}
              >
                {t('transfers.filterGone.back')}
              </Button>
            </AlertDescription>
          </Alert>
        ) : !ready || list.isPending ? (
          <LoadingState rows={5} />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : rows.length === 0 && transfer ? (
          // R-TRANSACTION-480: what is true of a transfer that lists nothing, not "no match".
          <EmptyState
            icon={ArrowLeftRightIcon}
            title={
              transfer.category_id
                ? t('transfers.filterEmpty.noneTitle', { name: transfer.name })
                : t('transfers.filterEmpty.uncountedTitle', { name: transfer.name })
            }
            description={
              !transfer.category_id
                ? t('transfers.filterEmpty.uncounted')
                : period
                  ? t('transfers.filterEmpty.nonePeriod')
                  : t('transactions.emptyFilteredHelp')
            }
          />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={ArrowLeftRightIcon}
            title={filtered ? t('transactions.emptyFiltered') : t('transactions.empty')}
            description={
              filtered ? t('transactions.emptyFilteredHelp') : t('transactions.emptyHelp')
            }
            action={
              range && (
                <Button onClick={() => setDialog({ kind: 'add' })}>
                  <PlusIcon />
                  {t('transactions.add')}
                </Button>
              )
            }
          />
        ) : (
          <TransactionList
            rows={rows}
            budgetId={budgetId}
            inlineAnswers={awaitingOnly}
            onEdit={(transaction) => setDialog({ kind: 'edit', transaction })}
            onDelete={(transaction) => setDialog({ kind: 'delete', transaction })}
            onAnswer={(transaction, answer) => {
              if (answer === 'confirm') charges.confirm.mutate(transaction)
              else setDialog({ kind: 'dismiss', transaction })
            }}
            onCategorised={(before, after) => setRuleOffer({ before, after })}
          />
        )}
      </ReviewTools>
      {list.hasNextPage && (
        <Button
          variant="outline"
          className="self-center"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {list.isFetchingNextPage ? t('common.loading') : t('transactions.loadMore')}
        </Button>
      )}

      {range && today && (
        <TransactionFormDialog
          budgetId={budgetId}
          open={dialog.kind === 'add' || dialog.kind === 'edit'}
          onOpenChange={(open) => {
            if (!open) close()
          }}
          transaction={dialog.kind === 'edit' ? dialog.transaction : undefined}
          range={range}
          today={today}
          ended={ended}
          ownPeriod={
            dialog.kind === 'edit'
              ? (periodList?.find((item) => item.id === dialog.transaction.period_id) ?? null)
              : undefined
          }
          onSaved={(before, after) => setRuleOffer({ before, after })}
        />
      )}
      <DeleteTransactionDialog
        budgetId={budgetId}
        transaction={dialog.kind === 'delete' ? dialog.transaction : null}
        onClose={close}
      />
      <ConfirmDialog
        open={dialog.kind === 'dismiss'}
        onOpenChange={(open) => {
          if (!open) close()
        }}
        title={t('charges.dismissTitle')}
        description={
          dialog.kind === 'dismiss' ? (
            <>
              <p>
                {t('charges.dismissDescription', {
                  what: t('charges.what', {
                    name: dialog.transaction.subscription_name ?? '',
                    amount: formatMoney(dialog.transaction.amount),
                    date: formatCalendarDate(dialog.transaction.date),
                  }),
                })}
              </p>
              <p>
                {t('charges.dismissNever', {
                  date: formatCalendarDate(
                    dialog.transaction.charge_date ?? dialog.transaction.date,
                  ),
                })}
              </p>
            </>
          ) : null
        }
        confirmLabel={t('charges.dismissConfirm')}
        destructive
        pending={charges.dismiss.isPending}
        onConfirm={() => {
          if (dialog.kind === 'dismiss') {
            charges.dismiss.mutate(dialog.transaction, { onSettled: close })
          }
        }}
      />
    </div>
  )
}

/**
 * "All went through" over the list of the charges awaiting: the budget's count, and the oldest
 * date from the charges awaiting (oldest first). Read only while that filter is on.
 */
function ConfirmAllAwaiting({ budgetId, today }: { budgetId: string; today: string | null }) {
  const status = useBudgetStatus(budgetId)
  const awaiting = useAwaitingCharges(budgetId)
  return (
    <ConfirmAllCharges
      budgetId={budgetId}
      count={status.data?.charges_awaiting ?? 0}
      oldest={awaiting.data?.[0]?.date ?? null}
      today={today}
    />
  )
}

/** The review's category tools around the list, only while the review is shown. */
function ReviewTools({
  active,
  budgetId,
  rows,
  children,
}: {
  active: boolean
  budgetId: string
  rows: Transaction[]
  children: ReactNode
}) {
  if (!active) return children
  return (
    <ReviewCategorise budgetId={budgetId} rows={rows}>
      {children}
    </ReviewCategorise>
  )
}

/** The address's link filters (the chips), as one key: a change re-runs the chip focus. */
function linkFilterKeys(params: URLSearchParams): string {
  return ['subscription', 'debt', 'awaiting', 'review', 'batch', 'transfer']
    .map((key) => `${key}=${params.get(key) ?? ''}`)
    .join('&')
}
