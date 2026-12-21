import i18n from '@/lib/i18n'
import { ALL_GROUPS, readGroups, SUPPORTED_LANGUAGES, type StringGroup } from '@/locales/load'

/**
 * Loads these groups into every language already loaded (one, unless the member switched);
 * resolves when they can be used. A page's route waits for it before it renders, so no key
 * ever shows. A download that failed (offline) is asked again next time.
 */
export async function loadStrings(groups: readonly StringGroup[] = ALL_GROUPS): Promise<void> {
  const loaded = SUPPORTED_LANGUAGES.filter((language) =>
    i18n.hasResourceBundle(language, 'translation'),
  )
  await Promise.all(
    loaded.map(async (language) => {
      const strings = await readGroups(language, groups)
      i18n.addResourceBundle(language, 'translation', strings, true, true)
    }),
  )
}
