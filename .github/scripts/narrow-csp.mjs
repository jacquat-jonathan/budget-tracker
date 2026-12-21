// Narrows the built .htaccess to one Supabase project: connect-src's https://*.supabase.co and
// wss://*.supabase.co become the project's own two origins, so the page can send data nowhere
// else. public/.htaccess keeps the wildcard, so the repository names no project.
//
// Usage: node .github/scripts/narrow-csp.mjs <dist/.htaccess> <supabase-url>
import { readFileSync, writeFileSync } from 'node:fs'

const [path, supabaseUrl] = process.argv.slice(2)
if (!path || !supabaseUrl) {
  console.error('Usage: narrow-csp.mjs <.htaccess> <supabase-url>')
  process.exit(2)
}
const url = new URL(supabaseUrl)
const before = readFileSync(path, 'utf8')
// Only the header line: the comments above it explain the wildcard.
const after = before.replace(/^[ \t]*Header .*Content-Security-Policy .*$/gm, (line) =>
  line
    .replaceAll('https://*.supabase.co', `https://${url.host}`)
    .replaceAll('wss://*.supabase.co', `wss://${url.host}`),
)
if (after === before) {
  console.log(`::error::No *.supabase.co source found in the Content-Security-Policy of ${path}.`)
  process.exit(1)
}
writeFileSync(path, after)
console.log(`Content-Security-Policy narrowed to ${url.host}.`)
