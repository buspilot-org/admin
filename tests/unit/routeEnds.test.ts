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
