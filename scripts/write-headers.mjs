// Writes .output/public/_headers after `nuxt generate`.
//
// Cloudflare serves the static build with these headers (Workers static
// assets read _headers like Pages does). The Content Security Policy only
// allows what the console needs:
// - scripts from this site, plus Nuxt's one inline script (the runtime config),
//   allowed by its SHA-256 hash, which is computed here from the built pages;
// - API, Realtime and Storage requests to the configured Supabase project;
// - map styles, tiles, fonts and sprites from the configured map host.
// Inline styles stay allowed: Vuetify sets its theme with a <style> element
// and style attributes.

import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const out = '.output/public'

function htmlFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === '_nuxt' ? [] : htmlFiles(path)
    return name.endsWith('.html') ? [path] : []
  })
}

// Inline scripts that CSP checks: no src attribute. That includes the import
// map (type="importmap"), which CSP treats like a script. JSON data blocks
// (application/json, application/ld+json) are not executed and need no hash.
const hashes = new Set()
for (const file of htmlFiles(out)) {
  const html = readFileSync(file, 'utf8')
  for (const [, attrs, body] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (/\bsrc=/.test(attrs)) continue
    const type = attrs.match(/\btype="([^"]*)"/)?.[1]
    if (type && /json$/.test(type)) continue
    hashes.add(`'sha256-${createHash('sha256').update(body).digest('base64')}'`)
  }
}
if (hashes.size === 0) throw new Error(`no inline script found in ${out}; did nuxt generate run?`)

function origin(url, name) {
  try {
    return new URL(url).origin
  }
  catch {
    throw new Error(`${name} is not a URL: ${JSON.stringify(url)}`)
  }
}

if (!process.env.SUPABASE_URL) throw new Error('SUPABASE_URL is not set (the build needs it too)')
const supabase = origin(process.env.SUPABASE_URL, 'SUPABASE_URL')
const realtime = supabase.replace(/^http/, 'ws')
// Same default as runtimeConfig.public.mapStyleUrl in nuxt.config.ts.
const map = origin(process.env.NUXT_PUBLIC_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/liberty', 'NUXT_PUBLIC_MAP_STYLE_URL')

const csp = [
  `default-src 'self'`,
  `script-src 'self' ${[...hashes].join(' ')}`,
  `style-src 'self' 'unsafe-inline'`,
  `img-src 'self' data: blob: ${supabase} ${map}`,
  `font-src 'self'`,
  `connect-src 'self' ${supabase} ${realtime} ${map}`,
  // MapLibre runs its workers from blob: URLs.
  `worker-src 'self' blob:`,
  `object-src 'none'`,
  `base-uri 'self'`,
  `form-action 'self'`,
  `frame-ancestors 'none'`,
].join('; ')

const headers = `# Written by scripts/write-headers.mjs after nuxt generate. Do not edit.
/*
  Content-Security-Policy: ${csp}
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()
  X-Robots-Tag: noindex

/_nuxt/*
  Cache-Control: public, max-age=31536000, immutable
`

writeFileSync(join(out, '_headers'), headers)
console.log(`wrote ${out}/_headers (${hashes.size} inline script hash${hashes.size === 1 ? '' : 'es'})`)
