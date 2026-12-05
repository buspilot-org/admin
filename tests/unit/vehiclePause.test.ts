import { describe, expect, it } from 'vitest'
import {
  countingVehicles,
  daysInMonth,
  endNowCancels,
  endNowLastDay,
  isPauseDateRefused,
  isPauseOverlap,
  parseBusCount,
  pauseFormProblem,
  pausedRunNotices,
  relevantPause,
  usageReason,
} from '../../app/utils/vehiclePause'

const TODAY = '2026-12-05'
const p = (id: string, vehicle: string, from: string, until: string | null) => ({ id, vehicle_id: vehicle, paused_from: from, paused_until: until })

describe('relevant pause', () => {
  it('prefers the pause covering today', () => {
    const pauses = [p('a', 'v1', '2026-12-01', '2026-12-10'), p('b', 'v1', '2026-12-20', null)]
    expect(relevantPause(pauses, 'v1', TODAY)).toEqual({ pause: pauses[0], state: 'paused' })
  })

  it('treats an open pause that has begun as running', () => {
    expect(relevantPause([p('a', 'v1', '2026-11-01', null)], 'v1', TODAY)?.state).toBe('paused')
  })

  it('shows the next upcoming pause when none covers today', () => {
    const pauses = [p('c', 'v1', '2027-01-10', null), p('b', 'v1', '2026-12-20', '2026-12-31')]
    expect(relevantPause(pauses, 'v1', TODAY)).toEqual({ pause: pauses[1], state: 'upcoming' })
  })

  it('ignores finished pauses and other vehicles', () => {
    const pauses = [p('a', 'v1', '2026-11-01', '2026-12-04'), p('b', 'v2', '2026-12-01', null)]
    expect(relevantPause(pauses, 'v1', TODAY)).toBeNull()
  })

  it('counts a pause ending today as running', () => {
    expect(relevantPause([p('a', 'v1', '2026-12-01', TODAY)], 'v1', TODAY)?.state).toBe('paused')
  })
})

describe('ending a pause now', () => {
  it('ends a running pause yesterday', () => {
    const pause = p('a', 'v1', '2026-12-01', null)
    expect(endNowLastDay(pause, TODAY)).toBe('2026-12-04')
    expect(endNowCancels(pause, TODAY)).toBe(false)
  })

  it('cancels a pause that starts today or later', () => {
    expect(endNowLastDay(p('a', 'v1', TODAY, null), TODAY)).toBe('2026-12-04')
    expect(endNowCancels(p('a', 'v1', TODAY, null), TODAY)).toBe(true)
    expect(endNowLastDay(p('b', 'v1', '2026-12-20', null), TODAY)).toBe('2026-12-19')
    expect(endNowCancels(p('b', 'v1', '2026-12-20', null), TODAY)).toBe(true)
  })
})

describe('new pause form', () => {
  it('needs a first day today or later', () => {
    expect(pauseFormProblem({ from: '', until: '' }, TODAY)).toBe('fromMissing')
    expect(pauseFormProblem({ from: '2026-12-04', until: '' }, TODAY)).toBe('fromPast')
    expect(pauseFormProblem({ from: TODAY, until: '' }, TODAY)).toBeNull()
  })

  it('refuses an end before the start, accepts no end', () => {
    expect(pauseFormProblem({ from: '2026-12-10', until: '2026-12-09' }, TODAY)).toBe('untilBeforeFrom')
    expect(pauseFormProblem({ from: '2026-12-10', until: '2026-12-10' }, TODAY)).toBeNull()
    expect(pauseFormProblem({ from: '2026-12-10', until: '' }, TODAY)).toBeNull()
  })
})

describe('bus count', () => {
  it('parses whole numbers from 0 to 10000', () => {
    expect(parseBusCount(' 3 ')).toBe(3)
    expect(parseBusCount('0')).toBe(0)
    expect(parseBusCount('10000')).toBe(10000)
    expect(parseBusCount('１２')).toBe(12)
  })

  it('refuses anything else', () => {
    for (const s of ['', '-1', '1.5', '10001', 'abc', '1e2', '－１']) expect(parseBusCount(s)).toBeNull()
  })
})

describe('errors', () => {
  it('recognises overlaps and refused dates', () => {
    expect(isPauseOverlap({ code: '23P01' })).toBe(true)
    expect(isPauseOverlap({ code: '23514' })).toBe(false)
    expect(isPauseDateRefused({ code: '23514' })).toBe(true)
    expect(isPauseDateRefused(null)).toBe(false)
  })
})

describe('usage', () => {
  const row = (extra: Partial<Parameters<typeof usageReason>[0]>) => ({
    vehicle_id: 'v', vehicle_name: 'Bus', active: true, paused_days: 0, days_run: 0, days_run_while_paused: 0, counts: true, ...extra,
  })

  it('explains why a vehicle counts or not', () => {
    expect(usageReason(row({}), 31)).toBe('available')
    expect(usageReason(row({ paused_days: 31, days_run_while_paused: 3, counts: false }), 31)).toBe('pausedFree')
    expect(usageReason(row({ paused_days: 31, days_run_while_paused: 4 }), 31)).toBe('pausedOver')
    expect(usageReason(row({ paused_days: 10 }), 31)).toBe('available')
    expect(usageReason(row({ active: false, counts: false }), 31)).toBe('retiredUnused')
    expect(usageReason(row({ active: false, days_run: 1 }), 31)).toBe('retiredRan')
  })

  it('counts the vehicles that count', () => {
    expect(countingVehicles([row({}), row({ counts: false }), row({})])).toBe(2)
  })

  it('knows the days of a month', () => {
    expect(daysInMonth('2026-02-10')).toBe(28)
    expect(daysInMonth('2028-02-01')).toBe(29)
    expect(daysInMonth('2026-12-05')).toBe(31)
  })
})

describe('pausedRunNotices (office#94)', () => {
  const row = (name: string, paused: number, whilePaused: number) => ({
    vehicle_id: `id-${name}`, vehicle_name: name, active: true,
    paused_days: paused, days_run: whilePaused, days_run_while_paused: whilePaused, counts: whilePaused > 3,
  })

  it('warns on the third free day and says it counts from the fourth', () => {
    expect(pausedRunNotices([row('A', 31, 2), row('B', 31, 3), row('C', 31, 4), row('D', 31, 9)], 31)).toEqual([
      { vehicleId: 'id-B', name: 'B', active: true, kind: 'near' },
      { vehicleId: 'id-C', name: 'C', active: true, kind: 'over' },
      { vehicleId: 'id-D', name: 'D', active: true, kind: 'over' },
    ])
  })

  it('says nothing about vehicles not paused all month (they have no free days)', () => {
    expect(pausedRunNotices([row('A', 30, 5), row('B', 0, 0)], 31)).toEqual([])
  })
})
