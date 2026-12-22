/**
 * The strings, loaded one language at a time: a visit downloads only the language it shows
 * (D-669). The core strings come first; a group is loaded with the pages that use it.
 */

export const SUPPORTED_LANGUAGES = ['en', 'fr'] as const
export type Language = (typeof SUPPORTED_LANGUAGES)[number]

/**
 * The import (step 6), the comparison (step 5), the subscriptions, charges, debts and
 * corrections (step 4), and the accounts, transfers and money flow (step 7).
 */
export type StringGroup = 'import' | 'compare' | 'step4' | 'step7'

export const ALL_GROUPS: readonly StringGroup[] = ['import', 'compare', 'step4', 'step7']

type Strings = Record<string, unknown>

const core: Record<Language, () => Promise<Strings>> = {
  en: () => import('@/locales/en/translation').then((m): Strings => ({ ...m.en })),
  fr: () => import('@/locales/fr/translation').then((m): Strings => ({ ...m.fr })),
}

const groups: Record<StringGroup, Record<Language, () => Promise<Strings>>> = {
  import: {
    en: () => import('@/locales/en/import').then((m) => ({ import: m.importEn })),
    fr: () => import('@/locales/fr/import').then((m) => ({ import: m.importFr })),
  },
  compare: {
    en: () => import('@/locales/en/compare').then((m) => ({ compare: m.compareEn })),
    fr: () => import('@/locales/fr/compare').then((m) => ({ compare: m.compareFr })),
  },
  step4: {
    en: () =>
      import('@/locales/en/step4').then((m) => ({
        corrections: m.correctionsEn,
        subscriptions: m.subscriptionsEn,
        charges: m.chargesEn,
        debts: m.debtsEn,
      })),
    fr: () =>
      import('@/locales/fr/step4').then((m) => ({
        corrections: m.correctionsFr,
        subscriptions: m.subscriptionsFr,
        charges: m.chargesFr,
        debts: m.debtsFr,
      })),
  },
  step7: {
    en: () =>
      import('@/locales/en/step7').then((m) => ({
        accounts: m.accountsEn,
        transfers: m.transfersEn,
        moneyFlow: m.moneyFlowEn,
      })),
    fr: () =>
      import('@/locales/fr/step7').then((m) => ({
        accounts: m.accountsFr,
        transfers: m.transfersFr,
        moneyFlow: m.moneyFlowFr,
      })),
  },
}

/** Groups a page has asked for: a language loaded later brings them along. */
const wanted = new Set<StringGroup>()

/** These groups in one language, merged; they are part of every language loaded from now on. */
export async function readGroups(
  language: Language,
  names: readonly StringGroup[],
): Promise<Strings> {
  for (const name of names) wanted.add(name)
  const parts = await Promise.all(names.map((name) => groups[name][language]()))
  return Object.assign({}, ...parts) as Strings
}

/** A language's core strings and every group asked for so far. */
export async function readLanguage(language: Language): Promise<Strings> {
  const strings = await core[language]()
  let loaded: number
  let extra: Strings
  do {
    loaded = wanted.size
    extra = await readGroups(language, [...wanted])
  } while (wanted.size !== loaded) // a page asked for another group meanwhile
  return { ...strings, ...extra }
}
