// Origins a MapLibre style loads from: the style itself, its glyphs and
// sprites, and its sources (TileJSON URLs and the tile URLs in them). Used by
// write-headers.mjs, so the Content Security Policy allows the tile host the
// Buspilot style points to (today tile.openstreetmap.jp) without naming it
// in the code: a new tile host needs only a new build.

/** The style URLs for one template: ja and en, light and dark. */
export function styleVariants(template) {
  const urls = new Set()
  for (const lang of ['ja', 'en']) {
    for (const dark of ['', '-dark']) urls.add(template.replaceAll('{lang}', lang).replaceAll('{dark}', dark))
  }
  return [...urls]
}

function origin(url, base) {
  try {
    const u = new URL(url, base)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : null
  }
  catch {
    return null
  }
}

/** Origins named in one style JSON, and the TileJSON URLs still to read. */
export function styleOrigins(style, base) {
  const origins = new Set()
  const tileJson = []
  const add = (url) => {
    const o = origin(url, base)
    if (o) origins.add(o)
  }
  add(base)
  if (typeof style.glyphs === 'string') add(style.glyphs.replace(/\{[^}]+\}/g, 'x'))
  const sprites = typeof style.sprite === 'string' ? [style.sprite] : Array.isArray(style.sprite) ? style.sprite.map(s => s?.url) : []
  for (const s of sprites) if (typeof s === 'string') add(s)
  for (const source of Object.values(style.sources ?? {})) {
    if (typeof source?.url === 'string') {
      add(source.url)
      if (origin(source.url, base)) tileJson.push(new URL(source.url, base).href)
    }
    for (const t of source?.tiles ?? []) add(t.replace(/\{[^}]+\}/g, '0'))
  }
  return { origins, tileJson }
}

/** Origins in a TileJSON document (its tile URLs). */
export function tileJsonOrigins(tileJson, base) {
  const origins = new Set()
  for (const t of tileJson.tiles ?? []) {
    const o = origin(t.replace(/\{[^}]+\}/g, '0'), base)
    if (o) origins.add(o)
  }
  return origins
}

// How hard to try before the build gives up on a style or TileJSON request:
// a host that stalls once must not fail a deploy (office#82), but a stalled
// host must not hang the build for many minutes either. Four tries of up to
// 30 s each, 2 s, 4 s and 8 s apart: at most about 2 minutes per request.
export const FETCH_TRIES = 4
export const FETCH_TIMEOUT_MS = 30_000
export const FETCH_BACKOFF_MS = 2_000

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/** True for failures worth another try: timeouts, network errors, 429, 5xx. */
export function retryable(error) {
  if (typeof error?.status === 'number') return error.status === 429 || error.status >= 500
  return true // timeout, DNS or connection error, broken JSON from a cut-off response
}

/**
 * Reads one JSON document, trying again with backoff on retryable failures.
 * Options are for tests: fetch, wait between tries, and the limits above.
 */
export async function getJson(url, {
  fetch: fetchFn = globalThis.fetch,
  wait = sleep,
  tries = FETCH_TRIES,
  timeoutMs = FETCH_TIMEOUT_MS,
  backoffMs = FETCH_BACKOFF_MS,
  log = console.warn,
} = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) })
      if (!res.ok) throw Object.assign(new Error(`${url}: HTTP ${res.status}`), { status: res.status })
      return await res.json()
    }
    catch (e) {
      if (attempt >= tries || !retryable(e)) throw e
      const delay = backoffMs * 2 ** (attempt - 1)
      log(`${url}: ${e.message}; trying again in ${delay / 1000} s (${attempt}/${tries})`)
      await wait(delay)
    }
  }
}

/**
 * Reads every style variant and its TileJSON; all origins they load from.
 * Options go to getJson (for tests).
 */
export async function mapOrigins(template, options) {
  const origins = new Set()
  const tileJsonUrls = new Set()
  const styles = await Promise.all(styleVariants(template).map(async url => styleOrigins(await getJson(url, options), url)))
  for (const { origins: found, tileJson } of styles) {
    for (const o of found) origins.add(o)
    for (const tj of tileJson) tileJsonUrls.add(tj)
  }
  const tileJsons = await Promise.all([...tileJsonUrls].map(async tj => tileJsonOrigins(await getJson(tj, options), tj)))
  for (const found of tileJsons) for (const o of found) origins.add(o)
  return [...origins].sort()
}

/**
 * The hosts the default Buspilot style (DEFAULT_MAP_STYLE_URL in
 * app/utils/mapStyle.ts) loads from: the style, glyphs and sprites on
 * buspilot.org, TileJSON and tiles on tile.openstreetmap.jp. Used only when
 * the styles cannot be read at build time. Keep in step with the style
 * (buspilot-org/brand maps/); a unit test checks the default template.
 */
export const DEFAULT_STYLE_TEMPLATE = 'https://buspilot.org/maps/styles/buspilot-{lang}{dark}.json'
export const DEFAULT_STYLE_ORIGINS = ['https://buspilot.org', 'https://tile.openstreetmap.jp']

/**
 * mapOrigins, or the known hosts of the default style when its hosts keep
 * failing to answer (timeouts, network errors, 429, 5xx). A custom style has no known hosts, so its failure stays an error:
 * a policy that leaves out the tile host would block the map without a word.
 * Returns { origins, fallback } (fallback: the error that forced it, or null).
 */
export async function mapOriginsOrFallback(template, { log = console.warn, ...options } = {}) {
  try {
    return { origins: await mapOrigins(template, { log, ...options }), fallback: null }
  }
  catch (e) {
    // Only for a host that did not answer: an HTTP 404 means the style moved,
    // and the known hosts may well be wrong too.
    if (template !== DEFAULT_STYLE_TEMPLATE || !retryable(e)) throw e
    log([
      '',
      'WARNING: could not read the Buspilot map style to find its tile hosts',
      `  (${e.message}).`,
      `  The Content Security Policy uses the known hosts instead: ${DEFAULT_STYLE_ORIGINS.join(' ')}.`,
      '  If the style has moved to another tile host since, the map stays blank: build again.',
      '',
    ].join('\n'))
    return { origins: [...DEFAULT_STYLE_ORIGINS], fallback: e }
  }
}
