import AxeBuilder from '@axe-core/playwright'
import { expect, test as base, type Page } from '@playwright/test'
import { statementYear, yuhStatement } from './statement.ts'

/** A page that fails its test on any error the browser reports, a blocked resource included. */
const test = base.extend<{ page: Page }>({
  page: async ({ page }, provide) => {
    const problems: string[] = []
    page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`))
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(message.text())
    })
    await provide(page)
    expect(problems, 'errors in the browser console').toEqual([])
  },
})

const PASSWORD = 'e2e-password-1'

const swiss = (date: Date) =>
  [date.getDate(), date.getMonth() + 1, date.getFullYear()]
    .map((part) => String(part).padStart(2, '0'))
    .join('.')
const daysAgo = (days: number) => {
  const date = new Date()
  date.setDate(date.getDate() - days)
  return date
}

async function signUp(page: Page, name: string): Promise<string> {
  const email = `${name.toLowerCase()}.${crypto.randomUUID().slice(0, 8)}@e2e.test`
  await page.goto('/sign-up')
  await page.locator('[name=displayName]').fill(name)
  await page.locator('[name=email]').fill(email)
  await page.locator('[name=password]').fill(PASSWORD)
  await page.locator('form button[type=submit]').click()
  await expect(page.getByRole('heading', { name: `Welcome, ${name}` })).toBeVisible()
  return email
}

async function choose(page: Page, field: string, option: string) {
  await page.getByRole('combobox', { name: field, exact: true }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

/** A budget from the July before the statement, today about the middle of its period. */
async function createBudget(page: Page) {
  await page.getByLabel('Budget name').fill('Household')
  await page.getByLabel('Name', { exact: true }).fill('Salary')
  await page.getByLabel('Amount per month').fill('6000')
  await choose(page, 'Pay day', `Day ${Math.min(daysAgo(15).getDate(), 28)}`)
  await choose(page, 'First month', `July ${statementYear()}`)
  await page.getByRole('button', { name: 'Create budget' }).click()
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible()
}

async function open(page: Page, name: string) {
  await page.getByRole('navigation', { name: 'Menu' }).getByRole('link', { name }).click()
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
}

async function addCategory(page: Page, name: string, amount: string, fromTheStart = false) {
  await open(page, 'Budget')
  await page.getByRole('button', { name: 'Add category' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a category' })
  await dialog.getByLabel('Name', { exact: true }).fill(name)
  await dialog.getByRole('textbox', { name: 'Amount per month' }).fill(amount)
  if (fromTheStart) {
    await dialog.getByRole('combobox', { name: 'Planned from' }).click()
    await page.getByRole('option').last().click()
  }
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
}

async function addExpense(page: Page, amount: string, category: string, note: string) {
  await open(page, 'Transactions')
  await page.getByRole('button', { name: 'Add transaction' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Add a transaction' })
  await dialog.getByRole('textbox', { name: 'Amount' }).fill(amount)
  await dialog.getByRole('combobox', { name: 'Category' }).click()
  await page.getByRole('option', { name: category }).click()
  await dialog.getByRole('textbox', { name: 'Note (optional)' }).fill(note)
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toBeHidden()
}

test('signs up, plans, spends and closes a period', async ({ page }) => {
  const email = await signUp(page, 'Ana')
  await createBudget(page)
  await addCategory(page, 'Groceries', '800')
  await addExpense(page, '42.50', 'Groceries', 'Market')
  await expect(page.getByTestId('transaction-row')).toContainText(/Market.*42\.50|42\.50.*Market/s)

  await test.step('the dashboard counts it', async () => {
    await open(page, 'Dashboard')
    await expect(page.getByRole('main')).toContainText("CHF 5'957.50") // 6000.00 less 42.50
  })

  await test.step('the salary came today: a new period starts', async () => {
    await open(page, 'Periods')
    const periods = page.getByRole('list', { name: 'Periods' }).getByRole('listitem')
    const before = await periods.count()
    await page
      .getByRole('button', { name: /^Actions for the period/ })
      .first()
      .click()
    await page.getByRole('menuitem', { name: 'The salary arrived early' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox').fill(swiss(new Date()))
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog).toBeHidden()
    await expect(periods).toHaveCount(before + 1)
    await expect(periods.first()).toContainText(swiss(new Date()))
    await expect(periods.nth(1)).toContainText(swiss(daysAgo(1)))
  })

  await test.step('signs out and in again', async () => {
    await page.getByRole('button', { name: /Account menu/ }).click()
    await expect(page.getByText('Version 0.0.1')).toBeVisible()
    await page.getByRole('menuitem', { name: 'Sign out' }).click()
    await expect(page).toHaveURL(/sign-in/)
    await page.locator('[name=email]').fill(email)
    await page.locator('[name=password]').fill(PASSWORD)
    await page.locator('form button[type=submit]').click()
    // Back on the page they left.
    await expect(page.getByRole('heading', { name: 'Periods', level: 1 })).toBeVisible()
  })

  await test.step('switches to French, downloaded only now', async () => {
    await page.getByRole('button', { name: 'Language English' }).click()
    await page.getByRole('menuitemradio', { name: 'Français' }).click()
    await expect(page.getByRole('heading', { name: 'Périodes', level: 1 })).toBeVisible()
  })
})

test('imports a PDF statement and reviews it', async ({ page }) => {
  await signUp(page, 'Ben')
  await createBudget(page)
  await addCategory(page, 'Savings', '200', true)
  await open(page, 'Import')
  await page.getByTestId('pdf-input').setInputFiles({
    name: 'statement.pdf',
    mimeType: 'application/pdf',
    buffer: yuhStatement(statementYear()),
  })
  await expect(page.getByText(/The statement adds up/)).toBeVisible()
  await expect(page.getByText('4 expenses, CHF 180.28 out')).toBeVisible()
  await page.getByRole('button', { name: /^Import 4/ }).click()
  await expect(page.getByText('4 transactions imported')).toBeVisible()

  await test.step('one category for all of them, in one call', async () => {
    await page.getByRole('link', { name: 'Review the imported transactions' }).click()
    await expect(page.getByTestId('transaction-row')).toHaveCount(4)
    const bar = page.getByTestId('review-bulk')
    await bar.getByRole('checkbox', { name: 'Select all 4 shown' }).click()
    await bar.getByRole('combobox', { name: 'Category for the selected ones' }).click()
    await page.getByRole('option', { name: 'Savings' }).click()
    await bar.getByRole('button', { name: 'Set the category and confirm 4' }).click()
    await expect(page.getByTestId('review-bulk-outcome')).toHaveText('4 saved and confirmed.')
    await expect(page.getByTestId('transaction-row')).toHaveCount(0)
  })
})

const PAGES = [
  '/',
  '/budget',
  '/transactions',
  '/subscriptions',
  '/debts',
  '/periods',
  '/compare',
  '/money-flow',
  '/accounts',
  '/transfers',
  '/income',
  '/import',
  '/settings',
]

for (const colorScheme of ['light', 'dark'] as const) {
  test(`no page has an accessibility error axe can find (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await signUp(page, 'Cleo')
    await createBudget(page)
    await addCategory(page, 'Groceries', '800')
    await addExpense(page, '42.50', 'Groceries', 'Market')
    for (const path of PAGES) {
      await test.step(path, async () => {
        await page.goto(path)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await page.waitForLoadState('networkidle')
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze()
        expect(
          violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
          path,
        ).toEqual([])
      })
    }
  })
}
