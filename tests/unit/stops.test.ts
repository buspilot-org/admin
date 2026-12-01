import { describe, expect, it } from 'vitest'
import {
  byDistance,
  distanceMetres,
  formatDistance,
  patternProblems,
  planPatternSave,
  pointText,
  validLngLat,
  type EditedPatternStop,
  type SavedPatternStop,
} from '../../app/utils/stops'
import { isPublicStop } from '../../app/utils/stopList'

describe('distanceMetres', () => {
  it('is zero for the same point and symmetric', () => {
    expect(distanceMetres([135.19, 34.7], [135.19, 34.7])).toBe(0)
    const a: [number, number] = [135.1953, 34.7067]
    const b: [number, number] = [135.1956, 34.6947]
    expect(distanceMetres(a, b)).toBeCloseTo(distanceMetres(b, a), 6)
  })
  it('measures about 111 m per 0.001° of latitude', () => {
    expect(distanceMetres([135, 34.7], [135, 34.701])).toBeGreaterThan(110)
    expect(distanceMetres([135, 34.7], [135, 34.701])).toBeLessThan(112)
  })
})

describe('formatDistance', () => {
  it('rounds for people', () => {
    expect(formatDistance(3.4)).toBe('3 m')
    expect(formatDistance(23)).toBe('20 m')
    expect(formatDistance(47)).toBe('50 m')
    expect(formatDistance(1234)).toBe('1.2 km')
  })
})

describe('byDistance', () => {
  const stops = [
    { id: 'far', coordinates: [135.2, 34.7] as [number, number] },
    { id: 'none', coordinates: null },
    { id: 'near', coordinates: [135.1001, 34.7] as [number, number] },
  ]
  it('puts the nearest first and stops without a location last', () => {
    expect(byDistance(stops, [135.1, 34.7]).map(s => s.id)).toEqual(['near', 'far', 'none'])
  })
  it('keeps only stops within a distance', () => {
    expect(byDistance(stops, [135.1, 34.7], 50).map(s => s.id)).toEqual(['near'])
  })
  it('keeps the order without a point', () => {
    expect(byDistance(stops, null).map(s => s.id)).toEqual(['far', 'none', 'near'])
    expect(byDistance(stops, null, 50)).toEqual([])
  })
})

describe('pointText and validLngLat', () => {
  it('writes longitude first with the SRID', () => {
    expect(pointText([135.19, 34.7])).toBe('SRID=4326;POINT(135.19 34.7)')
  })
  it('rejects positions off the globe', () => {
    expect(validLngLat([135, 34])).toBe(true)
    expect(validLngLat([200, 34])).toBe(false)
    expect(validLngLat([135, Number.NaN])).toBe(false)
    expect(validLngLat(null)).toBe(false)
  })
})

describe('planPatternSave', () => {
  const saved: SavedPatternStop[] = [
    { stop_sequence: 1, stop_id: 'a', arrival_offset: 0, departure_offset: 0, dist_along_shape: 0 },
    { stop_sequence: 2, stop_id: 'b', arrival_offset: 60, departure_offset: 60, dist_along_shape: 100 },
    { stop_sequence: 3, stop_id: 'c', arrival_offset: 120, departure_offset: 120, dist_along_shape: 200 },
  ]
  const keep = (r: SavedPatternStop): EditedPatternStop => ({ from: r.stop_sequence, stop_id: r.stop_id, arrival_offset: r.arrival_offset, departure_offset: r.departure_offset })

  it('changes nothing but times when the list is unchanged', () => {
    const plan = planPatternSave(saved, saved.map(keep))
    expect(plan.remove).toEqual([])
    expect(plan.moves).toEqual([])
    expect(plan.rows).toEqual(saved)
  })

  it('moves kept rows through parked numbers when a stop is inserted', () => {
    const edited = [keep(saved[0]!), { from: null, stop_id: 'n', arrival_offset: 30, departure_offset: 30 }, keep(saved[1]!), keep(saved[2]!)]
    const plan = planPatternSave(saved, edited)
    expect(plan.remove).toEqual([])
    // Parked numbers are above every number in use, old or new.
    expect(plan.moves).toEqual([{ from: 2, parked: 5, to: 3 }, { from: 3, parked: 6, to: 4 }])
    expect(plan.rows.map(r => [r.stop_sequence, r.stop_id, r.dist_along_shape])).toEqual([[1, 'a', 0], [2, 'n', null], [3, 'b', 100], [4, 'c', 200]])
  })

  it('removes dropped rows first and renumbers the rest', () => {
    const plan = planPatternSave(saved, [keep(saved[0]!), keep(saved[2]!)])
    expect(plan.remove).toEqual([2])
    expect(plan.moves).toEqual([{ from: 3, parked: 4, to: 2 }])
    expect(plan.rows.map(r => r.stop_sequence)).toEqual([1, 2])
  })

  it('handles a reorder and keeps a row starting at 0', () => {
    const zero = saved.map(r => ({ ...r, stop_sequence: r.stop_sequence - 1 }))
    const plan = planPatternSave(zero, [keep(zero[2]!), keep(zero[0]!), keep(zero[1]!)])
    expect(plan.moves).toEqual([{ from: 2, parked: 4, to: 1 }, { from: 0, parked: 5, to: 2 }, { from: 1, parked: 6, to: 3 }])
  })

  it('parks above the new list length too, so a parked row never meets a new one', () => {
    const one: SavedPatternStop[] = [{ stop_sequence: 1, stop_id: 'a', arrival_offset: 0, departure_offset: 0, dist_along_shape: null }]
    const edited = [
      { from: null, stop_id: 'n1', arrival_offset: 0, departure_offset: 0 },
      { from: null, stop_id: 'n2', arrival_offset: 0, departure_offset: 0 },
      { from: 1, stop_id: 'a', arrival_offset: 60, departure_offset: 60 },
    ]
    expect(planPatternSave(one, edited).moves).toEqual([{ from: 1, parked: 4, to: 3 }])
  })

  it('refuses a row listed twice or one that was never saved', () => {
    expect(() => planPatternSave(saved, [keep(saved[0]!), keep(saved[0]!)])).toThrow()
    expect(() => planPatternSave(saved, [{ from: 9, stop_id: 'x', arrival_offset: 0, departure_offset: 0 }])).toThrow()
  })

  it('works for a new pattern', () => {
    const plan = planPatternSave([], [{ from: null, stop_id: 'a', arrival_offset: 0, departure_offset: 0 }, { from: null, stop_id: 'b', arrival_offset: 60, departure_offset: 60 }])
    expect(plan).toEqual({ remove: [], moves: [], rows: [
      { stop_sequence: 1, stop_id: 'a', arrival_offset: 0, departure_offset: 0, dist_along_shape: null },
      { stop_sequence: 2, stop_id: 'b', arrival_offset: 60, departure_offset: 60, dist_along_shape: null },
    ] })
  })
})

describe('patternProblems', () => {
  const s = (stop_id: string, arrival: number, departure = arrival): EditedPatternStop => ({ from: null, stop_id, arrival_offset: arrival, departure_offset: departure })
  it('accepts a good list, including a loop back to the first stop', () => {
    expect(patternProblems([s('a', 0), s('b', 60), s('a', 120)])).toEqual([])
  })
  it('needs two stops', () => {
    expect(patternProblems([s('a', 0)])).toEqual(['tooFew'])
  })
  it('wants times that do not go back', () => {
    expect(patternProblems([s('a', 0, 120), s('b', 60)])).toEqual(['timeOrder'])
    expect(patternProblems([s('a', 60, 0), s('b', 120)])).toEqual(['timeOrder'])
  })
  it('flags the same stop twice in a row', () => {
    expect(patternProblems([s('a', 0), s('a', 60)])).toEqual(['sameStopTwiceInARow'])
  })
})

describe('isPublicStop', () => {
  const route = (visibility: string | null, active = true) => ({ id: 'r', name: {}, short_name: null, color: null, text_color: null, visibility, active }) as never
  it('is public while an active public route stops there (own setting or the operator default)', () => {
    expect(isPublicStop({ routes: [route('public')] }, 'invited_eta')).toBe(true)
    expect(isPublicStop({ routes: [route(null)] }, 'public')).toBe(true)
    expect(isPublicStop({ routes: [route('public', false)] }, 'public')).toBe(false)
    expect(isPublicStop({ routes: [route('invited_map')] }, 'public')).toBe(false)
    expect(isPublicStop({ routes: [] }, 'public')).toBe(false)
  })
})
