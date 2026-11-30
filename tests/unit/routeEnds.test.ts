import { describe, expect, it } from 'vitest'
import { endAt, isLoop, labelSide, stopMarkers, type RouteStop } from '../../app/utils/routeEnds'

const labels = { start: '始発', destination: '終点', loop: '始発・終点' }
const stop = (sequence: number, id: string, x: number): RouteStop => ({
  sequence,
  name: id.toUpperCase(),
  coordinates: [135 + x / 100, 34.7],
  stopId: id,
})

describe('stopMarkers', () => {
  it('start and destination markers on the first and last stop, labelled', () => {
    const m = stopMarkers([stop(1, 'a', 0), stop(2, 'b', 1), stop(3, 'c', 2)], labels)
    expect(m.map(x => x.icon)).toEqual(['bp-start', 'bp-stop', 'bp-destination'])
    expect(m.map(x => x.label)).toEqual(['始発\n1  A', '2  B', '終点\n3  C'])
    expect(m.map(x => x.z)).toEqual([1, 0, 1])
  })

  it('a loop gets one "start and end" marker', () => {
    const m = stopMarkers([stop(1, 'a', 0), stop(2, 'b', 1), stop(3, 'a', 0)], labels)
    expect(m.map(x => x.icon)).toEqual(['bp-loop', 'bp-stop'])
    expect(m[0]!.label).toBe('始発・終点\n1 · 3  A')
  })

  it('a stop served twice: one marker with both numbers', () => {
    const m = stopMarkers([stop(1, 'a', 0), stop(2, 'b', 1), stop(3, 'c', 2), stop(4, 'b', 1), stop(5, 'd', 3)], labels)
    expect(m.map(x => x.label)).toEqual(['始発\n1  A', '2 · 4  B', '3  C', '終点\n5  D'])
  })

  it('without stop ids, stops are matched by position', () => {
    const s = [stop(1, 'a', 0), stop(2, 'b', 1), stop(3, 'z', 0)].map(({ stopId: _, ...rest }) => rest)
    expect(isLoop(s)).toBe(true)
  })

  it('one stop: start only; none: nothing', () => {
    expect(stopMarkers([stop(1, 'a', 0)], labels).map(x => x.end)).toEqual(['start'])
    expect(stopMarkers([], labels)).toEqual([])
  })
})

describe('stopMarkers: edge cases', () => {
  it('an end stop without a location gets no marker, and no other stop takes its place', () => {
    const s = [{ ...stop(1, 'a', 0), coordinates: null }, stop(2, 'b', 1), stop(3, 'c', 2)]
    const m = stopMarkers(s, labels)
    expect(m.map(x => x.icon)).toEqual(['bp-stop', 'bp-destination'])
    const noLast = stopMarkers([stop(1, 'a', 0), stop(2, 'b', 1), { ...stop(3, 'c', 2), coordinates: null }], labels)
    expect(noLast.map(x => x.icon)).toEqual(['bp-start', 'bp-stop'])
  })

  it('a route that passes its first stop again in the middle: one start marker with both numbers', () => {
    const m = stopMarkers([stop(1, 'a', 0), stop(2, 'b', 1), stop(3, 'a', 0), stop(4, 'c', 2)], labels)
    expect(m.map(x => x.label)).toEqual(['始発\n1 · 3  A', '2  B', '終点\n4  C'])
  })

  it('a loop whose first stop is also served in the middle', () => {
    const m = stopMarkers([stop(1, 'a', 0), stop(2, 'b', 1), stop(3, 'a', 0), stop(4, 'c', 2), stop(5, 'a', 0)], labels)
    expect(m[0]!.icon).toBe('bp-loop')
    expect(m[0]!.label).toBe('始発・終点\n1 · 3 · 5  A')
  })

  it('a loop label goes away from both neighbours', () => {
    // Next stop to the north-east, previous to the south-east: label on the left.
    const at: [number, number] = [135, 34.7]
    const m = stopMarkers([
      { sequence: 1, name: 'A', coordinates: at, stopId: 'a' },
      { sequence: 2, name: 'B', coordinates: [135.01, 34.701], stopId: 'b' },
      { sequence: 3, name: 'C', coordinates: [135.01, 34.699], stopId: 'c' },
      { sequence: 4, name: 'A', coordinates: at, stopId: 'a' },
    ], labels)
    expect(m[0]!.side).toBe('left')
  })

  it('two stop records at the same place keep a marker each', () => {
    const m = stopMarkers([stop(1, 'a', 0), stop(2, 'b', 1), { ...stop(3, 'z', 1) }, stop(4, 'c', 2)], labels)
    expect(m).toHaveLength(4)
  })
})

describe('endAt', () => {
  it('first, last, loop and the stops between', () => {
    expect(endAt(0, 3, false)).toBe('start')
    expect(endAt(2, 3, false)).toBe('destination')
    expect(endAt(1, 3, false)).toBeNull()
    expect(endAt(2, 3, true)).toBe('loop')
    expect(endAt(0, 0, false)).toBeNull()
  })
})

describe('labelSide', () => {
  const at: [number, number] = [135.19, 34.69]
  it('away from the route', () => {
    expect(labelSide(at, [[135.191, 34.68]])).toBe('above')
    expect(labelSide(at, [[135.2, 34.6905]])).toBe('left')
    expect(labelSide(at, [[135.18, 34.6895]])).toBe('right')
    expect(labelSide(at, [[135.19, 34.7]])).toBe('below')
    expect(labelSide(at, [])).toBe('below')
  })
  it('the ends of a route pick their side, other stops below', () => {
    // Start at x=0 with the next stop to the east: label on the left.
    const m = stopMarkers([stop(1, 'a', 0), stop(2, 'b', 1), stop(3, 'c', 2)], labels)
    expect(m.map(x => x.side)).toEqual(['left', 'below', 'right'])
  })
})
