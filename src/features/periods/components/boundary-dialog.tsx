import { zodResolver } from '@hookform/resolvers/zod'
import { CalendarRangeIcon } from 'lucide-react'
import { useState } from 'react'
import { flushSync } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { useForm, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { CalendarDateField } from '@/components/form/calendar-date-field'
import { PreviewLoadFailed } from '@/components/preview-state'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { FieldGroup } from '@/components/ui/field'
import { budgetKeys } from '@/features/budgets/budget-keys'
import { unwrap } from '@/features/budgets/budget-queries'
import { useCurrentBudget } from '@/features/budgets/current-budget-context'
import {
  earlyRange,
  inRange,
  moveStartRange,
  type DateRange,
} from '@/features/periods/boundary-ranges'
import { nextSalary } from '@/features/periods/next-salary'
import { TransferCounts } from '@/features/transfers/components/transfer-counts'
import { useErrorMessage } from '@/hooks/use-app-mutation'
import { isRecordChanged } from '@/hooks/use-edit-base'
import { dbErrorCode, dbErrorKey } from '@/lib/db-errors'
import { addDays, formatCalendarDate, isCalendarDate } from '@/lib/date'
import { calendarDateSchema, optionalCalendarDateSchema } from '@/lib/form-schemas'
import { supabase } from '@/lib/supabase'
import { previewHolds, previewLoadFailed, previewRetry } from '@/lib/preview'
import { type Action, useBoundaryAction } from '@/features/periods/boundary-action'
import { usePayDateTransfersPreview, useReopenPreview } from '@/features/periods/boundary-previews'
import { PayDateTransfers } from '@/features/periods/components/pay-date-transfers'
import { ReopenPreview } from '@/features/periods/components/reopen-preview'

const requiredDate = z.object({ date: calendarDateSchema })

const optionalDate = z.object({ date: optionalCalendarDateSchema })

type DateInput = z.input<typeof optionalDate>

type DateValues = z.output<typeof optionalDate>

export function BoundaryDialog({
  action,
  mutation,
  onClose,
  onChangedElsewhere,
}: {
  action: Action | null
  mutation: ReturnType<typeof useBoundaryAction>
  onClose: () => void
  onChangedElsewhere: () => void
}) {
  const { t } = useTranslation()
  return (
    <Dialog
      open={action !== null}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose()
      }}
    >
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-md">
        {action && (
          <>
            <DialogHeader>
              <DialogTitle className="pr-8">
                {t(`periods.dialogs.${action.kind}.title`)}
              </DialogTitle>
              <DialogDescription>
                {t(`periods.dialogs.${action.kind}.description`)}
              </DialogDescription>
            </DialogHeader>
            <BoundaryForm
              action={action}
              mutation={mutation}
              onClose={onClose}
              onChangedElsewhere={onChangedElsewhere}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function BoundaryForm({
  action,
  mutation,
  onClose,
  onChangedElsewhere,
}: {
  action: Action
  mutation: ReturnType<typeof useBoundaryAction>
  onClose: () => void
  onChangedElsewhere: () => void
}) {
  const { t } = useTranslation()
  const errorMessage = useErrorMessage()
  const { period } = action
  const today = period.today ?? period.end_date
  const fmt = formatCalendarDate
  // Reset takes no date; every other action needs one.
  const hasField = action.kind !== 'resetExpected' && action.kind !== 'moveSchedule'

  const { budget } = useCurrentBudget()
  // R-PERIOD-530: a reopen names the day the salary is now expected, offered as the next pay
  // day the app announces (never left to the database's projection, a month later).
  const announced = nextSalary(period, budget.end_date_entered)
  // R-PERIOD-054: the dates the database can accept, for "arrived early" and "moved start".
  const range: DateRange | null =
    action.kind === 'early'
      ? earlyRange(period, budget.end_date_entered)
      : action.kind === 'moveStart'
        ? moveStartRange(period, action.previous, budget.end_date_entered)
        : null
  const defaultDate =
    action.kind === 'expected'
      ? addDays(period.end_date, 1)
      : action.kind === 'early'
        ? (action.date ?? range?.max ?? today)
        : action.kind === 'moveStart'
          ? (action.date ?? period.start_date)
          : action.kind === 'reopen' && announced.kind === 'expected'
            ? announced.date
            : ''
  const form = useForm<DateInput, unknown, DateValues>({
    resolver: zodResolver(hasField ? requiredDate : optionalDate),
    defaultValues: { date: defaultDate },
  })
  const date = useWatch({ control: form.control, name: 'date' })
  const typed = isCalendarDate(date)
  const outsideRange = typed && range !== null && !inRange(date, range) ? range : null
  const outside = outsideRange !== null
  const valid = typed && !outside
  const budgetId = budget.id
  const [saving, setSaving] = useState(false)
  // R-ACCOUNT-313: the preview describes the reopen with the pay date the member chose.
  const reopenPreview = useReopenPreview(
    budgetId,
    // The write invalidates the budget's queries before the mutation reads as a success, and
    // the period it previewed is gone by then: nothing is asked from the press on.
    action.kind === 'reopen' && !saving && !mutation.isSuccess,
    action.kind === 'reopen' && valid ? date : null,
  )
  // R-DEBT-340: a start on or before the opening of a debt with interest in this period is
  // refused (D-467); the preview says so before the member confirms.
  const moveTo =
    action.kind === 'moveSchedule'
      ? action.start
      : action.kind === 'moveStart' && valid
        ? date
        : null
  // R-ACCOUNT-560: an early salary or an expected date shows what it does to the transfers.
  const payDate =
    action.kind === 'resetExpected'
      ? null
      : (action.kind === 'early' || action.kind === 'expected') && valid
        ? date
        : undefined
  const payPreview = usePayDateTransfersPreview(
    budgetId,
    action.kind === 'early' ? 'early' : 'expected',
    mutation.isSuccess ? undefined : payDate,
  )
  const movePreview = useQuery({
    queryKey: [...budgetKeys.budget(budgetId), 'move-preview', period.id, moveTo ?? ''] as const,
    enabled: moveTo !== null,
    staleTime: 0,
    retry: previewRetry,
    queryFn: async () =>
      unwrap(
        await supabase.rpc('preview_move_period_start', {
          p_period_id: period.id,
          ...(action.kind === 'moveStart' && moveTo ? { p_start_date: moveTo } : {}),
        }),
      )[0] ?? null,
  })

  /** The resulting dates, worded from the user's point of view, and how to undo. */
  const preview: { result: string | null; undo: string } = (() => {
    switch (action.kind) {
      case 'expected':
        return {
          result: valid
            ? t('periods.preview.expected', { end: fmt(addDays(date, -1)), date: fmt(date) })
            : null,
          undo: t('periods.undo.expected'),
        }
      case 'resetExpected':
        return { result: t('periods.preview.resetExpected'), undo: t('periods.undo.resetExpected') }
      case 'early':
        return {
          result: valid
            ? t('periods.preview.early', { end: fmt(addDays(date, -1)), start: fmt(date) })
            : null,
          undo: t('periods.undo.early'),
        }
      case 'reopen':
        return {
          result: valid
            ? t('periods.preview.reopenUntil', {
                start: fmt(action.previous.start_date),
                end: fmt(addDays(date, -1)),
                date: fmt(date),
              })
            : null,
          undo: t('periods.undo.reopen', { date: fmt(period.start_date) }),
        }
      case 'moveStart':
        return {
          result: valid
            ? t('periods.preview.moveStart', { end: fmt(addDays(date, -1)), start: fmt(date) })
            : null,
          undo: t('periods.undo.moveStart', { date: fmt(period.start_date) }),
        }
      case 'moveSchedule':
        return {
          result: t('periods.preview.moveScheduleTo', {
            start: fmt(action.start),
            end: fmt(addDays(action.start, -1)),
          }),
          undo: t('periods.undo.moveStart', { date: fmt(period.start_date) }),
        }
    }
  })()

  const onSubmit = form.handleSubmit((values) => {
    // Rendered before the write is sent, so its invalidation finds no preview to ask again.
    flushSync(() => setSaving(true))
    return mutation
      .mutateAsync({ action, date: hasField ? values.date : null }, { onSuccess: onClose })
      .catch((error: unknown) => {
        setSaving(false)
        if (isRecordChanged(error)) onChangedElsewhere()
      })
  })

  return (
    <form onSubmit={(event) => void onSubmit(event)} noValidate>
      <FieldGroup>
        {mutation.isError && (
          <Alert variant="destructive">
            <AlertDescription>
              {/* This action has no date field: its own words for a date that does not work. */}
              {action.kind === 'moveSchedule' && dbErrorCode(mutation.error) === 'invalid_boundary'
                ? t('periods.moveScheduleRefused')
                : errorMessage(mutation.error)}
            </AlertDescription>
          </Alert>
        )}
        <p className="text-sm">
          {t('periods.thisPeriod', { start: fmt(period.start_date), end: fmt(period.end_date) })}
        </p>
        {hasField && (
          <CalendarDateField
            control={form.control}
            name="date"
            label={t(`periods.dialogs.${action.kind}.field`)}
            autoFocus
            description={
              range
                ? t('periods.range.between', { min: fmt(range.min), max: fmt(range.max) })
                : t(`periods.dialogs.${action.kind}.range`, { today: fmt(today) })
            }
          />
        )}
        {outsideRange && (
          <Alert data-testid="boundary-outside">
            <AlertDescription>
              {t('periods.range.outside', {
                min: fmt(outsideRange.min),
                max: fmt(outsideRange.max),
              })}
            </AlertDescription>
          </Alert>
        )}
        {action.kind === 'reopen' && <ReopenPreview preview={reopenPreview} />}
        {moveTo !== null && previewLoadFailed(movePreview) && (
          <PreviewLoadFailed
            error={movePreview.error}
            fetching={movePreview.isFetching}
            onRetry={() => void movePreview.refetch()}
          />
        )}
        {moveTo !== null && movePreview.isError && !previewLoadFailed(movePreview) && (
          // A named error (catching_up, period_not_found) is said, never a silent Save.
          <Alert variant="destructive" data-testid="move-preview-error">
            <AlertDescription>{errorMessage(movePreview.error)}</AlertDescription>
          </Alert>
        )}
        {movePreview.data?.accepted === false &&
          movePreview.data.refusal !== 'already_on_schedule' && (
            <Alert variant="destructive" data-testid="move-refused">
              <AlertDescription>
                {movePreview.data.refusal === 'invalid_boundary'
                  ? t('periods.moveScheduleRefused')
                  : t(dbErrorKey({ code: 'P0001', message: movePreview.data.refusal }))}
              </AlertDescription>
            </Alert>
          )}
        {action.kind === 'moveStart' &&
          moveTo !== null &&
          movePreview.data?.refusal === 'already_on_schedule' && (
            // R-ACCOUNT-426: a move to the start the period already has changes nothing.
            <Alert data-testid="move-no-change">
              <AlertDescription>
                {t('periods.moveNoChange', { date: fmt(moveTo) })}
              </AlertDescription>
            </Alert>
          )}
        {movePreview.data?.accepted === true && (
          <TransferCounts
            removed={movePreview.data.transfer_transactions_removed}
            created={movePreview.data.transfer_transactions_created}
            unplanned={movePreview.data.transfer_marks_unplanned}
            moved={movePreview.data.transfer_transactions_moved}
            startMoved
          />
        )}
        {payDate !== undefined && <PayDateTransfers preview={payPreview} />}
        {preview.result && (
          <Alert data-testid="boundary-preview">
            <CalendarRangeIcon aria-hidden />
            <AlertDescription>
              <p>{preview.result}</p>
              {/* A move to the start it already has changes nothing: there is nothing to undo. */}
              {movePreview.data?.refusal !== 'already_on_schedule' && (
                <p className="text-muted-foreground">{preview.undo}</p>
              )}
            </AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            disabled={
              mutation.isPending ||
              outside ||
              // R-PERIOD-053: a reopen is confirmed only with its list in front of the user.
              (action.kind === 'reopen' && previewHolds(reopenPreview)) ||
              // R-ACCOUNT-309: a move is confirmed only with its preview, never while refused.
              (moveTo !== null &&
                (previewHolds(movePreview) || movePreview.data?.accepted !== true)) ||
              // An early salary or an expected date waits for its preview of the transfers.
              (payDate !== undefined &&
                (previewHolds(payPreview) || payPreview.data?.accepted !== true))
            }
          >
            {mutation.isPending
              ? t('common.saving')
              : action.kind === 'resetExpected'
                ? t('periods.reset')
                : action.kind === 'moveSchedule'
                  ? t('periods.moveBack')
                  : t('common.save')}
          </Button>
        </DialogFooter>
      </FieldGroup>
    </form>
  )
}
