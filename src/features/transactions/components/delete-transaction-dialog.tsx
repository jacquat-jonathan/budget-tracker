import { useTranslation } from 'react-i18next'
import { ChangedElsewhere, GoneElsewhere, SaveError } from '@/components/changed-elsewhere'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { useDeleteTransaction } from '@/features/transactions/transaction-mutations'
import { type Transaction } from '@/features/transactions/transaction-queries'
import { useErrorMessage } from '@/hooks/use-app-mutation'
import { useRecord } from '@/features/budgets/record-queries'
import { useRecordViews } from '@/features/budgets/record-views'
import { useEditBase } from '@/hooks/use-edit-base'
import { formatCalendarDate } from '@/lib/date'
import { formatMoney } from '@/lib/money'

export function DeleteTransactionDialog({
  budgetId,
  transaction,
  onClose,
}: {
  budgetId: string
  transaction: Transaction | null
  onClose: () => void
}) {
  return (
    <AlertDialog
      open={transaction !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <AlertDialogContent>
        {transaction && (
          <DeleteTransactionBody budgetId={budgetId} transaction={transaction} onClose={onClose} />
        )}
      </AlertDialogContent>
    </AlertDialog>
  )
}

function DeleteTransactionBody({
  budgetId,
  transaction: opened,
  onClose,
}: {
  budgetId: string
  transaction: Transaction
  onClose: () => void
}) {
  const { t } = useTranslation()
  const errorMessage = useErrorMessage({ debt_ended: 'debts.endedErrors.frozenPayment' })
  const views = useRecordViews()
  const live = useRecord('transaction_list', budgetId, opened.id)
  const removal = useEditBase(opened, live, views.transaction)
  const transaction = live ?? removal.base ?? opened
  const blocked = removal.changed || removal.gone
  const remove = useDeleteTransaction(budgetId)
  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>{t('transactions.deleteTitle')}</AlertDialogTitle>
        <AlertDialogDescription>
          {t('transactions.deleteDescription', {
            amount: formatMoney(transaction.amount),
            date: formatCalendarDate(transaction.date),
          })}
          {/* R-ACCOUNT-240: deleting a transfer's transaction says the transfer did not happen. */}
          {transaction.transfer_id && (
            <span className="mt-2 block" data-testid="delete-transfer-note">
              {t('transfers.transaction.deleteNote', { name: transaction.transfer_name ?? '' })}
            </span>
          )}
        </AlertDialogDescription>
      </AlertDialogHeader>
      {removal.gone && <GoneElsewhere />}
      {removal.changed && (
        <ChangedElsewhere
          kind="remove"
          changes={removal.theirs}
          onKeepMine={() => {
            removal.adopt()
            remove.reset()
          }}
        />
      )}
      <SaveError error={remove.error} hidden={blocked} message={errorMessage} />
      <AlertDialogFooter>
        <AlertDialogCancel disabled={remove.isPending}>{t('common.cancel')}</AlertDialogCancel>
        <Button
          variant="destructive"
          disabled={remove.isPending || blocked}
          onClick={() =>
            remove.mutate(
              { transaction, revision: (removal.base ?? transaction).revision },
              { onSuccess: onClose },
            )
          }
        >
          {remove.isPending ? t('common.saving') : t('transactions.delete')}
        </Button>
      </AlertDialogFooter>
    </>
  )
}
