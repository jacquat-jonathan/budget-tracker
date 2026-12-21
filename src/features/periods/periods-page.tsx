import {
  CalendarClockIcon,
  CalendarOffIcon,
  CalendarRangeIcon,
  EllipsisVerticalIcon,
  HourglassIcon,
  PieChartIcon,
  RotateCcwIcon,
  SkipForwardIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { useBudgetEnded } from '@/features/budgets/budget-ended'
import { CalendarDate } from '@/components/form/calendar-date-field'
import { EmptyState, ErrorState, LoadingState, PageHeader } from '@/components/states'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useCurrentPeriod, usePeriods, type PeriodSummary } from '@/features/budgets/budget-queries'
import { useCurrentBudget } from '@/features/budgets/current-budget-context'
import { earlyUnavailable, isEmpty, moveStartRange } from '@/features/periods/boundary-ranges'
import { nextSalary } from '@/features/periods/next-salary'
import { progressPath } from '@/features/progress/progress-path'
import { formatCalendarDate } from '@/lib/date'
import { formatMoney } from '@/lib/money'
import { type Action, useBoundaryAction } from '@/features/periods/boundary-action'
import { BoundaryDialog } from '@/features/periods/components/boundary-dialog'
import { MoveScheduleItem } from '@/features/periods/components/move-schedule-item'

// R-PERIOD-051: salary-phrased actions, each with a preview and how to undo it.
export function PeriodsPage() {
  const { t } = useTranslation()
  const { budgetId, budget } = useCurrentBudget()
  const periods = usePeriods(budgetId)
  // Ended from the budget's own end, never from a missing current period.
  const current = useCurrentPeriod(budgetId)
  const ended = useBudgetEnded(budgetId)
  const [action, setAction] = useState<Action | null>(null)
  const write = useBoundaryAction(budgetId)
  // Arriving from "has this salary already arrived?" (R-PERIOD-037): open the operation it
  // offered, with its date.
  const [searchParams, setSearchParams] = useSearchParams()
  const record = searchParams.get('record')
  const requestedDate = searchParams.get('date')
  const requestedKind = record === 'early' || record === 'moveStart' ? record : null
  const currentRow = current.data
  const previousRow =
    currentRow && periods.data
      ? periods.data.find((period) => period.seq === currentRow.seq - 1)
      : undefined
  const ready = currentRow !== undefined && periods.data !== undefined
  if (requestedKind && ready && action === null && currentRow) {
    const date = requestedDate ?? undefined
    if (requestedKind === 'early') setAction({ kind: 'early', period: currentRow, date })
    else if (previousRow)
      setAction({ kind: 'moveStart', period: currentRow, previous: previousRow, date })
  }
  useEffect(() => {
    if (requestedKind && ready) setSearchParams({}, { replace: true })
  }, [requestedKind, ready, setSearchParams])
  const close = () => setAction(null)
  const open = (next: Action) => {
    write.reset()
    setChangedElsewhere(false)
    setAction(next)
  }
  // The periods changed under an open action (another member, or an earlier attempt that
  // went through): the action is closed and the page, read again, says so.
  const [changedElsewhere, setChangedElsewhere] = useState(false)

  const header = <PageHeader title={t('nav.periods')} description={t('periods.description')} />

  const failed = [periods, current].find((query) => query.isError)
  if (failed) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <ErrorState
          error={failed.error}
          onRetry={() => {
            periods.refetch()
            current.refetch()
          }}
        />
      </div>
    )
  }
  if (periods.data === undefined || current.data === undefined) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <LoadingState rows={4} />
      </div>
    )
  }

  const list = periods.data
  const range = (period: PeriodSummary) =>
    `${formatCalendarDate(period.start_date)} – ${formatCalendarDate(period.end_date)}`

  return (
    <div className="flex flex-col gap-6">
      {header}
      <ListConsistency list={list} current={current.data} refetch={periods.refetch} />
      {changedElsewhere && (
        <Alert data-testid="periods-changed" className="border-amber-500/50 bg-amber-500/5">
          <RotateCcwIcon aria-hidden />
          <AlertTitle>{t('periods.changedTitle')}</AlertTitle>
          <AlertDescription>
            <p>{t('periods.changedDescription')}</p>
            <Button
              size="sm"
              variant="outline"
              className="mt-2"
              onClick={() => setChangedElsewhere(false)}
            >
              {t('budgetLost.dismiss')}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {ended && (
        <Alert>
          <CalendarOffIcon aria-hidden />
          <AlertTitle>{t('budgetEnded.title')}</AlertTitle>
          <AlertDescription>
            {budget.end_date
              ? t('periods.endedDescription', { date: formatCalendarDate(budget.end_date) })
              : t('dashboard.ended.descriptionNoDate')}
          </AlertDescription>
        </Alert>
      )}
      {list.length === 0 ? (
        <EmptyState icon={CalendarRangeIcon} title={t('periods.empty')} />
      ) : (
        <ol className="flex flex-col divide-y rounded-xl border" aria-label={t('nav.periods')}>
          {list.map((period, index) => {
            // Newest first: the previous period is the next row.
            const previous = list[index + 1]
            const isCurrent = period.is_current === true
            const entered = budget.end_date_entered
            const isLast =
              entered !== null && period.start_date <= entered && entered <= period.end_date
            const next = isCurrent ? nextSalary(period, entered) : null
            const early = isCurrent ? earlyUnavailable(period, entered) : null
            const moveStartEmpty = previous
              ? isEmpty(moveStartRange(period, previous, entered))
              : true
            return (
              <li
                key={period.id}
                data-testid="period-row"
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-medium tabular-nums">
                      <CalendarDate value={period.start_date} /> –{' '}
                      <CalendarDate value={period.end_date} />
                    </h2>
                    {isCurrent && <Badge>{t('periods.current')}</Badge>}
                    {previous?.end_is_manual && (
                      <Badge variant="outline" title={t('periods.manualPastHint')}>
                        {t('periods.manualStart')}
                      </Badge>
                    )}
                    {period.end_is_manual && (
                      <Badge
                        variant="outline"
                        title={
                          isCurrent ? t('periods.manualCurrentHint') : t('periods.manualPastHint')
                        }
                      >
                        {t('periods.manualEnd')}
                      </Badge>
                    )}
                    {isLast && <Badge variant="secondary">{t('periods.lastPeriod')}</Badge>}
                  </div>
                  {next && (
                    <p className="text-sm text-muted-foreground" data-testid="next-salary">
                      {next.kind === 'lastPeriod'
                        ? t('periods.lastPeriodNote', { date: formatCalendarDate(next.endDate) })
                        : next.kind === 'expected' && next.manual
                          ? t('periods.nextExpectedManual', { date: formatCalendarDate(next.date) })
                          : next.kind === 'expected'
                            ? t('periods.nextExpected', { date: formatCalendarDate(next.date) })
                            : null}
                    </p>
                  )}
                </div>
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:justify-end">
                  <div className="min-w-0 sm:text-right">
                    <p className="text-xs text-muted-foreground">{t('periods.incomeTotal')}</p>
                    <p className="font-medium whitespace-nowrap tabular-nums">
                      {formatMoney(period.income_total ?? 0)}
                    </p>
                  </div>
                  <Button asChild variant="ghost" size="sm">
                    <Link
                      to={progressPath(period.id)}
                      aria-label={t('periods.progressFor', { range: range(period) })}
                    >
                      <PieChartIcon />
                      {t('periods.progress')}
                    </Link>
                  </Button>
                  {isCurrent || previous ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="outline"
                          size="icon-sm"
                          aria-label={t('periods.actionsFor', { range: range(period) })}
                        >
                          <EllipsisVerticalIcon />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="max-w-80 min-w-64">
                        {isCurrent && (
                          <DropdownMenuItem onSelect={() => open({ kind: 'expected', period })}>
                            <CalendarClockIcon />
                            {t('periods.actions.expected')}
                          </DropdownMenuItem>
                        )}
                        {isCurrent && (
                          <DropdownMenuItem
                            disabled={early !== null}
                            onSelect={() => open({ kind: 'early', period })}
                          >
                            <SkipForwardIcon />
                            {t('periods.actions.early')}
                          </DropdownMenuItem>
                        )}
                        {early && (
                          <p className="px-2 pb-1.5 pl-8 text-xs text-muted-foreground">
                            {early.reason === 'budgetEnds'
                              ? t('periods.unavailable.budgetEnds', {
                                  date: formatCalendarDate(early.endDateEntered),
                                })
                              : t('periods.unavailable.tooSoon', {
                                  date: formatCalendarDate(early.earliest),
                                })}
                          </p>
                        )}
                        {isCurrent && previous && (
                          <DropdownMenuItem
                            onSelect={() => open({ kind: 'reopen', period, previous })}
                          >
                            <HourglassIcon />
                            {t('periods.actions.notYet')}
                          </DropdownMenuItem>
                        )}
                        {previous && (
                          <DropdownMenuItem
                            disabled={moveStartEmpty}
                            onSelect={() => open({ kind: 'moveStart', period, previous })}
                          >
                            <CalendarClockIcon />
                            {t('periods.actions.moveStart')}
                          </DropdownMenuItem>
                        )}
                        {previous && moveStartEmpty && (
                          <p className="px-2 pb-1.5 pl-8 text-xs text-muted-foreground">
                            {t('periods.unavailable.moveStart')}
                          </p>
                        )}
                        {previous?.end_is_manual && (
                          <MoveScheduleItem
                            period={period}
                            onOpen={(start) =>
                              open({ kind: 'moveSchedule', period, previous, start })
                            }
                          />
                        )}
                        {isCurrent && period.end_is_manual && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onSelect={() => open({ kind: 'resetExpected', period })}
                            >
                              <RotateCcwIcon />
                              {t('periods.actions.resetExpected')}
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : (
                    // Keeps the progress link at the same place in every row.
                    <span className="size-7 shrink-0" aria-hidden />
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      )}
      {/* R-PERIOD-191: the newest periods first; older ones a page at a time, on request. */}
      {periods.hasOlder && (
        <Button
          variant="outline"
          className="self-center"
          disabled={periods.loadingOlder}
          onClick={() => void periods.loadOlder()}
          data-testid="periods-older"
        >
          {periods.loadingOlder
            ? t('common.loading')
            : t('periods.showOlder', { count: list.length })}
        </Button>
      )}

      <BoundaryDialog
        action={action}
        mutation={write}
        onClose={close}
        onChangedElsewhere={() => {
          close()
          setChangedElsewhere(true)
        }}
      />
    </div>
  )
}

/**
 * The current period the database gave must be in the list; if a read raced the period's
 * creation (another tab, or get_current_period creating it), read the list again once.
 */
function ListConsistency({
  list,
  current,
  refetch,
}: {
  list: PeriodSummary[]
  current: PeriodSummary | null
  refetch: () => void
}) {
  const missing = current !== null && !list.some((period) => period.id === current.id)
  useEffect(() => {
    if (missing) refetch()
  }, [missing, refetch])
  return null
}
