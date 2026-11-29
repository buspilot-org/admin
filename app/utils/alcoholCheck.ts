// Alcohol check kinds (server#36): office staff choose per operator between
// a short self-declaration and the full legal record. The server keeps the
// setting on the operator and rebuilds the alcohol check checklists
// (create_alcohol_check_template). Records are kept 1 year either way.

export const ALCOHOL_KINDS = ['short', 'full'] as const
export type AlcoholKind = typeof ALCOHOL_KINDS[number]

/** Short check: "I have not drunk alcohol in the last N hours", N in this range. */
export const ALCOHOL_HOURS_MIN = 1
export const ALCOHOL_HOURS_MAX = 48
/** The server's default (operator.alcohol_check_hours). */
export const ALCOHOL_HOURS_DEFAULT = 12

export interface AlcoholSetting {
  kind: AlcoholKind
  hours: number
}

export function asAlcoholKind(value: unknown): AlcoholKind {
  return value === 'short' ? 'short' : 'full'
}

/** Whole hours in range, from what was typed; null when not valid. */
export function parseAlcoholHours(value: unknown): number | null {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : ''
  if (!/^\d+$/.test(text)) return null
  const n = Number(text)
  return n >= ALCOHOL_HOURS_MIN && n <= ALCOHOL_HOURS_MAX ? n : null
}

/**
 * Whether saving would change anything: a missing checklist is created, a
 * different kind rebuilds both, different hours matter only for the short
 * check.
 */
export function alcoholSettingChanged(saved: AlcoholSetting, draft: AlcoholSetting, missingChecklists: boolean): boolean {
  if (missingChecklists) return true
  if (saved.kind !== draft.kind) return true
  return draft.kind === 'short' && saved.hours !== draft.hours
}
