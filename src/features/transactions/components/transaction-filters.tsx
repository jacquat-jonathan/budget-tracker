import { XIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { OlderPeriodsItem } from '@/features/budgets/older-periods-item'
import { pickPeriod, useOlderPeriodsOption } from '@/features/budgets/older-periods'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { type PeriodSummary } from '@/features/budgets/budget-queries'
import { isVoid, type Category } from '@/features/categories/category-queries'
import {
  TRANSACTION_KINDS,
  type TransactionKind,
} from '@/features/transactions/transaction-queries'
import { formatCalendarDate } from '@/lib/date'
import { ALL } from '@/features/transactions/filter-values'

/**
 * The filters a link set (one subscription, one debt, the charges awaiting confirmation):
 * shown, kept in the address, each removable.
 */
// R-TRANSACTION-150: a link's filter is visible, removable and kept in the address.
export function LinkFilters({
  filters,
  onRemove,
}: {
  filters: { key: string; label: string }[]
  onRemove: (key: string, index: number) => void
}) {
  const { t } = useTranslation()
  return (
    <ul
      className="flex max-w-full min-w-0 flex-wrap gap-2"
      aria-label={t('charges.linkFilters')}
      data-testid="link-filters"
    >
      {filters.map((filter, index) => (
        <li key={filter.key} className="max-w-full min-w-0">
          {/* A long name is cut, never wider than the page (it is in the label in full). */}
          <Badge
            variant="secondary"
            className="h-8 max-w-full min-w-0 justify-start gap-1 overflow-hidden pr-1 pl-3 text-sm"
            title={filter.label}
          >
            <span className="min-w-0 truncate">{filter.label}</span>
            <Button
              variant="ghost"
              size="icon-xs"
              className="rounded-full"
              onClick={() => onRemove(filter.key, index)}
              aria-label={t('charges.removeFilter', { what: filter.label })}
            >
              <XIcon />
            </Button>
          </Badge>
        </li>
      ))}
    </ul>
  )
}

export function Filters({
  budgetId,
  periods,
  period,
  allPeriods,
  categories,
  categoryId,
  kind,
  onPeriod,
  onCategory,
  onKind,
}: {
  budgetId: string
  periods: PeriodSummary[]
  period: PeriodSummary | null
  allPeriods: boolean
  categories: Category[]
  categoryId: string | null
  kind: TransactionKind | null
  onPeriod: (value: string | null) => void
  onCategory: (value: string | null) => void
  onKind: (value: string | null) => void
}) {
  const { t } = useTranslation()
  const olderPeriods = useOlderPeriodsOption(budgetId)
  // A category without a plan (void) is offered only when a link selected it.
  const shown = (category: Category) => !isVoid(category) || category.id === categoryId
  const tops = categories.filter((category) => category.parent_id === null && shown(category))
  const label = (item: PeriodSummary) =>
    t('income.fields.fromPeriod', {
      start: formatCalendarDate(item.start_date),
      end: formatCalendarDate(item.end_date),
    })
  return (
    <div
      // Three across only when the page is wide enough for full period labels (container
      // query): with the sidebar open on a tablet, the period gets a row of its own.
      className="grid grid-cols-2 gap-2 @3xl/filters:grid-cols-3 @3xl/filters:gap-3"
      role="group"
      aria-label={t('transactions.filters.label')}
    >
      <div className="col-span-2 flex flex-col gap-1.5 @3xl/filters:col-span-1">
        <Label htmlFor="filter-period" className="max-sm:sr-only">
          {t('transactions.filters.period')}
        </Label>
        <Select
          value={allPeriods ? ALL : (period?.id ?? ALL)}
          onValueChange={pickPeriod(olderPeriods, onPeriod)}
        >
          <SelectTrigger id="filter-period" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper" className="max-h-80">
            <SelectItem value={ALL}>{t('transactions.filters.allPeriods')}</SelectItem>
            <SelectSeparator />
            {periods.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.is_current
                  ? t('transactions.filters.currentPeriod', { range: label(item) })
                  : label(item)}
              </SelectItem>
            ))}
            <OlderPeriodsItem option={olderPeriods} />
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="filter-category" className="max-sm:sr-only">
          {t('transactions.filters.category')}
        </Label>
        <Select
          value={categoryId ?? ALL}
          onValueChange={(value) => onCategory(value === ALL ? null : value)}
        >
          <SelectTrigger id="filter-category" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper" className="max-h-80">
            <SelectItem value={ALL}>{t('transactions.filters.allCategories')}</SelectItem>
            <SelectSeparator />
            {tops.map((top) => {
              const subs = categories.filter((item) => item.parent_id === top.id && shown(item))
              const endedNote = (item: Category) =>
                item.is_active === true
                  ? item.name
                  : t('transactions.filters.ended', { name: item.name })
              return top.is_group ? (
                <SelectGroup key={top.id}>
                  <SelectLabel>{top.name}</SelectLabel>
                  <SelectItem value={top.id} className="pl-5">
                    {t('transactions.filters.wholeGroup', { name: top.name })}
                  </SelectItem>
                  {subs.map((sub) => (
                    <SelectItem key={sub.id} value={sub.id} className="pl-5">
                      {endedNote(sub)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ) : (
                <SelectItem key={top.id} value={top.id}>
                  {endedNote(top)}
                </SelectItem>
              )
            })}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="filter-kind" className="max-sm:sr-only">
          {t('transactions.filters.kind')}
        </Label>
        <Select value={kind ?? ALL} onValueChange={(value) => onKind(value === ALL ? null : value)}>
          <SelectTrigger id="filter-kind" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            <SelectItem value={ALL}>{t('transactions.filters.allKinds')}</SelectItem>
            {TRANSACTION_KINDS.map((value) => (
              <SelectItem key={value} value={value}>
                {t(`transactions.kindPlural.${value}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}
