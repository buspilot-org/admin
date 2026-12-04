import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_MAP_STYLE_URL } from '../../app/utils/mapStyle'
import {
  DEFAULT_STYLE_ORIGINS,
  DEFAULT_STYLE_TEMPLATE,
  getJson,
  mapOriginsOrFallback,
  retryable,
} from '../../scripts/map-origins.mjs'

// No network: every test passes its own fetch and a wait that returns at once.
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body })
const status = (code: number) => ({ ok: false, status: code, json: async () => ({}) })
const timeout = () => Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })

function fakeFetch(answers: Record<string, Array<unknown>>) {
  const calls: string[] = []
  const fetch = vi.fn(async (url: string) => {
    calls.push(url)
    const queue = answers[url]
    if (!queue?.length) throw new Error(`unexpected request ${url}`)
    const next = queue.length > 1 ? queue.shift() : queue[0]
    if (next instanceof Error) throw next
    return next
  })
  return { fetch, calls }
}

const quiet = { wait: async () => {}, log: () => {} }

describe('retryable', () => {
  it('retries timeouts, network errors, 429 and 5xx, not other 4xx', () => {
    expect(retryable(timeout())).toBe(true)
    expect(retryable(new TypeError('fetch failed'))).toBe(true)
    expect(retryable({ status: 429 })).toBe(true)
    expect(retryable({ status: 503 })).toBe(true)
    expect(retryable({ status: 404 })).toBe(false)
    expect(retryable({ status: 403 })).toBe(false)
  })
})

describe('getJson', () => {
  const url = 'https://example.org/style.json'

  it('tries again after a timeout and a 503, with growing waits', async () => {
    const { fetch, calls } = fakeFetch({ [url]: [timeout(), status(503), ok({ version: 8 })] })
    const waits: number[] = []
    const json = await getJson(url, { fetch, log: () => {}, wait: async (ms: number) => { waits.push(ms) }, backoffMs: 100 })
    expect(json).toEqual({ version: 8 })
    expect(calls).toHaveLength(3)
    expect(waits).toEqual([100, 200])
  })

  it('gives up after the last try with the last error', async () => {
    const { fetch, calls } = fakeFetch({ [url]: [timeout()] })
    await expect(getJson(url, { fetch, ...quiet, tries: 3 })).rejects.toThrow(/timeout/)
    expect(calls).toHaveLength(3)
  })

  it('fails at once on a 404', async () => {
    const { fetch, calls } = fakeFetch({ [url]: [status(404)] })
    await expect(getJson(url, { fetch, ...quiet })).rejects.toThrow(`${url}: HTTP 404`)
    expect(calls).toHaveLength(1)
  })

  it('gives each try its own timeout signal', async () => {
    const { fetch } = fakeFetch({ [url]: [ok({})] })
    await getJson(url, { fetch, ...quiet })
    expect(fetch.mock.calls[0]![1]).toHaveProperty('signal')
  })
})

describe('mapOriginsOrFallback', () => {
  const styleUrls = ['ja', 'en'].flatMap(lang => ['', '-dark'].map(dark => `https://buspilot.org/maps/styles/buspilot-${lang}${dark}.json`))
  const style = {
    version: 8,
    glyphs: 'https://buspilot.org/maps/fonts/{fontstack}/{range}.pbf',
    sprite: 'https://buspilot.org/maps/sprites/buspilot',
    sources: { osm: { type: 'vector', url: 'https://tiles.example.net/tiles.json' } },
  }
  const tileJson = { tiles: ['https://tiles.example.net/{z}/{x}/{y}.pbf'] }

  it('keeps the default template in step with the app', () => {
    expect(DEFAULT_STYLE_TEMPLATE).toBe(DEFAULT_MAP_STYLE_URL)
  })

  it('uses the hosts read from the style when it answers, after retries', async () => {
    const answers: Record<string, unknown[]> = Object.fromEntries(styleUrls.map(u => [u, [ok(style)]]))
    answers[styleUrls[0]!] = [timeout(), ok(style)]
    answers['https://tiles.example.net/tiles.json'] = [status(502), ok(tileJson)]
    const { fetch } = fakeFetch(answers)
    const result = await mapOriginsOrFallback(DEFAULT_STYLE_TEMPLATE, { fetch, ...quiet })
    expect(result).toEqual({ origins: ['https://buspilot.org', 'https://tiles.example.net'], fallback: null })
  })

  it('falls back to the known hosts with a warning when the default style keeps timing out', async () => {
    const { fetch } = fakeFetch(Object.fromEntries(styleUrls.map(u => [u, [timeout()]])))
    const log = vi.fn()
    const result = await mapOriginsOrFallback(DEFAULT_STYLE_TEMPLATE, { fetch, wait: async () => {}, log })
    expect(result.origins).toEqual(DEFAULT_STYLE_ORIGINS)
    expect(result.fallback).toBeInstanceOf(Error)
    const warning = log.mock.calls.map(c => c[0]).find((m: string) => m.includes('WARNING'))
    expect(warning).toContain(DEFAULT_STYLE_ORIGINS.join(' '))
  })

  it('does not fall back when the default style answers 404', async () => {
    const { fetch } = fakeFetch(Object.fromEntries(styleUrls.map(u => [u, [status(404)]])))
    await expect(mapOriginsOrFallback(DEFAULT_STYLE_TEMPLATE, { fetch, ...quiet })).rejects.toThrow(/HTTP 404/)
  })

  it('does not fall back for a custom style', async () => {
    const custom = 'https://maps.example.com/style.json'
    const { fetch } = fakeFetch({ [custom]: [timeout()] })
    await expect(mapOriginsOrFallback(custom, { fetch, ...quiet })).rejects.toThrow(/timeout/)
  })
})
