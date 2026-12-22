import { readFileSync } from 'node:fs'
import { buildPdf } from '../src/test/synthetic-pdf.ts'

/** The part of a fixture read here (test-fixtures/statements/README.md). */
interface Fixture {
  pages: {
    width: number
    height: number
    items: [text: string, x: number, y: number, width: number, height: number][]
  }[]
}

/** The latest August that is over: the anonymised statement is of an August. */
export function statementYear(today = new Date()): number {
  return today.getMonth() > 7 ? today.getFullYear() : today.getFullYear() - 1
}

/** The anonymised Yuh statement as a real PDF, its dates moved to the given year. */
export function yuhStatement(year: number): Buffer {
  const fixture = JSON.parse(
    readFileSync('test-fixtures/statements/yuh-account/fixture.json', 'utf8'),
  ) as Fixture
  const pages = fixture.pages.map(({ width, height, items }) => ({
    width,
    height,
    texts: items
      .filter(([text]) => text.trim() !== '')
      .map(([text, x, y, itemWidth, size]) => ({
        text: text.replace(/(\d\d\.\d\d\.)2024/g, `$1${year}`),
        x,
        y,
        width: itemWidth,
        size,
      })),
  }))
  return Buffer.from(buildPdf(pages))
}
