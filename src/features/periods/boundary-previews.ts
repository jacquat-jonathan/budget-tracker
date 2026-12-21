import { useQuery } from '@tanstack/react-query'
import { budgetKeys } from '@/features/budgets/budget-keys'
import { unwrap } from '@/features/budgets/budget-queries'
import type { Database } from '@/lib/database.types'
import { supabase } from '@/lib/supabase'
import { previewRetry } from '@/lib/preview'

type PayDatePreview =
  Database['public']['Functions']['preview_record_early_pay_date']['Returns'][number]

/**
 * What recording an early salary, or setting (or resetting) the expected next pay date, does
 * to the planned transfers: preview_record_early_pay_date / preview_set_expected_pay_date run
 * the write on the current period and roll it back (D-613). `payDate` undefined: nothing to ask
 * yet (no valid date typed); null: the reset to the projection.
 */
export function usePayDateTransfersPreview(
  budgetId: string,
  kind: 'early' | 'expected',
  payDate: string | null | undefined,
) {
  return useQuery({
    queryKey: [...budgetKeys.budget(budgetId), 'pay-date-transfers-preview', kind, payDate ?? ''],
    enabled: payDate !== undefined,
    staleTime: 0,
    retry: previewRetry,
    queryFn: async (): Promise<PayDatePreview | null> => {
      const args = { p_budget_id: budgetId, ...(payDate ? { p_pay_date: payDate } : {}) }
      const rows =
        kind === 'early'
          ? unwrap(
              await supabase.rpc('preview_record_early_pay_date', {
                ...args,
                p_pay_date: payDate ?? '',
              }),
            )
          : unwrap(await supabase.rpc('preview_set_expected_pay_date', args))
      return rows[0] ?? null
    },
  })
}

type ReopenChange = Database['public']['Functions']['preview_reopen']['Returns'][number]

/** R-PERIOD-053: what reopening would move, from preview_reopen, before it is confirmed. */
export function useReopenPreview(budgetId: string, enabled: boolean, payDate: string | null) {
  return useQuery({
    queryKey: [...budgetKeys.budget(budgetId), 'preview-reopen', payDate ?? ''] as const,
    enabled,
    staleTime: 0,
    retry: previewRetry,
    queryFn: async (): Promise<ReopenChange[]> =>
      unwrap(
        await supabase.rpc('preview_reopen', {
          p_budget_id: budgetId,
          ...(payDate ? { p_pay_date: payDate } : {}),
        }),
      ),
  })
}
