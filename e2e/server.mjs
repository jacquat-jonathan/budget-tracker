// Serves the production build for the browser tests as the hosting does: static files, the app
// for any other path, a 404 for a missing asset, and the Content-Security-Policy of
// public/.htaccess (with the local Supabase in place of the hosted one), so a policy that would
// break the live site breaks a test.
//
// Usage: node e2e/server.mjs <dist> <port> <supabase-url>
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'

const [dist, port, supabaseUrl] = process.argv.slice(2)
const supabase = new URL(supabaseUrl).host
const policy = /^[ \t]*Header .*Content-Security-Policy "([^"]+)"/m
  .exec(readFileSync('public/.htaccess', 'utf8'))[1]
  .replaceAll('https://*.supabase.co', `http://${supabase}`)
  .replaceAll('wss://*.supabase.co', `ws://${supabase}`)
  .replace('; upgrade-insecure-requests', '') // plain http here

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
}

createServer((request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname))
  const file = extname(path) ? path : '/index.html'
  readFile(join(dist, file)).then(
    (body) => {
      response.writeHead(200, {
        'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
        'content-security-policy': policy,
      })
      response.end(body)
    },
    () => response.writeHead(404).end('not found'),
  )
}).listen(Number(port), '127.0.0.1')
