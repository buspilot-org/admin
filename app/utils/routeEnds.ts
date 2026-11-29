// Stop markers of a route map: the first and last stop get their own
// markers (brand README, "Map markers" → "First and last stop"), a loop
// (first stop = last stop) one "start and end" marker, the others the plain
// stop marker. A stop served twice gets one marker with both sequence
// numbers.
import type { LngLat } from './wkb'

export type RouteEnd = 'start' | 'destination' | 'loop'

/** Where a label goes relative to its marker. */
export type LabelSide = 'below' | 'above' | 'left' | 'right'

export interface RouteStop {
  sequence: number
  name: string
  /** Null for a stop without a location: it gets no marker, but still counts for which stops are the ends. */
  coordinates: LngLat | null
  /** Identifies the stop; without it, stops are matched by their position. */
  stopId?: string
}

export interface StopMarker {
  coordinates: LngLat
  /** Image name in the map style: `bp-stop`, `bp-start`, `bp-destination` or `bp-loop`. */
  icon: string
  end: RouteEnd | null
  /** "2 · 5  Name", with 始発 / 終点 on its own line above for the ends. */
  label: string
  /** Preferred label side: for the ends away from the route, else below. */
  side: LabelSide
  /** Drawing order: the ends above the other stops. */
  z: number
}

export interface EndLabels {
  start: string
  destination: string
  loop: string
}

// Stops are grouped by stop id (two stop records at the same place get a
// marker each).
const keyOf = (s: RouteStop) => s.stopId ?? s.coordinates?.join(',') ?? `#${s.sequence}`

/** The route is a loop: its first and last stop are the same stop. */
export function isLoop(stops: RouteStop[]): boolean {
  const first = stops[0]
  const last = stops[stops.length - 1]
  return stops.length > 1 && !!first && !!last && keyOf(first) === keyOf(last)
}

/** Which end of the route the stop at [index] of [count] stops is, if any. */
export function endAt(index: number, count: number, loop: boolean): RouteEnd | null {
  if (count === 0) return null
  if (index === 0) return loop ? 'loop' : 'start'
  if (index === count - 1) return loop ? 'loop' : 'destination'
  return null
}

/**
 * The side for the label of a first or last stop at [at]: away from the
 * route, opposite the neighbouring stops, so the label does not cover the
 * line or the next stop.
 */
export function labelSide(at: LngLat, neighbours: LngLat[]): LabelSide {
  const k = Math.cos((at[1] * Math.PI) / 180)
  let x = 0
  let y = 0
  for (const n of neighbours) {
    const dx = (n[0] - at[0]) * k
    const dy = n[1] - at[1]
    const len = Math.hypot(dx, dy)
    if (len === 0) continue
    x += dx / len
    y += dy / len
  }
  if (x === 0 && y === 0) return 'below'
  if (Math.abs(x) > Math.abs(y)) return x > 0 ? 'left' : 'right'
  return y > 0 ? 'below' : 'above'
}

/**
 * One marker per stop location, in pattern order of first visit. A stop that
 * is also the first or last stop takes that end's marker; if a route passes
 * its first stop again at the end it is a loop, so the ends share one
 * marker only there.
 */
export function stopMarkers(stops: RouteStop[], labels: EndLabels): StopMarker[] {
  const loop = isLoop(stops)
  const groups = new Map<string, { stop: RouteStop, coordinates: LngLat | null, sequences: number[], end: RouteEnd | null }>()
  const same = (a: LngLat, b: LngLat) => a[0] === b[0] && a[1] === b[1]
  // The nearest stop at another place, from [from] in steps of [step].
  const near = (from: number, step: number, at: LngLat) => {
    for (let i = from; i >= 0 && i < stops.length; i += step) {
      const c = stops[i]!.coordinates
      if (c && !same(c, at)) return c
    }
    return null
  }
  stops.forEach((s, i) => {
    const key = keyOf(s)
    const g = groups.get(key) ?? { stop: s, coordinates: null, sequences: [], end: null }
    g.sequences.push(s.sequence)
    g.coordinates ??= s.coordinates
    const end = endAt(i, stops.length, loop)
    // The first end found stays (on a loop both ends are 'loop').
    if (end && !g.end) g.end = end
    groups.set(key, g)
  })
  // The ends come from the whole pattern: an end stop without a location
  // gets no marker, and no other stop takes its place.
  return [...groups.values()].flatMap(({ stop, coordinates: at, sequences, end }) => {
    if (!at) return []
    const base = `${sequences.join(' · ')}  ${stop.name}`
    const neighbours = [
      end && end !== 'destination' ? near(1, 1, at) : null,
      end && end !== 'start' ? near(stops.length - 2, -1, at) : null,
    ].filter((c): c is LngLat => c !== null)
    return [{
      coordinates: at,
      icon: end ? `bp-${end}` : 'bp-stop',
      end,
      label: end ? `${labels[end]}\n${base}` : base,
      side: end ? labelSide(at, neighbours) : 'below',
      z: end ? 1 : 0,
    }]
  })
}
