import i18n, { currentLanguage, LANGUAGE_STORAGE_KEY, switchLanguage } from '@/lib/i18n'
import * as load from '@/locales/load'

afterEach(async () => {
  await i18n.changeLanguage('en')
})

describe('UI language [R-I18N-002]', () => {
  it('is remembered in the browser and set as the page language', async () => {
    await i18n.changeLanguage('fr')
    expect(currentLanguage()).toBe('fr')
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('fr')
    expect(document.documentElement.lang).toBe('fr')

    await i18n.changeLanguage('en')
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en')
    expect(document.documentElement.lang).toBe('en')
  })

  it('reduces a regional variant to a supported language', async () => {
    await i18n.changeLanguage('fr-CH')
    expect(currentLanguage()).toBe('fr')
    expect(document.documentElement.lang).toBe('fr')
  })
})

describe('one language at a time [R-I18N-003]', () => {
  it('needs English only for a browser in another language', () => {
    const utils = i18n.services.languageUtils as {
      toResolveHierarchy: (code: string) => string[]
    }
    const codes = (language: string) => utils.toResolveHierarchy(language)
    expect(codes('fr')).toEqual(['fr'])
    expect(codes('fr-CH')).toEqual(['fr'])
    expect(codes('de')).toEqual(['en'])
  })

  it('brings the groups the pages asked for along with a language', async () => {
    await load.readGroups('en', ['compare'])
    expect(await load.readLanguage('fr')).toHaveProperty('compare')
  })

  it('keeps the language when the other one cannot be downloaded', async () => {
    const read = vi.spyOn(load, 'readLanguage').mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(switchLanguage('fr')).rejects.toThrow('Failed to fetch')
    expect(currentLanguage()).toBe('en')
    read.mockRestore()
  })
})
