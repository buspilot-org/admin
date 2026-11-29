import { describe, expect, it } from 'vitest'
import { alcoholSettingChanged, asAlcoholKind, parseAlcoholHours } from '../../app/utils/alcoholCheck'

describe('asAlcoholKind', () => {
  it('reads short, and anything else as the full record', () => {
    expect(asAlcoholKind('short')).toBe('short')
    expect(asAlcoholKind('full')).toBe('full')
    expect(asAlcoholKind(null)).toBe('full')
    expect(asAlcoholKind('medium')).toBe('full')
  })
})

describe('parseAlcoholHours', () => {
  it('accepts whole hours from 1 to 48', () => {
    expect(parseAlcoholHours('8')).toBe(8)
    expect(parseAlcoholHours(' 12 ')).toBe(12)
    expect(parseAlcoholHours(1)).toBe(1)
    expect(parseAlcoholHours('48')).toBe(48)
  })
  it('refuses empty, out of range, fractions and other text', () => {
    for (const v of ['', '0', '49', '7.5', '-3', 'abc', '1e1', null, undefined]) expect(parseAlcoholHours(v)).toBeNull()
  })
})

describe('alcoholSettingChanged', () => {
  const short8 = { kind: 'short' as const, hours: 8 }
  const full12 = { kind: 'full' as const, hours: 12 }
  it('is unchanged for the same setting', () => {
    expect(alcoholSettingChanged(short8, short8, false)).toBe(false)
    expect(alcoholSettingChanged(full12, full12, false)).toBe(false)
  })
  it('changes with the kind', () => {
    expect(alcoholSettingChanged(full12, { kind: 'short', hours: 12 }, false)).toBe(true)
    expect(alcoholSettingChanged(short8, { kind: 'full', hours: 8 }, false)).toBe(true)
  })
  it('counts the hours only for the short check', () => {
    expect(alcoholSettingChanged(short8, { kind: 'short', hours: 12 }, false)).toBe(true)
    expect(alcoholSettingChanged(full12, { kind: 'full', hours: 8 }, false)).toBe(false)
  })
  it('always saves when a checklist is missing', () => {
    expect(alcoholSettingChanged(full12, full12, true)).toBe(true)
  })
})
