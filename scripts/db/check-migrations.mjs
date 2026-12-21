#!/usr/bin/env node
// C-CI-005: released migrations are frozen: the hosted database has already run them, so an edit would
// never reach it. Compares supabase/migrations/ with the last release, the highest vX.Y.Z tag
// (docs/deployment.md, "Releasing"): files of that release may not be changed, renamed or
// deleted, and a new file must sort after them, or `supabase db push` refuses it.
//
//   npm run db:check-migrations        # needs the tags: git fetch --tags
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const DIR = 'supabase/migrations/'

/** The highest vX.Y.Z tag, or null when nothing was released. */
export function lastRelease(tags) {
  const versions = tags
    .map((tag) => /^v(\d+)\.(\d+)\.(\d+)$/.exec(tag))
    .filter((match) => match !== null)
    .sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[3] - b[3])
  return versions.at(-1)?.[0] ?? null
}

/**
 * What is wrong with the migrations, one sentence each.
 * @param {string[]} released paths in the last release
 * @param {{status: string, path: string}[]} changes since it (git's A, M, D letters)
 */
export function problems(released, changes) {
  const newest = [...released].sort().at(-1) ?? ''
  return changes.flatMap(({ status, path }) => {
    if (status !== 'A') {
      return [`${path} was released and is frozen (${status}): put the change in a new migration.`]
    }
    return path > newest
      ? []
      : [`${path} sorts before the released ${newest}: give it a later timestamp.`]
  })
}

function main() {
  const git = (...args) =>
    execFileSync('git', args, { encoding: 'utf8' }).split('\n').filter(Boolean)
  const release = lastRelease(git('tag', '-l', 'v*'))
  if (!release) {
    console.error('check-migrations: no vX.Y.Z tag found. Fetch them first: git fetch --tags')
    process.exit(1)
  }
  const released = git('ls-tree', '-r', '--name-only', release, '--', DIR)
  // Against the working tree, renames shown as a deletion and an addition; plus files not added yet.
  const changes = git('diff', '--no-renames', '--name-status', release, '--', DIR).map((line) => {
    const [status, path] = line.split('\t')
    return { status, path }
  })
  for (const path of git('ls-files', '--others', '--exclude-standard', '--', DIR)) {
    changes.push({ status: 'A', path })
  }
  const found = problems(released, changes)
  for (const problem of found) console.error(`::error::${problem}`)
  if (found.length > 0) process.exit(1)
  console.log(`${released.length} migrations of ${release} unchanged, ${changes.length} new.`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
