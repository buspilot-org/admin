// Stops on their own (office#50): distances, nearby stops, a stop's
// position as text for the database, and the plan for saving the stop list
// of a route pattern.
import type { LngLat } from './wkb'

/** Existing stops closer than this are named when a new stop is placed. */
export const NEARBY_METRES = 50

const EARTH_RADIUS = 6_371_008.8

/** Great-circle distance in metres. */
export function distanceMetres(a: LngLat, b: LngLat): number {
  const rad = Math.PI / 180
  const dLat = (b[1] - a[1]) * rad
  const dLng = (b[0] - a[0]) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Rounded for staff: "8 m", "40 m", "1.2 km". */
export function formatDistance(metres: number): string {
  if (metres < 10) return `${Math.max(0, Math.round(metres))} m`
  if (metres < 1000) return `${Math.round(metres / 10) * 10} m`
  return `${(metres / 1000).toFixed(1)} km`
}

export interface Located { id: string, coordinates: LngLat | null }

/**
 * Stops by distance from `point`, nearest first; stops without a location
 * last (in their given order). `within` keeps only those closer than it.
 */
export function byDistance<S extends Located>(stops: readonly S[], point: LngLat | null, within = Infinity): (S & { distance: number | null })[] {
  const withDistance = stops.map(s => ({ ...s, distance: point && s.coordinates ? distanceMetres(point, s.coordinates) : null }))
  if (!point) return within === Infinity ? withDistance : []
  return withDistance
    .filter(s => within === Infinity || (s.distance !== null && s.distance < within))
    .map((s, i) => ({ s, i }))
    .sort((a, b) => (a.s.distance ?? Infinity) - (b.s.distance ?? Infinity) || a.i - b.i)
    .map(x => x.s)
}

/** A position for a geography column, as PostGIS reads it (longitude first). */
export function pointText([lng, lat]: LngLat): string {
  return `SRID=4326;POINT(${lng} ${lat})`
}

export function validLngLat(p: unknown): p is LngLat {
  return Array.isArray(p) && p.length === 2
    && Number.isFinite(p[0]) && Number.isFinite(p[1])
    && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90
}

// ---------------------------------------------------------------------------
// Saving a pattern's stop list

export interface SavedPatternStop {
  stop_sequence: number
  stop_id: string
  arrival_offset: number
  departure_offset: number
  dist_along_shape: number | null
}

/** One row of the edited list. `from` is the stop_sequence it had when loaded, null for a stop added now. */
export interface EditedPatternStop {
  from: number | null
  stop_id: string
  /** Seconds from trip start. */
  arrival_offset: number
  departure_offset: number
}

export interface PatternSavePlan {
  /** stop_sequence values to delete first. */
  remove: number[]
  /** Kept rows whose stop_sequence changes: move out of the way (to `parked`), then to `to`. */
  moves: { from: number, parked: number, to: number }[]
  /** Every row of the new list with its final stop_sequence (upserted last). */
  rows: SavedPatternStop[]
}

/**
 * How to turn the saved rows into the edited list without dropping what
 * hangs on a kept row: rider follows point to (pattern, stop_sequence) and
 * move with it (on update cascade, server#73 makes them stop-based). Kept
 * rows are renumbered through parked numbers above every used one, as the
 * primary key does not allow two rows on one number at any moment.
 * New numbering is 1, 2, 3 … in list order.
 */
export function planPatternSave(saved: readonly SavedPatternStop[], edited: readonly EditedPatternStop[]): PatternSavePlan {
  const bySeq = new Map(saved.map(r => [r.stop_sequence, r]))
  const kept = new Set<number>()
  for (const e of edited) {
    if (e.from === null) continue
    if (!bySeq.has(e.from)) throw new Error(`unknown stop_sequence ${e.from}`)
    if (kept.has(e.from)) throw new Error(`stop_sequence ${e.from} listed twice`)
    kept.add(e.from)
  }
  const remove = saved.map(r => r.stop_sequence).filter(s => !kept.has(s)).sort((a, b) => a - b)
  const top = Math.max(0, edited.length, ...saved.map(r => r.stop_sequence))
  const moves: PatternSavePlan['moves'] = []
  const rows = edited.map((e, i): SavedPatternStop => {
    const to = i + 1
    const old = e.from === null ? null : bySeq.get(e.from)!
    if (old && old.stop_sequence !== to) moves.push({ from: old.stop_sequence, parked: top + 1 + moves.length, to })
    return {
      stop_sequence: to,
      stop_id: e.stop_id,
      arrival_offset: e.arrival_offset,
      departure_offset: e.departure_offset,
      // Metres along the line stay right for the same stop; unknown for a new one.
      dist_along_shape: old && old.stop_id === e.stop_id ? old.dist_along_shape : null,
    }
  })
  return { remove, moves, rows }
}

/** Problems with an edited list, as i18n keys (none: ready to save). */
export function patternProblems(edited: readonly EditedPatternStop[]): ('tooFew' | 'timeOrder' | 'sameStopTwiceInARow')[] {
  const problems: ('tooFew' | 'timeOrder' | 'sameStopTwiceInARow')[] = []
  if (edited.length < 2) problems.push('tooFew')
  let last = -1
  let ordered = true
  for (const e of edited) {
    if (e.arrival_offset < 0 || e.departure_offset < e.arrival_offset || e.arrival_offset < last) ordered = false
    last = e.departure_offset
  }
  if (!ordered) problems.push('timeOrder')
  if (edited.some((e, i) => i > 0 && edited[i - 1]!.stop_id === e.stop_id)) problems.push('sameStopTwiceInARow')
  return problems
}
