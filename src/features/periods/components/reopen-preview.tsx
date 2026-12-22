import { useTranslation } from 'react-i18next'
import { PreviewLoadFailed } from '@/components/preview-state'
import { LoadingState } from '@/components/states'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useErrorMessage } from '@/hooks/use-app-mutation'
import { previewLoadFailed } from '@/lib/preview'
import { useReopenPreview } from '@/features/periods/boundary-previews'

const KNOWN_KINDS = ['income', 'category', 'subscription', 'debt', 'account', 'transfer'] as const

const KNOWN_CHANGES = [
  'added',
  'ended',
  'removed',
  'terms_changed',
  'made_primary',
  'interest_removed',
  'transaction_removed',
  'transaction_created',
  'transaction_moved',
  'mark_unplanned',
  'mark_planned_again',
] as const

/** A category's changes have their own words (its expectation, "in use" rather than "count"). */
const CATEGORY_CHANGES = ['added', 'ended', 'removed', 'terms_changed'] as const

export function ReopenPreview({ preview }: { preview: ReturnType<typeof useReopenPreview> }) {
  const { t } = useTranslation()
  const errorMessage = useErrorMessage()
  // R-APP-440: a preview that failed to load offers to try again; a refusal is the answer.
  if (previewLoadFailed(preview)) {
    return (
      <PreviewLoadFailed
        error={preview.error}
        fetching={preview.isFetching}
        onRetry={() => void preview.refetch()}
      />
    )
  }
  if (preview.isError) {
    return (
      <Alert variant="destructive" data-testid="reopen-preview-refused">
        <AlertDescription>
          <p>{errorMessage(preview.error)}</p>
          <p>{t('periods.reopen.required')}</p>
        </AlertDescription>
      </Alert>
    )
  }
  if (preview.data === undefined) return <LoadingState rows={1} />
  if (preview.data.length === 0) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="reopen-preview">
        {t('periods.reopen.nothing')}
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-2 text-sm" data-testid="reopen-preview">
      <p className="font-medium">{t('periods.reopen.title')}</p>
      <ul className="flex list-disc flex-col gap-1 pl-5">
        {preview.data.map((item, index) => {
          // R-PERIOD-193: at most 1000 rows; the last says how many more are not listed.
          if (item.record_kind === 'more') {
            return (
              <li key="more" data-testid="reopen-more">
                {t('periods.reopen.more', { count: Number(item.record_name) || 0 })}
              </li>
            )
          }
          // Later steps add kinds and changes: unknown ones get a generic sentence.
          const kind = (KNOWN_KINDS as readonly string[]).includes(item.record_kind)
            ? t(`periods.reopen.kinds.${item.record_kind as (typeof KNOWN_KINDS)[number]}`, {
                name: item.record_name,
              })
            : t('periods.reopen.kinds.other', { name: item.record_name })
          const change =
            item.record_kind === 'category' &&
            (CATEGORY_CHANGES as readonly string[]).includes(item.change)
              ? t(
                  `periods.reopen.categoryChanges.${item.change as (typeof CATEGORY_CHANGES)[number]}`,
                )
              : (item.record_kind === 'subscription' || item.record_kind === 'debt') &&
                  item.change === 'removed'
                ? // Kept without being in force when it has charges, payments or adjustments.
                  t(`periods.reopen.removedKept.${item.record_kind}`)
                : (KNOWN_CHANGES as readonly string[]).includes(item.change)
                  ? t(`periods.reopen.changes.${item.change as (typeof KNOWN_CHANGES)[number]}`)
                  : t('periods.reopen.changes.other')
          return (
            // A transfer has one row per occurrence the reopen affects: same record, same change.
            <li key={`${item.record_kind}-${item.record_id}-${item.change}-${index}`}>
              {t('periods.reopen.item', { kind, change })}
              {item.replaces_previous && item.change !== 'removed'
                ? ` ${t('periods.reopen.replaces')}`
                : ''}
            </li>
          )
        })}
      </ul>
      {/* R-ACCOUNT-561: the reopened stretch follows the terms in force now (Q-355). */}
      <p className="text-muted-foreground" data-testid="reopen-todays-terms">
        {t('periods.reopen.todaysTerms')}
      </p>
      <p className="text-muted-foreground">{t('periods.reopen.datesOnly')}</p>
    </div>
  )
}
