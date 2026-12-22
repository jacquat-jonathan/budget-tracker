import i18n, { type BackendModule } from 'i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { initReactI18next } from 'react-i18next'

import { formatCount } from '@/lib/money'
import { readLanguage, SUPPORTED_LANGUAGES, type Language } from '@/locales/load'

export { SUPPORTED_LANGUAGES, type Language }

export const LANGUAGE_STORAGE_KEY = 'budget-tracker-language'

export function isLanguage(value: string | undefined): value is Language {
  return (SUPPORTED_LANGUAGES as readonly string[]).includes(value ?? '')
}

/** The active language, reduced to one of the supported ones ("fr-CH" -> "fr"). */
export function currentLanguage(): Language {
  const language = i18n.resolvedLanguage ?? i18n.language
  return isLanguage(language) ? language : 'en'
}

/**
 * Every {{count}} is shown as counts are everywhere (12'345), by the one helper; the plural is
 * still chosen from the number itself. Other values are left as they are.
 */
// R-APP-282: counts grouped like amounts (12'345), by one helper.
const countFormatter = {
  type: 'formatter' as const,
  init() {},
  add() {},
  addCached() {},
  format(
    value: unknown,
    format: string | undefined,
    _lng: string | undefined,
    options?: { interpolationkey?: string },
  ) {
    if (!format && options?.interpolationkey === 'count' && typeof value === 'number') {
      return Number.isInteger(value) ? formatCount(value) : value
    }
    return value
  },
}

/** Loads a language when i18next first needs it: at the start, and before a switch to it. */
const languageLoader: BackendModule = {
  type: 'backend',
  init() {},
  read(language, _namespace, callback) {
    if (!isLanguage(language)) {
      callback(null, {})
      return
    }
    readLanguage(language).then(
      (strings) => callback(null, strings),
      (error: unknown) => callback(error instanceof Error ? error : String(error), false),
    )
  },
}

const initialised = i18n
  .use(languageLoader)
  .use(countFormatter)
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    // Only a browser in another language needs the fallback: French never downloads English.
    // Both have every key (C-I18N-001).
    fallbackLng: (code: string | undefined) => (isLanguage(code?.split('-')[0]) ? [] : ['en']),
    supportedLngs: SUPPORTED_LANGUAGES,
    nonExplicitSupportedLngs: true,
    load: 'languageOnly',
    interpolation: { escapeValue: false, alwaysFormat: true },
    // R-I18N-002: the chosen language is remembered in the browser.
    detection: {
      order: ['localStorage', 'navigator'],
      lookupLocalStorage: LANGUAGE_STORAGE_KEY,
      caches: ['localStorage'],
    },
    returnNull: false,
  })

/** Resolves when the first language can be shown; rejects when it could not be downloaded. */
export const i18nReady: Promise<void> = initialised.then(() => {
  if (!i18n.hasResourceBundle(currentLanguage(), 'translation')) {
    throw new Error(`The strings of "${currentLanguage()}" could not be loaded.`)
  }
})

/**
 * Switches the language once its strings are here. When they cannot be downloaded it rejects
 * and the language stays as it was: i18next alone would switch and show bare keys.
 */
export async function switchLanguage(language: Language): Promise<void> {
  await readLanguage(language)
  await i18n.changeLanguage(language)
}

function syncDocumentLanguage(): void {
  document.documentElement.lang = currentLanguage()
}

syncDocumentLanguage()
i18n.on('languageChanged', syncDocumentLanguage)

export default i18n
