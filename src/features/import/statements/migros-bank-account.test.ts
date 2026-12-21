import {
  addItem,
  adjustColumn,
  loadExpected,
  loadFixture,
  moveLines,
  removeLines,
  replaceText,
} from '@/test/statement-fixtures'

import { parseStatementDocument as parseStatementText } from './parse-statement'
import type {
  MigrosAccountDocument,
  StatementParse,
  StatementRefusal,
  StatementTextDocument,
} from './types'

function parsed(
  document: StatementTextDocument,
): StatementParse & { document: MigrosAccountDocument } {
  const result = parseStatementText(document)
  if (!result.ok) throw new Error(`refused: ${JSON.stringify(result.refusal)}`)
  const { statement } = result
  if (statement.document.source !== 'migros-bank-account') throw new Error(statement.source)
  return { ...statement, document: statement.document }
}

function refusal(document: StatementTextDocument): StatementRefusal {
  const result = parseStatementText(document)
  if (result.ok) throw new Error('expected a refusal')
  return result.refusal
}

const expected = loadExpected('migros-bank-account')

describe('Migros Bank account: layout variants [R-IMPORT-087]', () => {
  it('reads an entry whose continuation line moved to the next page', () => {
    const document = loadFixture('migros-bank-account')
    // The last entry of page 1 ("Achat Mini Market 5210 ... 3.86") loses its second line,
    // which now opens the table of page 2.
    moveLines(document, 1, [{ from: 56.9, to: 603 }], 2)
    const statement = parsed(document)
    expect(statement.document).toStrictEqual(expected)
    expect(statement.entries[16]?.textLines).toEqual([
      'Achat Mini Market 5210 06.04.2025 08:13 Carte:',
      '498765******2031 Montant: CHF 3.86',
    ])
    expect(statement.entries[16]?.page).toBe(1)
  })

  it('reads a statement whose closing notice follows the final balance on the same page [D-661]', () => {
    const document = loadFixture('migros-bank-account')
    // The notice and the greeting move from the last page up under "Solde final" on page 4.
    moveLines(
      document,
      5,
      [
        { from: 612.25, to: 40 },
        { from: 601.3, to: 34 },
        { from: 590.4, to: 28 },
        { from: 560.9, to: 22 },
      ],
      4,
    )
    const statement = parsed(document)
    const skipped = statement.document.skipped.filter((line) => line.reason === 'closing notice')
    expect(skipped.map((line) => [line.page, line.text])).toEqual([
      [
        4,
        'Nous vous prions de vérifier cet extrait et de nous signaler toute incohérence dans un délai de 30 jours. Veuillez nous faire part',
      ],
      [
        4,
        'de vos réclamations relatives à des transactions par carte dans un délai de 30 jours, et celles relatives aux transactions TWINT',
      ],
      [4, 'dans un délai de 50 jours suivant le débit.'],
      [4, 'Avec nos meilleures salutations'],
    ])
    expect({
      ...statement.document,
      skipped: statement.document.skipped.filter((line) => line.reason !== 'closing notice'),
    }).toStrictEqual(expected)
  })

  it('reads a booking day that starts on one page and ends on the next (the balance prints there)', () => {
    const statement = parsed(loadFixture('migros-bank-account'))
    const day = statement.entries.filter((entry) => entry.details.bookingDate === '2025-04-25')
    expect(day.map((entry) => [entry.page, entry.details.balanceAfter])).toEqual([
      [3, null],
      [3, null],
      [4, null],
      [4, 2005585],
    ])
  })

  it('reads a statement with one entry fewer once its totals follow', () => {
    const document = loadFixture('migros-bank-account')
    // Remove the last entry (standing order of 9.25, which carries the closing balance).
    removeLines(document, 4, [120.95, 109.55, 98.75, 87.95])
    replaceText(document, 4, "9'868.25", "9'859.00", 75)
    replaceText(document, 4, "17'130.38", "17'139.63", 75)
    replaceText(document, 4, "17'130.38", "17'139.63", 49.1)
    replaceText(document, 1, "9'868.25", "9'859.00", 563.75)
    replaceText(document, 1, "17'130.38", "17'139.63", 542.15)
    const statement = parsed(document)
    expect(statement.entries).toHaveLength(77)
    expect(statement.document.statement.closingBalance).toBe(1713963)
    expect(statement.document.checks.sumOfDebits).toBe(985900)
  })

  it('reads amounts of a million francs and more', () => {
    const document = loadFixture('migros-bank-account')
    replaceText(document, 3, "4'952.95", "1'004'952.95", 52.55)
    // Every balance printed after the salary, the totals and the summary block move with it.
    expect(adjustColumn(document, [{ page: 4, below: 1000 }], 551.2, 100_000_000)).toBe(6)
    replaceText(document, 4, "5'584.50", "1'005'584.50", 75)
    replaceText(document, 1, "5'584.50", "1'005'584.50", 552.95)
    replaceText(document, 1, "17'130.38", "1'017'130.38", 542.15)
    const statement = parsed(document)
    const salary = statement.entries.find((entry) => entry.hint === 'salary')
    expect(salary?.amount).toBe(100_495_295)
    expect(statement.document.statement.closingBalance).toBe(101_713_038)
  })

  it('takes a value date glued to the end of the text as the value date', () => {
    const statement = parsed(loadFixture('migros-bank-account'))
    const entry = statement.entries[15]
    expect(entry?.textLines).toEqual(['Débit TWINT Fiesta Concerts SA 0400007211347108 06.04.25'])
    expect(entry?.details.valueDate).toBe('2025-04-06')
    expect(entry?.description).toBe('TWINT Fiesta Concerts SA')
  })

  it('keeps an entry of a type not in the sample as printed, with a cash-withdrawal hint [R-IMPORT-211]', () => {
    const document = loadFixture('migros-bank-account')
    replaceText(
      document,
      1,
      'Débit TWINT Webshop Direct 0400007210607736',
      'Retrait Bancomat Gare Monts',
      237.95,
    )
    const entry = parsed(document).entries[8]
    expect(entry).toMatchObject({
      amount: 9925,
      direction: 'debit',
      description: 'Retrait Bancomat Gare Monts',
      merchant: null,
      bankTransactionId: null,
      hint: 'cash-withdrawal',
      handling: 'import',
    })
  })
})

describe('Migros Bank account: an item it does not understand refuses the statement [R-IMPORT-087]', () => {
  it('refuses an unreadable amount', () => {
    const document = loadFixture('migros-bank-account')
    replaceText(document, 1, '99.25', '99.2', 237.95)
    expect(refusal(document)).toMatchObject({
      reason: 'unreadable-layout',
      problem: 'unreadable-amount',
      page: 1,
    })
  })

  it('refuses a negative balance, which the sample never printed (Q-200)', () => {
    const document = loadFixture('migros-bank-account')
    replaceText(document, 1, "22'042.43", "-22'042.43", 430.1)
    expect(refusal(document)).toMatchObject({
      reason: 'unreadable-layout',
      problem: 'unreadable-amount',
    })
  })

  it('refuses an item outside every column', () => {
    const document = loadFixture('migros-bank-account')
    addItem(document, 1, 'XYZ', 360, 237.95, 15)
    expect(refusal(document)).toMatchObject({ problem: 'unexpected-item', page: 1 })
  })

  it('refuses an amount on a continuation line', () => {
    const document = loadFixture('migros-bank-account')
    addItem(document, 1, '1.00', 397.3, 419.05, 15)
    expect(refusal(document)).toMatchObject({
      problem: 'unexpected-line',
      text: '0400007210353926 1.00',
    })
  })

  it('refuses a card purchase that does not have the card pattern [R-IMPORT-211]', () => {
    const document = loadFixture('migros-bank-account')
    replaceText(
      document,
      1,
      'Achat Petrol Alpina 31.03.2025 10:04 Carte:',
      'Achat Petrol Alpina 31.03.2025 10:04',
      405.95,
    )
    // Every line of the entry: the one that is wrong may not be the first.
    expect(refusal(document)).toMatchObject({
      problem: 'malformed-entry',
      page: 1,
      text: expect.stringMatching(/Petrol Alpina.*\n498765\*{6}2031 Montant: CHF 2\.01$/) as string,
    })
  })

  describe('a payment to several payees [R-IMPORT-535]', () => {
    /** Turn the payment of 354.17 (page 2) into one of two payees; the balance is on its last line. */
    function grouped(first: string, second: string): StatementTextDocument {
      const document = loadFixture('migros-bank-account')
      replaceText(document, 2, '8199 Altwiler', 'Assurance Exemple SA', 87.95)
      addItem(document, 2, first, 281.9, 109.55, 25.4)
      addItem(document, 2, second, 281.9, 87.95, 25.4)
      return document
    }

    it('gives one entry per payee, with its own amount, address and reference', () => {
      const normal = parsed(loadFixture('migros-bank-account'))
      const statement = parsed(grouped('300.00', '54.17'))
      const index = normal.entries.findIndex((entry) => entry.amount === 35417)
      expect(statement.entries.slice(index, index + 2)).toMatchObject([
        {
          n: index + 1,
          date: '2025-04-14',
          amount: 30000,
          direction: 'debit',
          merchant: 'Fuelco AG',
          description: 'Fuelco AG',
          handling: 'import',
          textLines: ['Paiement', 'Fuelco AG', 'Industriestr 9'],
          details: { paymentReference: null, balanceAfter: null },
        },
        {
          n: index + 2,
          date: '2025-04-14',
          amount: 5417,
          merchant: 'Assurance Exemple SA',
          description: 'Assurance Exemple SA',
          handling: 'import',
          details: { paymentReference: '439110354604614120816019138', balanceAfter: 1625587 },
        },
      ])
      expect(statement.entries).toHaveLength(normal.entries.length + 1)
      expect(statement.entries.map((entry) => entry.n)).toEqual(
        statement.entries.map((_entry, i) => i + 1),
      )
      expect(statement.controls).toContainEqual(
        expect.objectContaining({ id: 'grouped-payment-total', printed: 35417, computed: 35417 }),
      )
    })

    it('skips only the card bill of a group that also pays someone else [R-IMPORT-212]', () => {
      const document = loadFixture('migros-bank-account')
      replaceText(document, 2, '8050 Zürich', 'Assurance Exemple SA', 392.9)
      addItem(document, 2, "2'000.00", 275.5, 414.5, 31.8)
      addItem(document, 2, '80.11', 286.5, 392.9, 20.8)
      const entries = parsed(document).entries
      const index = entries.findIndex((entry) => entry.amount === 200000)
      expect(entries.slice(index, index + 2)).toMatchObject([
        { hint: 'card-bill-payment', handling: 'skip-by-default' },
        { amount: 8011, merchant: 'Assurance Exemple SA', hint: null, handling: 'import' },
      ])
    })

    it('refuses a group whose amounts do not add up to the payment [R-IMPORT-088]', () => {
      expect(refusal(grouped('300.00', '54.18'))).toMatchObject({
        reason: 'does-not-add-up',
        control: { id: 'grouped-payment-total', printed: 35417, computed: 35418 },
      })
    })

    it('refuses a group whose first payee has no amount', () => {
      const document = loadFixture('migros-bank-account')
      addItem(document, 2, '354.17', 281.9, 87.95, 25.4)
      expect(refusal(document)).toMatchObject({ problem: 'malformed-entry', page: 2 })
    })
  })

  it('reads a card amount whose thousands are separated by a comma [R-IMPORT-089]', () => {
    const document = loadFixture('migros-bank-account')
    replaceText(
      document,
      1,
      '498765******2031 Montant: CHF 2.01',
      '498765******2031 Montant: CHF 1,002.01',
    )
    // Read completely: the text's amount is compared with the 2.01 of the column.
    expect(refusal(document)).toMatchObject({
      reason: 'does-not-add-up',
      control: { id: 'card-purchase-amount', printed: 100201, computed: 201 },
    })
  })

  describe('a card entry whose end is not recognised [R-IMPORT-211] [R-IMPORT-534]', () => {
    const FIRST = 'Achat Petrol Alpina 31.03.2025 10:04 Carte:'
    const SECOND = '498765******2031 Montant: CHF 2.01'

    it.each([
      ['a fee in other words', '498765******2031 Montant: CHF 1.01 commission CHF 1.00'],
      ['text after the amount', '498765******2031 Montant: CHF 2.01 Quasi-cash'],
      ['another card mask', '498765XXXXXX2031 Montant: CHF 2.01'],
      ['a foreign amount without its rate', '498765******2031 Montant: EUR 2.01'],
      ['a CHF amount with a rate', '498765******2031 Montant: CHF 2.01 CHF 2.01 au cours de 1.0'],
    ])('keeps it with the amount of its column, and warns with its lines: %s', (_, second) => {
      const normal = parsed(loadFixture('migros-bank-account'))
      const document = loadFixture('migros-bank-account')
      replaceText(document, 1, SECOND, second)
      const statement = parsed(document)
      const index = statement.entries.findIndex((entry) => entry.textLines[0] === FIRST)
      const before = normal.entries[index]
      const entry = statement.entries[index]
      expect(entry).toMatchObject({
        date: '2025-03-31',
        amount: 201,
        direction: 'debit',
        merchant: 'Petrol Alpina',
        description: 'Petrol Alpina',
        handling: 'import',
      })
      expect(entry?.details).toMatchObject({ purchaseTime: '10:04', original: null, fee: null })
      expect(statement.entries).toHaveLength(normal.entries.length)
      expect(statement.entries.filter((_entry, i) => i !== index)).toEqual(
        normal.entries.filter((_entry, i) => i !== index),
      )
      expect(before?.amount).toBe(entry?.amount)
      expect(normal.warnings).toEqual([])
      expect(statement.warnings).toEqual([
        {
          code: 'card-entry-partly-read',
          n: entry?.n,
          page: 1,
          lines: [expect.stringContaining(FIRST) as string, second],
        },
      ])
    })

    it('still refuses the statement when the column amount does not add up [R-IMPORT-088]', () => {
      const document = loadFixture('migros-bank-account')
      replaceText(document, 1, SECOND, '498765******2031 Quasi-cash')
      replaceText(document, 1, '2.01', '3.01')
      expect(refusal(document)).toMatchObject({ reason: 'does-not-add-up' })
    })
  })

  it('refuses an entry booked outside the statement period', () => {
    const document = loadFixture('migros-bank-account')
    replaceText(document, 1, '01.04.25', '31.03.25', 430.1, 72.25)
    expect(refusal(document)).toMatchObject({ problem: 'entry-outside-period' })
  })

  it('refuses a QR reference whose check digit is wrong', () => {
    const document = loadFixture('migros-bank-account')
    replaceText(
      document,
      2,
      '00 00000 00022 09447 13086 55120',
      '00 00000 00022 09447 13086 55121',
      382.1,
    )
    expect(refusal(document)).toMatchObject({ problem: 'invalid-reference' })
  })

  it('refuses an account in another currency than CHF [R-IMPORT-084]', () => {
    const document = loadFixture('migros-bank-account')
    replaceText(document, 1, '41.302.776 / CHF', '41.302.776 / EUR')
    expect(refusal(document)).toEqual({
      reason: 'unsupported-currency',
      source: 'migros-bank-account',
      currency: 'EUR',
    })
  })
})

describe('Migros Bank account: it must add up [R-IMPORT-088]', () => {
  it('refuses a misread balance with both figures', () => {
    const document = loadFixture('migros-bank-account')
    replaceText(document, 1, "22'040.42", "22'040.24", 405.95)
    expect(refusal(document)).toEqual({
      reason: 'does-not-add-up',
      source: 'migros-bank-account',
      control: {
        id: 'running-balance',
        page: 1,
        entry: 2,
        currency: 'CHF',
        printed: 2204024,
        computed: 2204042,
        tolerance: 0,
      },
    })
  })

  it('refuses a statement with an entry missing (the totals no longer add up)', () => {
    const document = loadFixture('migros-bank-account')
    removeLines(document, 4, [120.95, 109.55, 98.75, 87.95])
    expect(refusal(document)).toMatchObject({
      reason: 'does-not-add-up',
      control: { id: 'debits-total' },
    })
  })

  it('refuses a summary block that disagrees with the table', () => {
    const document = loadFixture('migros-bank-account')
    replaceText(document, 1, "9'868.25", "9'868.20", 563.75)
    expect(refusal(document)).toMatchObject({
      control: { id: 'summary-debits', printed: 986820, computed: 986825 },
    })
  })

  it('refuses a card purchase whose amount in the text differs from the amount booked', () => {
    const document = loadFixture('migros-bank-account')
    replaceText(
      document,
      1,
      '498765******2031 Montant: CHF 2.01',
      '498765******2031 Montant: CHF 2.02',
      395.05,
    )
    expect(refusal(document)).toMatchObject({
      control: { id: 'card-purchase-amount', entry: 2, printed: 202, computed: 201 },
    })
  })

  it('refuses a foreign-currency purchase whose rate does not give the amount booked [R-IMPORT-097]', () => {
    const document = loadFixture('migros-bank-account')
    replaceText(
      document,
      2,
      'EUR 76.15 au cours de 0.918064',
      'EUR 76.15 au cours de 0.818064',
      288.25,
    )
    expect(refusal(document)).toMatchObject({
      control: { id: 'foreign-currency-amount', printed: 7230, tolerance: 5 },
    })
  })
})

describe('Migros Bank account: what the statement says a line is', () => {
  it('flags the card-bill payment and the transfer to the holder, skipped by default [R-IMPORT-212]', () => {
    const statement = parsed(loadFixture('migros-bank-account'))
    const flagged = statement.entries.filter((entry) => entry.handling === 'skip-by-default')
    expect(flagged.map((entry) => [entry.n, entry.hint, entry.amount])).toEqual([
      [25, 'card-bill-payment', 208011],
      [61, 'own-account-transfer', 35535],
    ])
    // A standing order to another person at the same address is not an own transfer (Q-063).
    expect(statement.entries[73]).toMatchObject({
      merchant: 'Nina Lichtensteiger',
      hint: null,
      handling: 'import',
    })
  })

  it('does not take a payment to the holder at another address for an own transfer [R-IMPORT-212]', () => {
    const document = loadFixture('migros-bank-account')
    replaceText(document, 4, 'Chemin du Test 12', 'Chemin du Test 14', 571.7)
    expect(parsed(document).entries[60]).toMatchObject({ hint: null, handling: 'import' })
  })

  it('proposes every other credit for review [R-IMPORT-213]', () => {
    const statement = parsed(loadFixture('migros-bank-account'))
    const credits = statement.entries.filter((entry) => entry.direction === 'credit')
    expect(credits.map((entry) => [entry.hint, entry.handling])).toEqual([
      [null, 'review-credit'],
      ['refund', 'review-credit'],
      ['salary', 'skip-if-matches-income'],
    ])
  })

  it('keeps the TWINT id as the bank transaction id, never the QR reference [R-IMPORT-101]', () => {
    const statement = parsed(loadFixture('migros-bank-account'))
    const twint = statement.entries.filter((entry) => entry.description.startsWith('TWINT '))
    expect(twint).toHaveLength(20)
    for (const entry of twint) expect(entry.bankTransactionId).toMatch(/^\d{16}$/)
    const payment = statement.entries[24]
    expect(payment?.details.paymentReference).toBe('000000000022094471308655120')
    expect(payment?.bankTransactionId).toBeNull()
    const others = statement.entries.filter((entry) => !entry.description.startsWith('TWINT '))
    for (const entry of others) expect(entry.bankTransactionId).toBeNull()
  })

  it('keeps purchase time, value date, card, original currency, rate and fee [R-IMPORT-214] [R-IMPORT-097]', () => {
    const statement = parsed(loadFixture('migros-bank-account'))
    const foreign = statement.entries[27]
    expect(foreign).toMatchObject({
      date: '2025-04-10',
      amount: 7230,
      description: 'GOVX VISAAPP0000482915 (EUR 76.15)',
      details: {
        bookingDate: '2025-04-14',
        valueDate: '2025-04-10',
        purchaseTime: '18:02',
        card: '498765******2031',
        original: { currency: 'EUR', amountMinor: 7615, amountText: '76.15', rate: '0.918064' },
        fee: { amount: 240, percent: null },
      },
    })
  })
})
