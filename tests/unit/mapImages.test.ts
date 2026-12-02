import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import brand from '../../app/assets/brand/colors.json'
import { contrastRatio } from '../../app/utils/color'
import { ARROW_COLORS, MARKERS, arrowImage } from '../../app/utils/mapImages'

describe('arrowImage (office#46)', () => {
  it('keeps the brand rule on the primaries: white on light primary, dark on dark primary', () => {
    expect(arrowImage(brand.light.primary)).toBe('bp-arrow-white')
    expect(arrowImage(brand.dark.primary)).toBe('bp-arrow-dark')
  })

  it('picks by the route colour, not by the screen colours', () => {
    // The blue demo route (docs/screenshots/map-style-ja-dark.png): white.
    expect(arrowImage('1E6FD9')).toBe('bp-arrow-white')
    expect(arrowImage('#1e6fd9')).toBe('bp-arrow-white')
    expect(arrowImage('B42335')).toBe('bp-arrow-white') // red
    expect(arrowImage('1B2633')).toBe('bp-arrow-white') // navy
    expect(arrowImage('F8B500')).toBe('bp-arrow-dark') // yamabuki
    expect(arrowImage('FFE600')).toBe('bp-arrow-dark') // yellow
    expect(arrowImage('9AD3F0')).toBe('bp-arrow-dark') // light blue
    expect(arrowImage('FFFFFF')).toBe('bp-arrow-dark')
  })

  // WCAG asks 3:1 for graphics; white and the dark stroke always give more
  // than 4:1, so 4 catches a lighter dark stroke.
  it('reaches 4:1 on any route colour (WCAG non-text contrast needs 3:1)', () => {
    for (let r = 0; r <= 255; r += 17) {
      for (let g = 0; g <= 255; g += 17) {
        for (let b = 0; b <= 255; b += 17) {
          const hex = [r, g, b].map(c => c.toString(16).padStart(2, '0')).join('')
          expect(contrastRatio(hex, ARROW_COLORS[arrowImage(hex)]), hex).toBeGreaterThanOrEqual(4)
        }
      }
    }
  })

  it('names the stroke colours of the chevron files', () => {
    for (const name of ['bp-arrow-white', 'bp-arrow-dark'] as const) {
      const svg = readFileSync(new URL(`../../public${MARKERS[name].url}`, import.meta.url), 'utf8')
      expect(svg, name).toContain(`stroke="${ARROW_COLORS[name]}"`)
    }
  })
})
