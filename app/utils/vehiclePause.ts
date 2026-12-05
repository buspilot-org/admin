// Paused vehicles and the declared bus count (office#88, server#168).
// Pauses are local dates (YYYY-MM-DD) in the operator's time zone, both
// days included; paused_until null means "until ended". A paused vehicle
// still drives: pausing only says it does not count for the plan. Up to 3
// days a month run while paused don't count; from the fourth day it counts
// for that month.
import { addDays } from './calendar'

export interface VehiclePause {
  id: string
  vehicle_id: string
  paused_from: string
  paused_until: string | null
}

/** The columns the vehicles page reads (vehicle_pause). */
export const PAUSE_COLUMNS = 'id, vehicle_id, paused_from, paused_until'

/** Days a paused vehicle may run in a month without counting. */
export const FREE_DAYS_WHILE_PAUSED = 3

/** The declared bus count: 0 to 10000 (operator_bus_count check). */
export const MAX_DECLARED_BUSES = 10000

export type PauseState = 'paused' | 'upcoming'

/**
 * The pause that matters today for one vehicle: the one covering today, or
 * else the next one that starts later. Finished pauses are history.
 */
export function relevantPause(pauses: readonly VehiclePause[], vehicleId: string, today: string): { pause: VehiclePause, state: PauseState } | null {
  const own = pauses.filter(p => p.vehicle_id === vehicleId && (p.paused_until === null || p.paused_until >= today))
  const current = own.find(p => p.paused_from <= today)
  if (current) return { pause: current, state: 'paused' }
  const next = own.filter(p => p.paused_from > today).sort((a, b) => a.paused_from.localeCompare(b.paused_from))[0]
  return next ? { pause: next, state: 'upcoming' } : null
}

/**
 * The last day to send to end_vehicle_pause() when the owner ends a pause
 * now: a running pause ends yesterday (the vehicle counts again from today);
 * one that has not started (or starts today) is cancelled by ending it the
 * day before it begins.
 */
export function endNowLastDay(pause: VehiclePause, today: string): string {
  return pause.paused_from < today ? addDays(today, -1) : addDays(pause.paused_from, -1)
}

/** Whether ending the pause now cancels it (it has not begun before today). */
export function endNowCancels(pause: VehiclePause, today: string): boolean {
  return pause.paused_from >= today
}

export interface PauseForm {
  from: string
  until: string
}

export type PauseFormProblem = 'fromMissing' | 'fromPast' | 'untilBeforeFrom' | null

/** What is wrong with a new pause, in the order the owner would fix it. */
export function pauseFormProblem(form: PauseForm, today: string): PauseFormProblem {
  if (!form.from) return 'fromMissing'
  if (form.from < today) return 'fromPast'
  if (form.until && form.until < form.from) return 'untilBeforeFrom'
  return null
}

/** Parses the declared bus count field: a whole number 0–10000, or null. */
export function parseBusCount(input: string): number | null {
  // NFKC: full-width digits typed with a Japanese input method (３ → 3).
  const s = input.normalize('NFKC').trim()
  if (!/^\d{1,5}$/.test(s)) return null
  const n = Number(s)
  return n <= MAX_DECLARED_BUSES ? n : null
}

/** A pause that overlaps another pause of the vehicle (23P01). */
export function isPauseOverlap(err: unknown): boolean {
  return !!err && typeof err === 'object' && (err as { code?: unknown }).code === '23P01'
}

/** A date the server refused (23514: in the past, end before start, pause over). */
export function isPauseDateRefused(err: unknown): boolean {
  return !!err && typeof err === 'object' && (err as { code?: unknown }).code === '23514'
}

export interface MonthUsage {
  vehicle_id: string
  vehicle_name: string
  active: boolean
  paused_days: number
  days_run: number
  days_run_while_paused: number
  counts: boolean
}

/** How many vehicles count in the month. */
export function countingVehicles(rows: readonly MonthUsage[]): number {
  return rows.filter(r => r.counts).length
}

/**
 * Why a vehicle counts or not, for the usage table: a key under
 * vehicles.usage.why.
 */
export function usageReason(row: MonthUsage, daysInMonth: number): 'retiredUnused' | 'retiredRan' | 'pausedFree' | 'pausedOver' | 'available' {
  if (row.paused_days === daysInMonth) return row.days_run_while_paused > FREE_DAYS_WHILE_PAUSED ? 'pausedOver' : 'pausedFree'
  if (!row.active) return row.days_run > 0 ? 'retiredRan' : 'retiredUnused'
  return 'available'
}

/** Days in the month of a YYYY-MM-DD date. */
export function daysInMonth(date: string): number {
  const [y, m] = date.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

/** A paused vehicle close to or past its free days this month (office#94). */
export interface PausedRunNotice {
  vehicleId: string
  name: string
  /** A retired (inactive) vehicle: no advice about regular use. */
  active: boolean
  /** near: one more day and it counts; over: it counts this month. */
  kind: 'near' | 'over'
}

/**
 * Vehicles paused on every day of the month that ran while paused on
 * exactly FREE_DAYS_WHILE_PAUSED days (near) or more (over). Only a vehicle
 * paused all month has free days (server#168, usageReason), so others get
 * no notice.
 */
export function pausedRunNotices(rows: readonly MonthUsage[], daysInMonth: number): PausedRunNotice[] {
  const out: PausedRunNotice[] = []
  for (const r of rows) {
    const reason = usageReason(r, daysInMonth)
    const kind = reason === 'pausedOver' ? 'over' : reason === 'pausedFree' && r.days_run_while_paused === FREE_DAYS_WHILE_PAUSED ? 'near' : null
    if (kind) out.push({ vehicleId: r.vehicle_id, name: r.vehicle_name, active: r.active, kind })
  }
  return out
}
