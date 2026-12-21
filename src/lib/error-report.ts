import { PageLoadError } from '@/app/lazy-page'
import { OfflineError } from '@/lib/online'
import { supabase } from '@/lib/supabase'

/**
 * Tells the owner's own database about an unexpected error, so a broken page is known without
 * someone describing it. Reports say where the app failed, never what was in the budget
 * (docs/deployment.md, "Errors in production").
 */

export interface ErrorReport {
  p_release: string
  p_page: string
  p_name: string
  p_message: string
  p_stack: string
}

/** An error's text without what it may quote: anything in quotes, addresses and digits. */
export function redact(text: string): string {
  return text
    .replace(/"[^"]*"|'[^']*'|`[^`]*`|“[^”]*”|«[^»]*»/g, '"…"')
    .replace(/\bhttps?:\/\/\S+/g, '<url>')
    .replace(/\S+@\S+/g, '<email>')
    .replace(/\d+/g, '#')
}

/** Only where the code was: "function file:line:column" for each frame of the built files. */
function frames(stack: string): string {
  return stack
    .split('\n')
    .flatMap((line) => {
      const place = /([\w.-]+\.m?[jt]sx?(?:\?[\w=]*)?:\d+:\d+)/.exec(line)?.[1]
      if (!place) return []
      const name =
        /^\s*at (?:async )?([\w$.<>]+) \(/.exec(line)?.[1] ?? /^([\w$.<>/]*)@/.exec(line)?.[1]
      return [`${name ? `${name} ` : ''}${place}`]
    })
    .slice(0, 20)
    .join('\n')
}

/** The report for an error, or null for one that is expected or says nothing of the app. */
export function errorReport(error: unknown, pathname: string, release: string): ErrorReport | null {
  // Offline, a page not downloaded, and answers of the database (plain objects) have their own
  // messages on screen.
  if (
    !(error instanceof Error) ||
    error instanceof PageLoadError ||
    error instanceof OfflineError
  ) {
    return null
  }
  if (error.name === 'AbortError') return null
  return {
    p_release: release,
    // The page, without the ids in it; the parameters are never read.
    p_page: pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ':id'),
    p_name: error.name,
    p_message: redact(error.message),
    p_stack: frames(error.stack ?? ''),
  }
}

const MAX_PER_VISIT = 5
const sent = new Set<string>()

// R-APP-542: once per error and visit, only from a deployed build; a failed report is dropped.
export function reportError(
  error: unknown,
  release: string | undefined = import.meta.env.VITE_COMMIT,
): void {
  if (!release || sent.size >= MAX_PER_VISIT) return
  const report = errorReport(error, window.location.pathname, release)
  if (!report) return
  const key = `${report.p_name} ${report.p_message} ${report.p_stack}`
  if (sent.has(key)) return
  sent.add(key)
  void (async () => {
    try {
      // Signed out there is nobody to report as, and the call would be refused.
      const { data } = await supabase.auth.getSession()
      if (data.session) await supabase.rpc('report_client_error', report)
    } catch {
      // Reporting must never cause an error of its own.
    }
  })()
}

/** Errors nothing caught: thrown in an event handler or a promise nobody awaited. */
export function reportUncaughtErrors(): void {
  window.addEventListener('error', (event) => reportError(event.error))
  window.addEventListener('unhandledrejection', (event) => reportError(event.reason))
}
