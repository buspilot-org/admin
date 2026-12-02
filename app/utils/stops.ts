// Stops on their own (office#50): distances, nearby stops, a stop's
// position as text for the database, and saving the stop list of a route
// pattern (server RPC save_pattern_stops, office#57).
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

/** The stop list as `save_pattern_stops` takes it (server#75): in order, numbers as loaded. */
export function patternStopsPayload(edited: readonly EditedPatternStop[]) {
  return edited.map(e => ({
    stop_sequence: e.from,
    stop_id: e.stop_id,
    arrival_offset: e.arrival_offset,
    departure_offset: e.departure_offset,
  }))
}

/**
 * What a failed save means for staff (server#77 error codes), as an i18n key
 * under `patterns.saveError`; null: show the error as it is.
 * - changed: someone else saved the pattern since it was loaded (reload);
 * - gone: the pattern was deleted meanwhile;
 * - routeGone: the route of a new pattern was deleted meanwhile;
 * - stopGone: one of the chosen stops was deleted meanwhile;
 * - tripRunning: a trip of the pattern is running (times and stops added at
 *   the end are fine);
 * - notAllowed: only owners and editors change patterns;
 * - timeOrder: a time before the one of the stop before.
 */
export type PatternSaveError = 'changed' | 'gone' | 'routeGone' | 'stopGone' | 'tripRunning' | 'notAllowed' | 'timeOrder'

export function patternSaveError(err: unknown): PatternSaveError | null {
  if (!err || typeof err !== 'object') return null
  const { code, message } = err as { code?: unknown, message?: unknown }
  const text = typeof message === 'string' ? message : ''
  switch (code) {
    case '40001': return 'changed'
    case '22023': return /changed since it was loaded/.test(text) ? 'changed' : null
    case 'P0002':
      if (/^stop not found/.test(text)) return 'stopGone'
      if (/^route not found/.test(text)) return 'routeGone'
      return /^pattern not found/.test(text) ? 'gone' : null
    case '55006': return 'tripRunning'
    case '42501': return 'notAllowed'
    case '23514': return 'timeOrder'
    default: return null
  }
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
