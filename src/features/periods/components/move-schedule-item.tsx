import { RotateCcwIcon } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { budgetKeys } from '@/features/budgets/budget-keys'
import { unwrap, type PeriodSummary } from '@/features/budgets/budget-queries'
import { dbErrorKey } from '@/lib/db-errors'
import { formatCalendarDate } from '@/lib/date'
import { supabase } from '@/lib/supabase'

/**
 * "Back to the schedule", as preview_move_period_start answers for this period: offered with
 * the start the schedule gives when the move would be accepted, its refusal in words when not,
 * nothing when the period already starts there. Asked when the menu opens.
 */
// R-PERIOD-151: offered only when the database would accept it, with the date it would give.
export function MoveScheduleItem({
  period,
  onOpen,
}: {
  period: PeriodSummary
  onOpen: (start: string) => void
}) {
  const { t } = useTranslation()
  const preview = useQuery({
    queryKey: [...budgetKeys.budget(period.budget_id), 'move-schedule', period.id] as const,
    staleTime: 0,
    queryFn: async () =>
      unwrap(await supabase.rpc('preview_move_period_start', { p_period_id: period.id }))[0] ??
      null,
  })
  const answer = preview.data
  if (answer?.refusal === 'already_on_schedule') return null
  const refusal =
    answer && !answer.accepted
      ? answer.refusal === 'invalid_boundary'
        ? t('periods.moveScheduleRefused')
        : t(dbErrorKey({ code: 'P0001', message: answer.refusal }))
      : null
  return (
    <>
      <DropdownMenuItem
        disabled={!answer?.accepted}
        onSelect={() => {
          if (answer?.accepted) onOpen(answer.scheduled_start)
        }}
        data-testid="move-schedule"
      >
        <RotateCcwIcon />
        {answer?.accepted
          ? t('periods.actions.moveScheduleTo', {
              date: formatCalendarDate(answer.scheduled_start),
            })
          : t('periods.actions.moveSchedule')}
      </DropdownMenuItem>
      {(preview.isPending || refusal || preview.isError) && (
        <p className="max-w-72 px-2 pb-1.5 pl-8 text-xs text-muted-foreground">
          {preview.isPending
            ? t('common.loading')
            : preview.isError
              ? t(dbErrorKey(preview.error))
              : refusal}
        </p>
      )}
    </>
  )
}
