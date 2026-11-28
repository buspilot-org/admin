import { describe, expect, it } from 'vitest'
import { encode, QrCodeDataType } from 'uqr'
import { brandQr } from '../../app/utils/brandQr'

// The real format: 10 characters in two groups (server invite_codes).
const URL = 'https://buspilot.org/join#code=ABCDE-FGHJK'

describe('brandQr (brand QR board)', () => {
  it('uses error correction level H and a 4-module quiet zone', () => {
    const qr = brandQr(URL)
    const h = encode(URL, { ecc: 'H', border: 4 })
    expect(qr.size).toBe(h.size)
    expect(qr.svg).toContain(`viewBox="0 0 ${h.size} ${h.size}"`)
    // Smaller than level H would need.
    expect(encode(URL, { ecc: 'M', border: 4 }).size).toBeLessThanOrEqual(h.size)
  })

  it('draws dark #1B2633 modules on white, finder centres in asagi, and the symbol', () => {
    const { svg } = brandQr(URL)
    expect(svg).toContain('fill="#FFFFFF"')
    expect(svg).toContain('fill="#1B2633"')
    expect(svg).toContain('fill="#00777F"')
    // The yamabuki bus dot of the Arrival symbol.
    expect(svg).toContain('fill="#F8B500"')
    expect(svg).not.toMatch(/fill="(black|#000000|#000)"/)
  })

  it('keeps no module inside the quiet zone', () => {
    const { svg, size } = brandQr(URL)
    const modules = svg.match(/<path d="([^"]*)" fill="#1B2633"\/>/)![1]!
    for (const m of modules.matchAll(/M(\d+) (\d+)h(\d+)/g)) {
      const [x, y, w] = [Number(m[1]), Number(m[2]), Number(m[3])]
      expect(x).toBeGreaterThanOrEqual(4)
      expect(y).toBeGreaterThanOrEqual(4)
      expect(x + w).toBeLessThanOrEqual(size - 4)
      expect(y).toBeLessThan(size - 4)
    }
  })

  it('never hides a function pattern, for every URL length an invite can have', () => {
    for (let length = 20; length <= 150; length++) {
      const value = `https://buspilot.org/join#code=${'A'.repeat(Math.max(0, length - 31))}`.slice(0, length)
      const { size, logoModules } = brandQr(value)
      const qr = encode(value, { ecc: 'H', border: 4 })
      if (logoModules === 0) {
        expect(qr.version, `length ${length}`).toBeGreaterThanOrEqual(7)
        continue
      }
      const start = (size - logoModules) / 2 - 1
      let hiddenData = 0
      let data = 0
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const type = qr.types[y]![x]
          if (type === QrCodeDataType.Data) data++
          const hidden = x >= start && x < start + logoModules + 2 && y >= start && y < start + logoModules + 2
          if (!hidden) continue
          expect(type, `length ${length} at ${x},${y}`).toBe(QrCodeDataType.Data)
          hiddenData++
        }
      }
      expect(hiddenData / data, `length ${length}`).toBeLessThan(0.15)
    }
  })

  it('the default invite URL keeps the symbol', () => {
    expect(brandQr(URL).logoModules).toBeGreaterThan(0)
  })

  it('covers well under the 30 % that level H restores', () => {
    const { size, logoModules } = brandQr(URL)
    const inner = size - 8
    const covered = (logoModules + 2) ** 2 / inner ** 2
    expect(covered).toBeLessThan(0.1)
    expect(logoModules % 2).toBe(1)
  })
})
