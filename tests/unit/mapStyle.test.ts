import { describe, expect, it } from 'vitest'
import { DEFAULT_MAP_STYLE_URL, mapStyleUrl } from '../../app/utils/mapStyle'
import { styleOrigins, styleVariants, tileJsonOrigins } from '../../scripts/map-origins.mjs'

describe('mapStyleUrl', () => {
  it('picks the Buspilot style by language and screen colours', () => {
    expect(mapStyleUrl(DEFAULT_MAP_STYLE_URL, 'ja', false)).toBe('https://buspilot.org/maps/styles/buspilot-ja.json')
    expect(mapStyleUrl(DEFAULT_MAP_STYLE_URL, 'ja', true)).toBe('https://buspilot.org/maps/styles/buspilot-ja-dark.json')
    expect(mapStyleUrl(DEFAULT_MAP_STYLE_URL, 'en', false)).toBe('https://buspilot.org/maps/styles/buspilot-en.json')
    expect(mapStyleUrl(DEFAULT_MAP_STYLE_URL, 'en', true)).toBe('https://buspilot.org/maps/styles/buspilot-en-dark.json')
  })

  it('falls back to Japanese for other locales', () => {
    expect(mapStyleUrl(DEFAULT_MAP_STYLE_URL, 'en-US', false)).toContain('buspilot-en.json')
    expect(mapStyleUrl(DEFAULT_MAP_STYLE_URL, 'de', false)).toContain('buspilot-ja.json')
  })

  it('uses a URL without placeholders as it is', () => {
    expect(mapStyleUrl('http://localhost:8765/style.json', 'en', true)).toBe('http://localhost:8765/style.json')
  })
})

describe('map origins for the Content Security Policy', () => {
  it('reads all four style variants', () => {
    expect(styleVariants(DEFAULT_MAP_STYLE_URL)).toEqual([
      'https://buspilot.org/maps/styles/buspilot-ja.json',
      'https://buspilot.org/maps/styles/buspilot-ja-dark.json',
      'https://buspilot.org/maps/styles/buspilot-en.json',
      'https://buspilot.org/maps/styles/buspilot-en-dark.json',
    ])
  })

  it('finds glyph, sprite, TileJSON and tile hosts', () => {
    const style = {
      glyphs: 'https://buspilot.org/maps/fonts/{fontstack}/{range}.pbf',
      sprite: '/maps/sprites/buspilot',
      sources: {
        openmaptiles: { type: 'vector', url: 'https://tile.openstreetmap.jp/data/planet.json' },
        extra: { type: 'raster', tiles: ['https://tiles.example/{z}/{x}/{y}.png'] },
        route: { type: 'geojson', data: {} },
      },
    }
    const { origins, tileJson } = styleOrigins(style, 'https://buspilot.org/maps/styles/buspilot-ja.json')
    expect([...origins].sort()).toEqual(['https://buspilot.org', 'https://tile.openstreetmap.jp', 'https://tiles.example'])
    expect(tileJson).toEqual(['https://tile.openstreetmap.jp/data/planet.json'])
    expect([...tileJsonOrigins({ tiles: ['https://tile.openstreetmap.jp/data/planet/{z}/{x}/{y}.pbf'] }, tileJson[0])])
      .toEqual(['https://tile.openstreetmap.jp'])
  })
})
