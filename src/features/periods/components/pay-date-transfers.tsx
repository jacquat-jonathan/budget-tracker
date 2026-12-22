import { useTranslation } from 'react-i18next'
import { PreviewLoadFailed } from '@/components/preview-state'
import { LoadingState } from '@/components/states'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { TransferCounts } from '@/features/transfers/components/transfer-counts'
import { useErrorMessage } from '@/hooks/use-app-mutation'
import { dbErrorKey } from '@/lib/db-errors'
import { previewLoadFailed } from '@/lib/preview'
import { usePayDateTransfersPreview } from '@/features/periods/boundary-previews'

/**
 * The preview's answer in words: what it does to the transfers' transactions and ticks, or the
 * reason the write would be refused (the save then stays disabled); a preview that failed to
 * load offers to try again, a named error is said.
 */
export function PayDateTransfers({
  preview,
}: {
  preview: ReturnType<typeof usePayDateTransfersPreview>
}) {
  const { t } = useTranslation()
  const errorMessage = useErrorMessage()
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
      <Alert variant="destructive" data-testid="pay-date-preview-error">
        <AlertDescription>{errorMessage(preview.error)}</AlertDescription>
      </Alert>
    )
  }
  const answer = preview.data
  if (answer === undefined) return <LoadingState rows={1} />
  if (answer === null) return null
  if (!answer.accepted) {
    return (
      <Alert variant="destructive" data-testid="pay-date-refused">
        <AlertDescription>
          {t('periods.refused', {
            reason: t(dbErrorKey({ code: 'P0001', message: answer.refusal })),
          })}
        </AlertDescription>
      </Alert>
    )
  }
  return (
    <TransferCounts
      removed={answer.transfer_transactions_removed}
      created={answer.transfer_transactions_created}
      unplanned={answer.transfer_marks_unplanned}
      moved={answer.transfer_transactions_moved}
    />
  )
}
