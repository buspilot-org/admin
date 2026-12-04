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
// 30 s each, 2 s, 4 s and 8 s apart: at most about 2¼ minutes per request.
// The styles are read together, then the TileJSON, so a build waits at most
// about 4½ minutes before it gives up or falls back.
export const FETCH_TRIES = 4
export const FETCH_TIMEOUT_MS = 30_000
export const FETCH_BACKOFF_MS = 2_000

/** Waits ms, or stops early (rejects) when signal aborts. */
function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(signal.reason)
    }, { once: true })
  })
}

/** HTTP statuses worth another try: timeout, too many requests, server errors. */
export function retryableStatus(status) {
  return status === 408 || status === 429 || status >= 500
}

/**
 * Reads one JSON document, trying again with backoff when the host did not
 * answer properly: timeouts, network errors, a cut-off body, HTTP 408, 429
 * and 5xx. Other answers (404, a body that is not JSON) fail at once. Every
 * error it throws names the URL and has retryable set (true when the host
 * kept failing, false for a final answer). Aborting signal stops it.
 * The other options are for tests: fetch, wait between tries, and the limits
 * above.
 */
export async function getJson(url, {
  fetch: fetchFn = globalThis.fetch,
  wait = sleep,
  tries = FETCH_TRIES,
  timeoutMs = FETCH_TIMEOUT_MS,
  backoffMs = FETCH_BACKOFF_MS,
  log = console.warn,
  signal,
} = {}) {
  const fail = (message, retryable, cause) => Object.assign(new Error(`${url}: ${message}`, { cause }), { retryable })
  for (let attempt = 1; ; attempt++) {
    let error
    try {
      const trySignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs)
      const res = await fetchFn(url, { signal: trySignal })
      if (!res.ok) {
        error = fail(`HTTP ${res.status}`, retryableStatus(res.status))
      }
      else {
        try {
          return await res.json()
        }
        catch (e) {
          // A complete body that is not JSON (an HTML page for a moved style)
          // is an answer; a timeout or cut-off while reading it is not.
          error = fail(e.message, !(e instanceof SyntaxError), e)
        }
      }
    }
    catch (e) {
      error = fail(e.message, true, e) // timeout, DNS or connection error
    }
    if (signal?.aborted) throw fail('stopped', false, signal.reason)
    if (attempt >= tries || !error.retryable) throw error
    const delay = backoffMs * 2 ** (attempt - 1)
    log(`${error.message}; trying again in ${delay / 1000} s (${attempt}/${tries})`)
    await wait(delay, signal)
  }
}

/**
 * Reads every style variant and its TileJSON; all origins they load from.
 * When a request fails for good, the others stop. If only a TileJSON
 * request failed, the error carries the origins the styles named in
 * styleOrigins. Options go to getJson (for tests).
 */
export async function mapOrigins(template, options = {}) {
  const stop = new AbortController()
  const get = url => getJson(url, { ...options, signal: stop.signal })
  try {
    const origins = new Set()
    const tileJsonUrls = new Set()
    const styles = await Promise.all(styleVariants(template).map(async url => styleOrigins(await get(url), url)))
    for (const { origins: found, tileJson } of styles) {
      for (const o of found) origins.add(o)
      for (const tj of tileJson) tileJsonUrls.add(tj)
    }
    try {
      const tileJsons = await Promise.all([...tileJsonUrls].map(async tj => tileJsonOrigins(await get(tj), tj)))
      for (const found of tileJsons) for (const o of found) origins.add(o)
    }
    catch (e) {
      throw Object.assign(e, { styleOrigins: [...origins].sort() })
    }
    return [...origins].sort()
  }
  finally {
    stop.abort()
  }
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
 * failing to answer (getJson's retryable errors). The known hosts are added
 * to any hosts the styles did name, so a new tile host in a style that was
 * read is kept. Nothing else falls back: a custom style has no known hosts,
 * and a 404, a page that is not JSON or a bug here may mean the known hosts
 * are wrong too. A policy that leaves out the tile host would block the map
 * without a word, so those fail the build.
 * Returns { origins, fallback } (fallback: the error that forced it, or null).
 */
export async function mapOriginsOrFallback(template, { log = console.warn, ...options } = {}) {
  try {
    return { origins: await mapOrigins(template, { log, ...options }), fallback: null }
  }
  catch (e) {
    if (template !== DEFAULT_STYLE_TEMPLATE || e.retryable !== true) throw e
    const origins = [...new Set([...(e.styleOrigins ?? []), ...DEFAULT_STYLE_ORIGINS])].sort()
    log([
      '',
      'WARNING: could not read the Buspilot map style to find its tile hosts',
      `  (${e.message}).`,
      `  The Content Security Policy uses the known hosts instead: ${origins.join(' ')}.`,
      '  If the style has moved to another tile host since, the map stays blank: build again.',
      '',
    ].join('\n'))
    return { origins, fallback: e }
  }
}
