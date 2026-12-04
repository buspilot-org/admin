// Vehicle booking calendar (office#86, server#156): who uses which of the
// operator's own vehicles when, and when a vehicle is away (inspection,
// repairs). Days are local dates (YYYY-MM-DD) in the operator's time zone;
// bookings are [starts_at, ends_at) instants.
import { addDays, weekdayIndex } from './calendar'
import { dateInTimeZone, formatClock, zonedInstant } from './time'

export type BookingKind = 'booking' | 'block'

export interface Booking {
  id: string
  vehicle_id: string
  kind: BookingKind
  starts_at: string
  ends_at: string
  purpose: string
  driver_id: string | null
  contact: string | null
  cancelled_at: string | null
  log_km: number | null
  log_fuel_litres: number | null
  log_notes: string | null
  logged_at: string | null
  logged_by: string | null
}

/** The columns the calendar reads (vehicle_booking). */
export const BOOKING_COLUMNS = 'id, vehicle_id, kind, starts_at, ends_at, purpose, driver_id, contact, cancelled_at, log_km, log_fuel_litres, log_notes, logged_at, logged_by'

/** Purpose and contact: at most 200 characters (vehicle_booking checks). */
export const BOOKING_TEXT_MAX = 200
/** Trip log notes: at most 2000 characters. */
export const BOOKING_NOTES_MAX = 2000
/** A booking spans at most 400 days (vehicle_booking_span_limit). */
export const BOOKING_MAX_DAYS = 400

/** The Monday of the week that holds `date`. */
export function weekStart(date: string): string {
  return addDays(date, -weekdayIndex(date))
}

export function monthStart(date: string): string {
  return `${date.slice(0, 7)}-01`
}

/** The 1st of the month `n` months after the month of `date`. */
export function addMonths(date: string, n: number): string {
  const [y, m] = date.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10)
}

export type CalendarView = 'week' | 'month' | 'list'

/**
 * The days a view shows around `anchor`: a week from Monday; a month as
 * whole weeks (Monday to Sunday) for the grid; the list shows the month's
 * days only.
 */
export function viewDays(view: CalendarView, anchor: string): string[] {
  if (view === 'week') return Array.from({ length: 7 }, (_, i) => addDays(weekStart(anchor), i))
  const first = monthStart(anchor)
  const next = addMonths(anchor, 1)
  if (view === 'list') {
    const days: string[] = []
    for (let d = first; d < next; d = addDays(d, 1)) days.push(d)
    return days
  }
  const days: string[] = []
  const end = addDays(weekStart(addDays(next, -1)), 7)
  for (let d = weekStart(first); d < end; d = addDays(d, 1)) days.push(d)
  return days
}

/** The instants a list of days covers: from the first day's midnight to the midnight after the last. */
export function daysRange(days: readonly string[], timeZone: string): { from: Date, to: Date } {
  return {
    from: zonedInstant(days[0]!, 0, timeZone),
    to: zonedInstant(addDays(days[days.length - 1]!, 1), 0, timeZone),
  }
}

/** Whether [aStart, aEnd) and [bStart, bEnd) overlap (touching ends do not). */
export function overlaps(aStart: string | Date, aEnd: string | Date, bStart: string | Date, bEnd: string | Date): boolean {
  return new Date(aStart).getTime() < new Date(bEnd).getTime() && new Date(bStart).getTime() < new Date(aEnd).getTime()
}

/** The bookings that touch local day `date`, by start time. */
export function bookingsOnDay<T extends Pick<Booking, 'starts_at' | 'ends_at'>>(bookings: readonly T[], date: string, timeZone: string): T[] {
  const from = zonedInstant(date, 0, timeZone)
  const to = zonedInstant(addDays(date, 1), 0, timeZone)
  return bookings
    .filter(b => overlaps(b.starts_at, b.ends_at, from, to))
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
}

/**
 * A booking's span for people, with its date: "12/4 08:00–17:00" on one
 * day, "12/4 08:00–12/6 17:00" over several days. With `day`, the
 * part of that day: "08:00–" when it goes on, "–17:00" when it started
 * earlier, and `allDay` when it covers the whole day.
 */
export function formatSpan(
  b: Pick<Booking, 'starts_at' | 'ends_at'>,
  timeZone: string,
  opts: { day?: string, allDay?: string } = {},
): string {
  const start = new Date(b.starts_at)
  const end = new Date(b.ends_at)
  const startDate = dateInTimeZone(start, timeZone)
  // An end at midnight belongs to the day before for people ("until 24:00").
  const endDate = dateInTimeZone(new Date(end.getTime() - 1), timeZone)
  const endClock = endsAtMidnight(end, timeZone) ? '24:00' : formatClock(end, timeZone)
  if (opts.day) {
    const startsBefore = startDate < opts.day
    const endsAfter = endDate > opts.day
    if (startsBefore && endsAfter) return opts.allDay ?? '00:00–24:00'
    if (startsBefore) return `–${endClock}`
    if (endsAfter) return `${formatClock(start, timeZone)}–`
    return `${formatClock(start, timeZone)}–${endClock}`
  }
  if (startDate === endDate) return `${shortDate(startDate)} ${formatClock(start, timeZone)}–${endClock}`
  return `${shortDate(startDate)} ${formatClock(start, timeZone)}–${shortDate(endDate)} ${endClock}`
}

function endsAtMidnight(instant: Date, timeZone: string): boolean {
  return formatClock(instant, timeZone) === '00:00'
}

/** "2026-12-04" → "12/4". */
export function shortDate(date: string): string {
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`
}

/** The active bookings of `vehicleId` that overlap [from, to), apart from `exceptId`. */
export function findClashes<T extends Pick<Booking, 'id' | 'vehicle_id' | 'starts_at' | 'ends_at' | 'cancelled_at'>>(
  bookings: readonly T[],
  vehicleId: string,
  from: string,
  to: string,
  exceptId: string | null = null,
): T[] {
  return bookings
    .filter(b => b.vehicle_id === vehicleId && b.id !== exceptId && !b.cancelled_at && overlaps(b.starts_at, b.ends_at, from, to))
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
}

/** Whether a Supabase error is the no-overlap rule (SQLSTATE 23P01). */
export function isClashError(err: unknown): boolean {
  return !!err && typeof err === 'object' && (err as { code?: unknown }).code === '23P01'
}

/** Errors of the trip log (log_vehicle_booking): not started, cancelled, a block. */
export function isLogRefused(err: unknown): boolean {
  return !!err && typeof err === 'object' && (err as { code?: unknown }).code === '22023'
}

/**
 * Whether the trip log may be written now: bookings (not blocks) that are
 * not cancelled and have started, by a booker or the booking's driver
 * (log_vehicle_booking()).
 */
export function canWriteLog(b: Pick<Booking, 'kind' | 'cancelled_at' | 'starts_at' | 'driver_id'>, me: string | null, canBook: boolean, now = new Date()): boolean {
  if (b.kind !== 'booking' || b.cancelled_at) return false
  if (new Date(b.starts_at).getTime() > now.getTime()) return false
  return canBook || (!!me && b.driver_id === me)
}

/** Colours told apart in light and dark themes, one per vehicle (by position in the list). */
export const VEHICLE_COLORS = ['#1565C0', '#2E7D32', '#AD1457', '#EF6C00', '#6A1B9A', '#00838F', '#6D4C41', '#C62828', '#455A64', '#9E9D24'] as const

export function vehicleColor(index: number): string {
  return VEHICLE_COLORS[((index % VEHICLE_COLORS.length) + VEHICLE_COLORS.length) % VEHICLE_COLORS.length]!
}

/** A number typed into the trip log: empty = null; otherwise 0–max with one decimal, else undefined (invalid). */
export function parseLogNumber(input: string | number | null | undefined, max: number): number | null | undefined {
  if (input === null || input === undefined) return null
  const text = String(input).trim().replace(',', '.')
  if (text === '') return null
  if (!/^\d+(\.\d)?$/.test(text)) return undefined
  const n = Number(text)
  return n >= 0 && n <= max ? n : undefined
}
