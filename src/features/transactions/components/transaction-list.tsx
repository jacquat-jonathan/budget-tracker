import {
  ArrowLeftRightIcon,
  BellRingIcon,
  CheckIcon,
  EllipsisVerticalIcon,
  PencilIcon,
  RepeatIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { ChargeAnswers } from '@/features/subscriptions/components/charge-answers'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { usePeriods } from '@/features/budgets/budget-queries'
import { useCurrentBudget } from '@/features/budgets/current-budget-context'
import {
  ConfirmImportButton,
  ImportedDetails,
  ReviewBadge,
} from '@/features/import/components/review'
import { ReviewSelectBox, RowCategoryPicker } from '@/features/import/components/review-categorise'
import { useTransactionOccurrence } from '@/features/transfers/occurrence-text'
import { type Transaction } from '@/features/transactions/transaction-queries'
import { calendarMonth, formatCalendarDate } from '@/lib/date'
import { formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'
import { MetaLine } from '@/components/meta-line'

/** A calendar date's weekday, read from the string, in the UI language (no time zone). */
function weekday(date: string, language: string): string {
  const { year, month } = calendarMonth(date)
  const day = Number(date.slice(8, 10))
  return new Intl.DateTimeFormat(language, { weekday: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, month - 1, day)),
  )
}

/** Transactions grouped by day, newest first. */
export function TransactionList({
  rows,
  budgetId,
  inlineAnswers,
  onEdit,
  onDelete,
  onAnswer,
  onCategorised,
}: {
  rows: Transaction[]
  budgetId: string
  /** The charges awaiting confirmation: the two answers on each row. */
  inlineAnswers: boolean
  onEdit: (transaction: Transaction) => void
  onDelete: (transaction: Transaction) => void
  onAnswer: (transaction: Transaction, answer: 'confirm' | 'dismiss') => void
  /** An imported row got its category on the row itself (the merchant rule's offer). */
  onCategorised: (before: Transaction, after: Transaction) => void
}) {
  const { t, i18n } = useTranslation()
  // R-SUBSCRIPTION-191: after an answer the focus goes to the row now at that place, else to
  // the filters, never to the page's body.
  const listRef = useRef<HTMLDivElement>(null)
  const answered = useRef<number | null>(null)
  const ids = rows.map((row) => row.id).join(',')
  useEffect(() => {
    const index = answered.current
    if (index === null) return
    answered.current = null
    const timer = window.setTimeout(() => {
      const items = listRef.current?.querySelectorAll<HTMLElement>(
        '[data-testid="transaction-row"]',
      )
      const next = items?.[Math.min(index, items.length - 1)]
      const target =
        next?.querySelector<HTMLElement>('[data-answer] button, button') ??
        document.getElementById('filter-period')
      target?.focus()
    }, 60)
    return () => window.clearTimeout(timer)
  }, [ids])
  const answer = (transaction: Transaction, kind: 'confirm' | 'dismiss') => {
    answered.current = rows.indexOf(transaction)
    onAnswer(transaction, kind)
  }
  const days: { date: string; items: Transaction[] }[] = []
  for (const row of rows) {
    const last = days.at(-1)
    if (last?.date === row.date) last.items.push(row)
    else days.push({ date: row.date, items: [row] })
  }
  return (
    <div ref={listRef} className="flex flex-col gap-4" data-testid="transaction-list">
      {days.map((day) => (
        <section key={day.date} aria-label={formatCalendarDate(day.date)}>
          <h2 className="mb-1.5 px-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
            <span className="capitalize">{weekday(day.date, i18n.language)}</span>{' '}
            <time dateTime={day.date} className="tabular-nums">
              {formatCalendarDate(day.date)}
            </time>
          </h2>
          <ul className="flex flex-col divide-y rounded-xl border bg-card">
            {day.items.map((row) => (
              <TransactionRow
                key={row.id}
                row={row}
                // A payment of an ended debt is frozen (transaction_list.debt_ended).
                frozen={row.debt_ended === true}
                onEdit={onEdit}
                onDelete={onDelete}
                onAnswer={answer}
                budgetId={budgetId}
                inlineAnswers={inlineAnswers}
                onAnswered={() => {
                  answered.current = rows.indexOf(row)
                }}
                onCategorised={onCategorised}
              />
            ))}
          </ul>
        </section>
      ))}
      <span className="sr-only">{t('transactions.count', { count: rows.length })}</span>
    </div>
  )
}

/** A debt payment or a subscription charge, and whether it awaits confirmation. */
// R-SUBSCRIPTION-123: automatic charges and those awaiting confirmation are marked, in words.
function LinkBadges({ row }: { row: Transaction }) {
  const { t } = useTranslation()
  if (row.review_state === 'awaiting_confirmation') {
    return (
      <Badge
        variant="outline"
        className="shrink-0 border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200"
        data-testid="awaiting-confirmation"
      >
        <BellRingIcon aria-hidden />
        <span className="max-sm:sr-only">{t('transactions.awaiting')}</span>
        <span className="sm:hidden" aria-hidden>
          {t('transactions.awaitingShort')}
        </span>
      </Badge>
    )
  }
  if (row.transfer_id) {
    // A planned transfer's transaction (R-ACCOUNT-073, R-ACCOUNT-074), said in words.
    return (
      <Badge
        variant="secondary"
        className="hidden shrink-0 sm:inline-flex"
        data-testid="transfer-made"
      >
        <ArrowLeftRightIcon aria-hidden />
        {t('transfers.transaction.badge')}
      </Badge>
    )
  }
  if (row.charge_date) {
    return (
      <Badge variant="secondary" className="hidden shrink-0 sm:inline-flex" data-testid="automatic">
        <RepeatIcon aria-hidden />
        {t('transactions.automatic')}
      </Badge>
    )
  }
  return null
}

/** What links a transaction to a debt or a subscription, in words; null when nothing does. */
function useLinkNote() {
  const { t } = useTranslation()
  const occurrence = useTransactionOccurrence()
  // The page's periods (one shared read): a transfer's own period is named by its number.
  const periods = usePeriods(useCurrentBudget().budgetId).data ?? []
  return (row: Transaction): string | null =>
    row.debt_name
      ? t('transactions.paymentOnNote', { name: row.debt_name })
      : row.subscription_name
        ? row.charge_date
          ? t('transactions.automaticOf', { name: row.subscription_name })
          : t('transactions.subscriptionOf', { name: row.subscription_name })
        : // R-ACCOUNT-558: a transfer's transaction says which occurrence it was recorded for.
          occurrence(row, periods)
}

function TransactionRow({
  row,
  frozen,
  onEdit,
  onDelete,
  onAnswer,
  budgetId,
  inlineAnswers = false,
  onAnswered,
  onCategorised,
}: {
  row: Transaction
  /** A payment of an ended debt: it can be looked at, not changed or deleted. */
  frozen: boolean
  onEdit: (transaction: Transaction) => void
  onDelete: (transaction: Transaction) => void
  onAnswer?: (transaction: Transaction, answer: 'confirm' | 'dismiss') => void
  budgetId?: string
  /** The charges awaiting confirmation: both answers on the row itself. */
  inlineAnswers?: boolean
  onAnswered?: () => void
  onCategorised?: (before: Transaction, after: Transaction) => void
}) {
  const { t } = useTranslation()
  const linkNote = useLinkNote()
  const incoming = row.kind !== 'expense'
  const what =
    row.kind === 'extra_income'
      ? t('transactions.kind.extra_income')
      : row.parent_category_name
        ? t('categories.path', { parent: row.parent_category_name, name: row.category_name ?? '' })
        : (row.category_name ?? '')
  return (
    <li className="flex items-center gap-3 px-3 py-2.5 sm:px-4" data-testid="transaction-row">
      <ReviewSelectBox row={row} />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate font-medium" dir="auto">
            {row.description || what}
          </span>
          {row.kind === 'refund' && (
            // On a phone the badge would crowd out the name: it joins the line below.
            <Badge variant="secondary" className="hidden sm:inline-flex">
              {t('transactions.kind.refund')}
            </Badge>
          )}
          <LinkBadges row={row} />
          <ReviewBadge row={row} />
        </div>
        {/* The parts that apply: never a separator with nothing after it, or at a line's start. */}
        <MetaLine
          className="truncate text-xs text-muted-foreground"
          testId="transaction-meta"
          parts={[
            row.kind === 'refund' && {
              key: 'refund',
              content: t('transactions.kind.refund'),
              className: 'sm:hidden',
            },
            linkNote(row) !== null && { key: 'link', content: linkNote(row) },
            Boolean(row.description) && { key: 'what', content: what },
            row.recorded_by_name !== null && {
              key: 'by',
              content: t('transactions.recordedBy', { name: row.recorded_by_name }),
            },
          ]}
        />
        {budgetId && row.review_state === 'to_review' && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2" data-answer>
            <RowCategoryPicker budgetId={budgetId} row={row} onSaved={onCategorised} />
            <ConfirmImportButton
              budgetId={budgetId}
              row={row}
              label={`${row.description || what}, ${formatMoney(row.amount)}, ${formatCalendarDate(row.date)}`}
            />
          </div>
        )}
        <ImportedDetails row={row} />
        {inlineAnswers && budgetId && row.review_state === 'awaiting_confirmation' && (
          <div className="mt-1.5" data-answer>
            <ChargeAnswers budgetId={budgetId} charge={row} size="xs" onAnswer={onAnswered} />
          </div>
        )}
      </div>
      <span
        className={cn('shrink-0 text-right font-medium tabular-nums', incoming && 'text-positive')}
        data-testid="transaction-amount"
      >
        {incoming ? `+${formatMoney(row.amount)}` : formatMoney(row.amount)}
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('transactions.actionsFor', {
              what: row.description || what,
              amount: formatMoney(row.amount),
              date: formatCalendarDate(row.date),
            })}
          >
            <EllipsisVerticalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {row.review_state === 'awaiting_confirmation' && onAnswer && (
            <>
              <DropdownMenuItem onSelect={() => onAnswer(row, 'confirm')}>
                <CheckIcon />
                {t('charges.wentThrough')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onAnswer(row, 'dismiss')}>
                <XIcon />
                {t('charges.didNot')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem onSelect={() => onEdit(row)}>
            <PencilIcon />
            {frozen ? t('debts.frozenView') : t('transactions.edit')}
          </DropdownMenuItem>
          {/* R-DEBT-151: a payment of an ended debt cannot be deleted; the menu says why. */}
          <DropdownMenuItem
            variant="destructive"
            disabled={frozen}
            onSelect={() => onDelete(row)}
            className="flex-wrap"
          >
            <Trash2Icon />
            {t('transactions.delete')}
            {frozen && (
              <span className="basis-full pl-6 text-xs text-muted-foreground">
                {t('debts.frozenDelete')}
              </span>
            )}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  )
}
