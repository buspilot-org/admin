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

async function getJson(url) {
  // A stalled host must not hang the build for minutes.
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return res.json()
}

/** Reads every style variant and its TileJSON; all origins they load from. */
export async function mapOrigins(template) {
  const origins = new Set()
  const tileJsonUrls = new Set()
  const styles = await Promise.all(styleVariants(template).map(async url => styleOrigins(await getJson(url), url)))
  for (const { origins: found, tileJson } of styles) {
    for (const o of found) origins.add(o)
    for (const tj of tileJson) tileJsonUrls.add(tj)
  }
  const tileJsons = await Promise.all([...tileJsonUrls].map(async tj => tileJsonOrigins(await getJson(tj), tj)))
  for (const found of tileJsons) for (const o of found) origins.add(o)
  return [...origins].sort()
}
