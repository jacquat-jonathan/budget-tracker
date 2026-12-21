import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { routes } from '@/app/routes'
import { budgetRow, categoriesDb, categoryRow, transactionRow } from '@/test/budget-fixtures'
import { rpcError, type MockDb } from '@/test/mock-db'
import { renderRoutes } from '@/test/render'
import { createSupabaseMock, fakeSession } from '@/test/supabase-mock'
import { warmPages } from '@/test/warm'

const mock = vi.hoisted(() => ({ current: null as ReturnType<typeof createSupabaseMock> | null }))

vi.mock('@/lib/supabase', () => ({
  get supabase() {
    return mock.current?.client
  },
}))

beforeAll(() => warmPages('transactions'))

const BATCH = 'aaaaaaaa-0000-4000-8000-000000000001'
const TO_CATEGORISE = 'cat-to-categorise'

/**
 * Four imports waiting in "to categorise" (Shop 1 to Shop 4, newest first), and
 * update_transaction answering as the database: the revision checked, the category set, the
 * row out of "to categorise", the revision raised.
 */
function reviewDb(): MockDb {
  const db = categoriesDb()
  db.tables.my_budgets = [budgetRow({ to_review: 4, to_categorise_category_id: TO_CATEGORISE })]
  db.tables.category_overview.push(
    categoryRow({
      id: TO_CATEGORISE,
      name: 'To categorise',
      sort_order: 9,
      amount: 0,
      monthly_amount: 0,
      is_to_categorise: true,
      has_transactions: true,
    }),
  )
  db.tables.transaction_list = [1, 2, 3, 4].map((n) =>
    transactionRow({
      id: `imp-${n}`,
      date: `2026-11-0${10 - n}`,
      created_at: `2026-11-0${10 - n}T10:00:00+00:00`,
      amount: 1_000 * n,
      description: `Shop ${n}`,
      category_id: TO_CATEGORISE,
      category_name: 'To categorise',
      in_to_categorise: true,
      review_state: 'to_review',
      import_batch_id: BATCH,
      import_source: 'csv',
    }),
  )
  db.rpc.update_transaction.mockImplementation((args) => {
    const row = db.tables.transaction_list.find((item) => item.id === args.p_transaction_id)
    if (!row) rpcError('transaction_not_found')
    if (row.revision !== args.p_expected_revision) rpcError('record_changed')
    const category = db.tables.category_overview.find((item) => item.id === args.p_category_id)
    if (!category) rpcError('category_not_found')
    Object.assign(row, {
      category_id: category.id,
      category_name: category.name,
      in_to_categorise: category.is_to_categorise,
      revision: row.revision + 1,
    })
    return [{ ...row }]
  })
  return db
}

function open(db: MockDb) {
  mock.current = createSupabaseMock(fakeSession(), db)
  return renderRoutes(routes, '/transactions?period=all&review=1')
}

function rowOf(name: string): HTMLElement {
  const row = screen
    .getAllByTestId('transaction-row')
    .find((item) => item.textContent.includes(name))
  if (!row) throw new Error(`no row ${name}`)
  return row
}

describe('a category on the review row itself [R-IMPORT-530]', () => {
  it('one choice saves the category and confirms the row, with the existing calls', async () => {
    const db = reviewDb()
    open(db)
    await screen.findAllByTestId('transaction-row')
    const picker = within(rowOf('Shop 2')).getByRole('combobox', {
      name: /^Category for Shop 2, CHF.20.00, 08.11.2026/,
    })
    expect(picker).toHaveTextContent('Choose a category')
    await userEvent.click(picker)
    await userEvent.click(await screen.findByRole('option', { name: 'Groceries' }))
    await waitFor(() => {
      expect(db.rpc.confirm_import).toHaveBeenCalledWith({
        p_transaction_id: 'imp-2',
        p_expected_revision: 2,
      })
    })
    // Every field as it was, the category chosen.
    expect(db.rpc.update_transaction).toHaveBeenCalledWith({
      p_transaction_id: 'imp-2',
      p_expected_revision: 1,
      p_kind: 'expense',
      p_amount: 2_000,
      p_date: '2026-11-08',
      p_category_id: 'cat-groceries',
      p_description: 'Shop 2',
    })
    expect(await screen.findByText('Category saved and transaction confirmed.')).toBeInTheDocument()
    expect(db.tables.transaction_list.find((row) => row.id === 'imp-2')?.review_state).toBe(
      'confirmed',
    )
  })
})

/** Selects the rows, chooses Rent and applies; answers the bar. */
async function giveRent(select: 'all' | string[]) {
  await screen.findAllByTestId('transaction-row')
  const bar = screen.getByTestId('review-bulk')
  if (select === 'all') {
    await userEvent.click(within(bar).getByRole('checkbox', { name: 'Select all 4 shown' }))
  } else {
    for (const name of select) await userEvent.click(within(rowOf(name)).getByRole('checkbox'))
  }
  const count = select === 'all' ? 4 : select.length
  expect(within(bar).getByTestId('review-selected-count')).toHaveTextContent(`${count} selected`)
  const apply = within(bar).getByRole('button', { name: `Set the category and confirm ${count}` })
  expect(apply).toBeDisabled()
  await userEvent.click(
    within(bar).getByRole('combobox', { name: 'Category for the selected ones' }),
  )
  await userEvent.click(await screen.findByRole('option', { name: 'Rent' }))
  await userEvent.click(apply)
  return bar
}

describe('one category for several review rows, all or nothing [R-IMPORT-536]', () => {
  it('saves and confirms the selected rows in one call', async () => {
    const db = reviewDb()
    open(db)
    const bar = await giveRent(['Shop 1', 'Shop 3'])
    expect(await within(bar).findByTestId('review-bulk-outcome')).toHaveTextContent(
      '2 saved and confirmed.',
    )
    // A toast too: the list (and the bar) can go once every row is done.
    expect(document.querySelector('[data-sonner-toast]')).toHaveTextContent(
      '2 saved and confirmed.',
    )
    expect(db.rpc.categorise_imports).toHaveBeenCalledTimes(1)
    expect(db.rpc.categorise_imports).toHaveBeenCalledWith(
      expect.objectContaining({
        p_category_id: 'cat-rent',
        p_transaction_ids: ['imp-1', 'imp-3'],
        p_expected_revisions: [1, 1],
      }),
    )
    expect(db.rpc.update_transaction).not.toHaveBeenCalled()
  })

  it('keeps saying what it did once every row is done and the list is empty', async () => {
    const db = reviewDb()
    open(db)
    await giveRent('all')
    await waitFor(() => expect(screen.queryAllByTestId('transaction-row')).toHaveLength(0))
    expect(screen.getByTestId('review-bulk-outcome')).toHaveTextContent('4 saved and confirmed.')
  })

  it('says none was saved, names the refused row and keeps the selection', async () => {
    const db = reviewDb()
    db.rpc.categorise_imports.mockImplementation(() =>
      rpcError('category_not_in_force', 'P0001', { transaction_id: 'imp-2' }),
    )
    open(db)
    const bar = await giveRent('all')
    const outcome = await within(bar).findByTestId('review-bulk-outcome')
    expect(outcome).toHaveTextContent('None of the 4 was saved')
    expect(outcome).toHaveTextContent(/“Shop 2, CHF.20.00, 08.11.2026” was refused:/)
    expect(within(bar).getByTestId('review-selected-count')).toHaveTextContent('4 selected')
    expect(screen.getAllByTestId('transaction-row')).toHaveLength(4)
  })

  it('does not claim that nothing was saved when the answer is lost', async () => {
    const db = reviewDb()
    db.rpc.categorise_imports.mockImplementation(() => rpcError('TypeError: Failed to fetch', ''))
    open(db)
    const bar = await giveRent(['Shop 1'])
    const outcome = await within(bar).findByTestId('review-bulk-outcome')
    expect(outcome).toHaveTextContent('No answer: they may have been saved')
    expect(outcome).not.toHaveTextContent('Not saved')
  })
})
