import { describe, expect, it } from 'vitest'
import { formatSupportTime, grantState, openGrant, SUPPORT_TABLES, supportTableKey } from '../../app/utils/support'
import en from '../../i18n/locales/en.json'
import ja from '../../i18n/locales/ja.json'

const NOW = new Date('2026-12-05T03:00:00Z')
const grant = (id: string, until: string, ended: string | null = null) =>
  ({ id, granted_at: '2026-11-28T03:00:00Z', valid_until: until, ended_at: ended })

describe('support grants (office#96)', () => {
  it('finds the open grant: not ended and not run out', () => {
    expect(openGrant([grant('a', '2026-12-01T00:00:00Z'), grant('b', '2026-12-12T03:00:00Z'), grant('c', '2026-12-30T00:00:00Z', '2026-12-02T00:00:00Z')], NOW)?.id).toBe('b')
    expect(openGrant([grant('a', '2026-12-05T03:00:00Z')], NOW)).toBeNull()
    expect(openGrant([], NOW)).toBeNull()
  })

  it('tells how a grant ended', () => {
    expect(grantState(grant('a', '2026-12-12T00:00:00Z'), NOW)).toBe('open')
    expect(grantState(grant('a', '2026-12-01T00:00:00Z'), NOW)).toBe('expired')
    expect(grantState(grant('a', '2026-12-12T00:00:00Z', '2026-12-03T00:00:00Z'), NOW)).toBe('ended')
  })

  it('names tables in plain words, others as other settings', () => {
    expect(supportTableKey('vehicle')).toBe('vehicle')
    expect(supportTableKey('operator_slug_history')).toBe('other')
    for (const messages of [en, ja]) {
      for (const key of [...SUPPORT_TABLES, 'other']) expect((messages.support.tables as Record<string, string>)[key]).toBeTruthy()
    }
  })

  it('formats times in the operator time zone', () => {
    expect(formatSupportTime('2026-12-12T09:30:00Z', 'ja', 'Asia/Tokyo')).toBe('12月12日 18:30')
    expect(formatSupportTime('2026-12-12T09:30:00Z', 'en', 'Asia/Tokyo')).toContain('December 12')
  })
})
