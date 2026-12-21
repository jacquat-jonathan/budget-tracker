import { useTranslation } from 'react-i18next'
import { budgetKeys } from '@/features/budgets/budget-keys'
import { unwrap, type PeriodSummary } from '@/features/budgets/budget-queries'
import { useAppMutation } from '@/hooks/use-app-mutation'
import { supabase } from '@/lib/supabase'

/**
 * Periods run from one salary to the day before the next; stored periods are facts and are
 * identified by their dates. The four boundary operations of the contract are offered as
 * what happened to a salary, each with a preview of the resulting dates and how to undo it:
 *
 * - "The next salary is expected on …" (and reset to the projection): set_expected_pay_date.
 * - "The salary arrived early": record_early_pay_date, the current period closes.
 * - "This period's salary has not arrived yet": reopen_previous_period, the latest period
 *   is merged into the previous one.
 * - "This period's salary actually arrived on …": move_period_start.
 *
 * The database applies the rules (a period is 7 to 92 days, dates in range); the client
 * only previews dates the user typed.
 */

export type Action =
  | { kind: 'expected'; period: PeriodSummary }
  | { kind: 'resetExpected'; period: PeriodSummary }
  /** `date`: proposed from the prompt after a pay-day correction (R-PERIOD-037). */
  | { kind: 'early'; period: PeriodSummary; date?: string }
  | { kind: 'reopen'; period: PeriodSummary; previous: PeriodSummary }
  | { kind: 'moveStart'; period: PeriodSummary; previous: PeriodSummary; date?: string }
  /** The boundary before `period` back to the schedule's day; clears the "set by hand" mark. */
  | { kind: 'moveSchedule'; period: PeriodSummary; previous: PeriodSummary; start: string }

interface BoundaryWrite {
  action: Action
  /** The date the user gave; null to reset (expected) or use the projection (reopen). */
  date: string | null
}

export function useBoundaryAction(budgetId: string) {
  const { t } = useTranslation()
  return useAppMutation<null, BoundaryWrite>({
    errorDisplay: 'inline',
    mutationFn: async ({ action, date }) => {
      const pay = date ? { p_pay_date: date } : {}
      // R-PERIOD-055 R-CONCURRENCY-100: every operation names the period the user was looking at, with
      // its revision; another member acting first, or a retry of a call that went through,
      // is refused (record_changed), never applied twice.
      const named = {
        p_budget_id: budgetId,
        p_period_id: action.period.id,
        p_expected_revision: action.period.revision,
      }
      if (action.kind === 'expected' || action.kind === 'resetExpected') {
        unwrap(await supabase.rpc('set_expected_pay_date', { ...named, ...pay }))
      } else if (action.kind === 'early') {
        unwrap(await supabase.rpc('record_early_pay_date', { ...named, p_pay_date: date ?? '' }))
      } else if (action.kind === 'reopen') {
        unwrap(await supabase.rpc('reopen_previous_period', { ...named, ...pay }))
      } else {
        unwrap(
          await supabase.rpc('move_period_start', {
            p_period_id: action.period.id,
            p_expected_revision: action.period.revision,
            // Without a date: back to the day the schedule gives (R-PERIOD-100).
            ...(action.kind === 'moveStart' && date ? { p_start_date: date } : {}),
          }),
        )
      }
      return null
    },
    success: (_data, { action }) =>
      action.kind === 'resetExpected' ? t('periods.resetDone') : t('periods.saved'),
    // A boundary operation can add, merge or change periods and the current one.
    invalidate: () => [budgetKeys.budget(budgetId)],
  })
}
