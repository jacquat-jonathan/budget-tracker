import { PageLoadError } from '@/app/lazy-page'
import { errorReport, redact, reportError } from '@/lib/error-report'
import { OfflineError } from '@/lib/online'

const mock = vi.hoisted(() => {
  const signedIn: { session: object | null } = { session: { user: {} } }
  return Object.assign(signedIn, {
    rpc: vi.fn(() => Promise.resolve({ data: true, error: null })),
  })
})
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getSession: () => Promise.resolve({ data: { session: mock.session } }) },
    rpc: mock.rpc,
  },
}))

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('what an error report says [R-APP-542]', () => {
  it('never carries what the message quotes: amounts, names, addresses', () => {
    expect(redact('Cannot format 1250.50 of "Coop Bern" for a@b.ch at https://x.ch/?q=1')).toBe(
      'Cannot format #.# of "…" for <email> at <url>',
    )
    expect(redact('Unexpected token in «Loyer 1’900»')).toBe('Unexpected token in "…"')
  })

  it('names the page without its ids, and keeps only code locations of the stack', () => {
    const error = new TypeError('x is undefined')
    error.stack =
      'TypeError: Coop 12.50\n    at format (https://budget.ch/assets/money-A1.js:10:22)\n    at https://budget.ch/assets/app-B2.js:1:5\nsave@https://budget.ch/assets/c.js:3:4'
    expect(errorReport(error, '/debts/11111111-2222-4333-8444-555555555555', 'abc')).toEqual({
      p_release: 'abc',
      p_page: '/debts/:id',
      p_name: 'TypeError',
      p_message: 'x is undefined',
      p_stack: 'format money-A1.js:10:22\napp-B2.js:1:5\nsave c.js:3:4',
    })
  })

  it('leaves out what is expected or already explained on screen', () => {
    for (const error of [
      new OfflineError(),
      new PageLoadError(null),
      new DOMException('stopped', 'AbortError'),
      { code: 'P0001', message: 'record_changed' },
      undefined,
    ]) {
      expect(errorReport(error, '/', 'abc')).toBeNull()
    }
  })
})

describe('when a report is sent [R-APP-542]', () => {
  it('not from a build that was not deployed, nor when signed out', async () => {
    reportError(new Error('development'), '')
    mock.session = null
    reportError(new Error('signed out'), 'abc')
    await settle()
    expect(mock.rpc).not.toHaveBeenCalled()
    mock.session = { user: {} }
  })

  it('once for the same error, five in a visit at most, and never fails itself', async () => {
    mock.rpc.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const error = new Error('same')
    reportError(error, 'abc')
    reportError(error, 'abc')
    await settle()
    expect(mock.rpc).toHaveBeenCalledTimes(1)
    for (const name of 'abcdefgh') reportError(new Error(`other ${name}`), 'abc')
    await settle()
    // One of the five was used by the signed-out one above.
    expect(mock.rpc).toHaveBeenCalledTimes(4)
  })
})
