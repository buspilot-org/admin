import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import {
  breakPieces, dayBefore, deflate, imagePdf, publicPath, rgbaToRgb, sheetFileName, sheetState, sheetUrl, shortAddress,
  summarizeScans, wrapLines, SHEET_LINE,
} from '../../app/utils/printSheet'

describe('links on printed sheets (short codes only, server#70)', () => {
  it('puts the short-code link with ?src=<sheet id> in the QR code', () => {
    expect(sheetUrl('https://buspilot.org', 'stop', '5f11dww', 'ab12cd34ef')).toBe('https://buspilot.org/s/5f11dww?src=ab12cd34ef')
    expect(sheetUrl('https://buspilot.org/', 'route', 'r5hn21b', 'x9')).toBe('https://buspilot.org/r/r5hn21b?src=x9')
    // Only the origin of the configured base counts: no other path sneaks in.
    expect(sheetUrl('https://buspilot.org/kitano/', 'route', 'r5hn21b', 'x9')).toBe('https://buspilot.org/r/r5hn21b?src=x9')
  })

  it('prints the address without ?src, for typing by hand', () => {
    expect(shortAddress('https://buspilot.org', 'stop', '5f11dww')).toBe('buspilot.org/s/5f11dww')
    expect(publicPath('route', 'r5hn21b')).toBe('/r/r5hn21b')
  })

  it('names downloads by code and sheet, without the operator', () => {
    expect(sheetFileName('stop', '5f11dww', 'ab12', 'a5')).toBe('buspilot-s-5f11dww-ab12-a5.pdf')
    expect(sheetFileName('route', 'r5hn21b', 'ab12', 'qr')).toBe('buspilot-r-r5hn21b-ab12-qr.png')
  })

  it('has the line in ja and en, and zh/ko for visitors', () => {
    expect(SHEET_LINE.ja).toBe('バスがいつ来るか、スマホで確認できます')
    expect(SHEET_LINE.en).toBe('See when the bus comes, on your phone')
    expect(Object.keys(SHEET_LINE)).toEqual(['ja', 'en', 'zh-Hans', 'zh-Hant', 'ko'])
  })
})

describe('scans per sheet (totals only)', () => {
  const rows = [
    { sheet_id: 'a', day: '2026-11-30', scans: 3 },
    { sheet_id: 'a', day: '2026-11-24', scans: 2 }, // 6 days before: in the 7 days
    { sheet_id: 'a', day: '2026-11-23', scans: 5 }, // 7 days before: only in 30
    { sheet_id: 'a', day: '2026-11-01', scans: 1 }, // 29 days before: in the 30 days
    { sheet_id: 'a', day: '2026-10-31', scans: 4 }, // 30 days before: total only
    { sheet_id: 'b', day: '2026-11-29', scans: 0 },
  ]

  it('adds up the last 7 and 30 days (counting today) and all time', () => {
    const s = summarizeScans(rows, '2026-11-30')
    expect(s.get('a')).toMatchObject({ last7: 5, last30: 11, total: 15 })
    expect(s.get('a')!.days.map(d => d.day)).toEqual(['2026-11-30', '2026-11-24', '2026-11-23', '2026-11-01', '2026-10-31'])
    expect(s.get('b')).toEqual({ last7: 0, last30: 0, total: 0, days: [] })
    expect(s.has('c')).toBe(false)
  })

  it('counts days across month and year ends', () => {
    expect(dayBefore('2027-01-03', 6)).toBe('2026-12-28')
    expect(dayBefore('2028-03-01', 1)).toBe('2028-02-29')
  })
})

describe('sheet state', () => {
  const active = new Set(['5f11dww'])
  it('works with the active code of a public route', () => expect(sheetState('5f11dww', active, true)).toBe('working'))
  it('is retired once its code was replaced', () => expect(sheetState('old0000', active, true)).toBe('retired'))
  it('is not shown while the route is not public', () => expect(sheetState('5f11dww', active, false)).toBe('not_public'))
})

describe('line breaking', () => {
  it('breaks Japanese between characters but keeps 、。 with the character before', () => {
    expect(breakPieces('来るか、スマホ')).toEqual(['来', 'る', 'か、', 'ス', 'マ', 'ホ'])
  })

  it('keeps opening brackets with the character after them', () => {
    expect(breakPieces('駅「三宮」前')).toEqual(['駅', '「三', '宮」', '前'])
  })

  it('breaks English between words', () => {
    const width = (s: string) => s.length
    expect(wrapLines('See when the bus comes, on your phone', 16, width)).toEqual(['See when the bus', 'comes, on your', 'phone'])
    expect(wrapLines('バスがいつ来るか、スマホで確認できます', 9, width)).toEqual(['バスがいつ来るか、', 'スマホで確認できま', 'す'])
  })
})

describe('imagePdf', () => {
  it('writes a one-page PDF of the paper size with the image, with a correct cross-reference table', async () => {
    const rgb = rgbaToRgb(new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255]))
    expect([...rgb]).toEqual([255, 0, 0, 0, 255, 0])
    const deflated = await deflate(rgb)
    expect([...inflateSync(deflated)]).toEqual([...rgb])

    const pdf = imagePdf({ pageWidthMm: 105, pageHeightMm: 148, pixelWidth: 2, pixelHeight: 1, deflated, title: 'Buspilot buspilot.org/s/5f11dww' })
    const text = new TextDecoder('latin1').decode(pdf)
    expect(text.startsWith('%PDF-1.4')).toBe(true)
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true)
    // A6 in points.
    expect(text).toContain('/MediaBox [0 0 297.64 419.53]')
    expect(text).toContain('/Width 2 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode')
    expect(text).toContain('/Title (Buspilot buspilot.org/s/5f11dww)')

    // Every xref offset points at its object.
    const xrefAt = Number(text.match(/startxref\n(\d+)/)![1])
    expect(text.slice(xrefAt, xrefAt + 4)).toBe('xref')
    const offsets = [...text.slice(xrefAt).matchAll(/(\d{10}) 00000 n/g)].map(m => Number(m[1]))
    expect(offsets).toHaveLength(6)
    offsets.forEach((off, i) => expect(text.slice(off, off + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`))
  })

  it('keeps the title to plain ASCII and escapes parentheses', () => {
    const pdf = imagePdf({ pageWidthMm: 10, pageHeightMm: 10, pixelWidth: 1, pixelHeight: 1, deflated: new Uint8Array(), title: '停留所 (a)' })
    expect(new TextDecoder('latin1').decode(pdf)).toContain('/Title ( \\(a\\))')
  })
})
