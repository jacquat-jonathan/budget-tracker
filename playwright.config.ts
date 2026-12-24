import { execFileSync } from 'node:child_process'
import { defineConfig, devices } from '@playwright/test'

/**
 * Browser tests of the production build against a full local Supabase (docs/ci.md, "Browser
 * tests"). The stack is the running one (`npx supabase status`), or the one named by
 * SUPABASE_URL and SUPABASE_ANON_KEY.
 */
function stack(): { url: string; key: string } {
  let url = process.env.SUPABASE_URL
  let key = process.env.SUPABASE_ANON_KEY
  if (!url || !key) {
    const out = execFileSync('npx', ['supabase', 'status', '-o', 'env'], { encoding: 'utf8' })
    const get = (name: string) => new RegExp(`^${name}="?([^"\\n]+)"?$`, 'm').exec(out)?.[1]
    url = get('API_URL')
    key = get('PUBLISHABLE_KEY') ?? get('ANON_KEY')
  }
  if (!url || !key) throw new Error('Start the local stack first: npx supabase start')
  // Kept for the workers, which read this file again.
  process.env.SUPABASE_URL = url
  process.env.SUPABASE_ANON_KEY = key
  // The tests sign up and write: never against a hosted project.
  if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(url)) {
    throw new Error(`The browser tests only run against a local Supabase, not ${url}`)
  }
  return { url, key }
}

const { url, key } = stack()
const DIST = 'node_modules/.cache/e2e-dist'
const PORT = 4179

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // No retry: a test that passes only sometimes is a failure to look at.
  retries: 0,
  workers: 2,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    // E2E_CHANNEL=chrome: the installed Chrome (a fresh profile) instead of Playwright's Chromium.
    channel: process.env.E2E_CHANNEL,
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: 'en-GB',
    timezoneId: 'Europe/Zurich',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npx vite build --outDir ${DIST} --emptyOutDir && node e2e/server.mjs ${DIST} ${PORT} ${url}`,
    url: `http://127.0.0.1:${PORT}`,
    env: {
      VITE_SUPABASE_URL: url,
      VITE_SUPABASE_PUBLISHABLE_KEY: key,
      VITE_BASE_PATH: '/',
      VITE_VERSION: 'v0.0.1',
    },
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
