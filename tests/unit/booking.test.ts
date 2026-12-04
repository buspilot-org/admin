import { describe, expect, it } from 'vitest'
import {
  addMonths,
  bookingsOnDay,
  canWriteLog,
  daysRange,
  formatSpan,
  isClashError,
  overlaps,
  parseLogNumber,
  vehicleColor,
  viewDays,
  weekStart,
} from '../../app/utils/booking'

const TZ = 'Asia/Tokyo'
// 2026-12-04 is a Friday.
const b = (id: string, vehicle: string, start: string, end: string, extra: Record<string, unknown> = {}) => ({
  id, vehicle_id: vehicle, starts_at: start, ends_at: end, cancelled_at: null as string | null, ...extra,
})

describe('calendar days', () => {
  it('starts weeks on Monday', () => {
    expect(weekStart('2026-12-04')).toBe('2026-11-30')
    expect(weekStart('2026-11-30')).toBe('2026-11-30')
    expect(weekStart('2026-12-06')).toBe('2026-11-30')
  })

  it('moves by months from the 1st', () => {
    expect(addMonths('2026-12-31', 1)).toBe('2027-01-01')
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-01')
  })

  it('gives a week, the month as whole weeks, and the month alone', () => {
    expect(viewDays('week', '2026-12-04')).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])
    const grid = viewDays('month', '2026-12-04')
    expect(grid[0]).toBe('2026-11-30')
    expect(grid.at(-1)).toBe('2027-01-03')
    expect(grid.length % 7).toBe(0)
    const list = viewDays('list', '2026-12-04')
    expect(list[0]).toBe('2026-12-01')
    expect(list.at(-1)).toBe('2026-12-31')
  })

  it('covers the days from local midnight to midnight', () => {
    const { from, to } = daysRange(['2026-12-04', '2026-12-05'], TZ)
    expect(from.toISOString()).toBe('2026-12-03T15:00:00.000Z')
    expect(to.toISOString()).toBe('2026-12-05T15:00:00.000Z')
  })
})

describe('overlaps and the no-overlap error', () => {
  it('treats spans as [start, end): touching ends do not overlap', () => {
    expect(overlaps('2026-12-04T00:00:00Z', '2026-12-04T08:00:00Z', '2026-12-04T08:00:00Z', '2026-12-04T09:00:00Z')).toBe(false)
    expect(overlaps('2026-12-04T00:00:00Z', '2026-12-04T08:01:00Z', '2026-12-04T08:00:00Z', '2026-12-04T09:00:00Z')).toBe(true)
  })

  it('recognises the no-overlap error', () => {
    expect(isClashError({ code: '23P01', message: 'conflicting key value violates exclusion constraint "vehicle_booking_no_overlap"' })).toBe(true)
    expect(isClashError({ code: '23514' })).toBe(false)
    expect(isClashError(null)).toBe(false)
  })
})

describe('days and spans', () => {
  // 12/4 08:00–17:00 JST, and 12/4 20:00 – 12/6 10:00 JST.
  const day = b('d', 'v1', '2026-12-03T23:00:00Z', '2026-12-04T08:00:00Z')
  const long = b('l', 'v1', '2026-12-04T11:00:00Z', '2026-12-06T01:00:00Z')

  it('puts a booking on every local day it touches', () => {
    expect(bookingsOnDay([long, day], '2026-12-04', TZ).map(x => x.id)).toEqual(['d', 'l'])
    expect(bookingsOnDay([long, day], '2026-12-05', TZ).map(x => x.id)).toEqual(['l'])
    expect(bookingsOnDay([long, day], '2026-12-07', TZ)).toEqual([])
  })

  it('formats spans with dates in the operator time zone', () => {
    expect(formatSpan(day, TZ)).toBe('12/4 08:00–17:00')
    expect(formatSpan(long, TZ)).toBe('12/4 20:00–12/6 10:00')
  })

  it('formats the part of one day', () => {
    expect(formatSpan(long, TZ, { day: '2026-12-04' })).toBe('20:00–')
    expect(formatSpan(long, TZ, { day: '2026-12-05', allDay: 'all day' })).toBe('all day')
    expect(formatSpan(long, TZ, { day: '2026-12-06' })).toBe('–10:00')
    expect(formatSpan(day, TZ, { day: '2026-12-04' })).toBe('08:00–17:00')
  })

  it('shows an end at midnight as 24:00 of that day', () => {
    const toMidnight = b('m', 'v1', '2026-12-03T15:00:00Z', '2026-12-04T15:00:00Z')
    expect(formatSpan(toMidnight, TZ)).toBe('12/4 00:00–24:00')
    expect(bookingsOnDay([toMidnight], '2026-12-05', TZ)).toEqual([])
  })

  it('shows days covered from 00:00 or until 24:00 over several days as all day', () => {
    // 12/4 00:00 – 12/6 24:00 JST
    const days = b('w', 'v1', '2026-12-03T15:00:00Z', '2026-12-06T15:00:00Z')
    expect(formatSpan(days, TZ, { day: '2026-12-04', allDay: 'all day' })).toBe('all day')
    expect(formatSpan(days, TZ, { day: '2026-12-06', allDay: 'all day' })).toBe('all day')
    // One day, 00:00–10:00: not "–10:00".
    const morning = b('x', 'v1', '2026-12-03T15:00:00Z', '2026-12-04T01:00:00Z')
    expect(formatSpan(morning, TZ, { day: '2026-12-04' })).toBe('00:00–10:00')
  })
})

describe('trip log', () => {
  const now = new Date('2026-12-04T10:00:00Z')
  const started = { kind: 'booking' as const, cancelled_at: null, starts_at: '2026-12-04T00:00:00Z', driver_id: 'me' }

  it('is for started, active bookings, by a booker or the driver', () => {
    expect(canWriteLog(started, 'me', false, now)).toBe(true)
    expect(canWriteLog(started, 'other', false, now)).toBe(false)
    expect(canWriteLog(started, 'other', true, now)).toBe(true)
    expect(canWriteLog({ ...started, starts_at: '2026-12-05T00:00:00Z' }, 'me', true, now)).toBe(false)
    expect(canWriteLog({ ...started, cancelled_at: '2026-12-04T01:00:00Z' }, 'me', true, now)).toBe(false)
    expect(canWriteLog({ ...started, kind: 'block', driver_id: null }, 'me', true, now)).toBe(false)
    expect(canWriteLog({ ...started, driver_id: null }, null, false, now)).toBe(false)
  })

  it('reads numbers with one decimal, empty as none', () => {
    expect(parseLogNumber('', 100)).toBeNull()
    expect(parseLogNumber(' 12.5 ', 100)).toBe(12.5)
    expect(parseLogNumber('12,5', 100)).toBe(12.5)
    expect(parseLogNumber('１２．５', 100)).toBe(12.5)
    expect(parseLogNumber('12.55', 100)).toBeUndefined()
    expect(parseLogNumber('-1', 100)).toBeUndefined()
    expect(parseLogNumber('101', 100)).toBeUndefined()
    expect(parseLogNumber('abc', 100)).toBeUndefined()
  })
})

it('gives each vehicle a colour, repeating after the palette', () => {
  expect(vehicleColor(0)).toBe(vehicleColor(10))
  expect(vehicleColor(0)).not.toBe(vehicleColor(1))
  expect(vehicleColor(-1)).toBeTruthy()
})
