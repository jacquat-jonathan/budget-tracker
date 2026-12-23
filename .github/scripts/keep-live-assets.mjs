// Lets a tab opened before a deploy go on working after it.
//
// Usage: node .github/scripts/keep-live-assets.mjs <site-url> <dist> <commit> [version]
//
// 1. Writes <dist>/version.json: the commit, the version, and the files of assets/ this build made.
// 2. Copies into <dist>/assets/ the files the live release made (its version.json lists them)
//    and this build did not, so the upload does not delete them. Only that one release's: the
//    list never includes what it had kept itself, so nothing piles up.
//
// A file that cannot be copied is a warning, never a failed deploy: that tab then reloads
// (src/components/page-load-boundary.tsx).
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [site, dist, commit, version] = process.argv.slice(2)
if (!site || !dist || !commit) {
  console.error('Usage: keep-live-assets.mjs <site-url> <dist> <commit> [version]')
  process.exit(2)
}
const base = site.replace(/\/+$/, '')
const folder = join(dist, 'assets')
const get = async (path) => {
  const answer = await fetch(`${base}/${path}`, { signal: AbortSignal.timeout(30_000) })
  if (!answer.ok) throw new Error(`${path}: HTTP ${answer.status}`)
  return answer
}

const own = readdirSync(folder).sort()
const built = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
// One key a line: the migration check of the next deploy reads "commit" with sed.
writeFileSync(
  join(dist, 'version.json'),
  `${JSON.stringify({ commit, version, built, assets: own }, null, 1)}\n`,
)

let live = []
try {
  live = (await (await get(`version.json?nocache=${Date.now()}`)).json()).assets ?? []
} catch (error) {
  console.log(`::warning::The live release's files are not kept: ${error.message}`)
}
let kept = 0
for (const name of live) {
  // Only plain file names: the list comes from the network.
  if (!/^[\w-][\w.-]*$/.test(name) || existsSync(join(folder, name))) continue
  try {
    writeFileSync(
      join(folder, name),
      Buffer.from(await (await get(`assets/${name}`)).arrayBuffer()),
    )
    kept += 1
  } catch (error) {
    console.log(`::warning::${error.message}`)
  }
}
console.log(`${own.length} files in this release, ${kept} kept from the live one.`)
