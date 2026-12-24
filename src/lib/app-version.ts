/**
 * Which release this page was built from, and whether another one is live. The deploy builds
 * with VITE_COMMIT and writes the live commit to /version.json; elsewhere (development, tests)
 * there is none, and no release is ever newer.
 */
const RELOADED_FOR = 'budget-tracker-reloaded-for'

export async function newerRelease(
  own: string | undefined = import.meta.env.VITE_COMMIT,
): Promise<string | null> {
  if (!own) return null
  try {
    const answer = await fetch(`${import.meta.env.BASE_URL}version.json`, { cache: 'no-store' })
    if (!answer.ok) return null
    const live = ((await answer.json()) as { commit?: unknown }).commit
    return typeof live === 'string' && live !== '' && live !== own ? live : null
  } catch {
    return null
  }
}

/** Whether to reload for this release: once in a tab, so a stale cache cannot make a loop. */
export function firstReloadFor(commit: string): boolean {
  try {
    if (sessionStorage.getItem(RELOADED_FOR) === commit) return false
    sessionStorage.setItem(RELOADED_FOR, commit)
    return true
  } catch {
    return false
  }
}

/** The released version without its "v"; null outside a deployed build. */
export function appVersion(version: string | undefined = import.meta.env.VITE_VERSION) {
  return version?.replace(/^v/, '') || null
}
