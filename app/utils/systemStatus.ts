// View model for the Status page (office#22): is every bus visible to riders
// today? Combines the engine's system check (GET /v1/staff/operators/:id/status,
// server#31, status codes only) with the open shifts and the crew's last
// check from the database. Everything here is codes; the page turns them
// into plain words (i18n keys under status.*).

/** Buspilot itself, as the engine reports it. */
export interface EngineService {
  status: 'ok' | 'degraded'
  positions: 'ok' | 'not_ready'
  database: 'ok' | 'unreachable'
  riderData: 'fresh' | 'stale' | 'not_loaded'
  push: 'available' | 'off'
}

export interface EngineVehicle {
  id: string
  followed: boolean
  shiftId?: string | null
  position?: { status: 'received' | 'old' | 'none', receivedAt: string | null, fixAt: string | null, ageS: number | null, from: string | null }
  trip?: {
    status: 'running' | 'due' | 'later' | 'none'
    reason: 'no_trip_today' | 'no_trip_left_today' | 'other_vehicles' | null
    tripInstanceId?: string
    kind?: 'scheduled' | 'live'
    routeName?: unknown
    routeShortName?: string | null
    title?: unknown
    startsAt?: string
  }
  riders?: {
    status: 'visible' | 'not_visible' | 'no_trip' | 'unknown'
    reason: 'route_inactive' | 'trip_hidden' | 'no_audience' | 'no_members' | 'not_loaded' | null
    public: boolean
    audiences: number
    members: number
    followers: number
  }
}

export interface EngineStatus {
  v: number
  generatedAt: string
  service: EngineService
  vehicles: EngineVehicle[]
}

export interface ShiftCheckResult {
  v: number
  status: 'ok' | 'warn'
  items: Record<string, 'ok' | 'warn' | 'skipped'>
  first?: string | null
}

export interface OpenShiftRow {
  id: string
  vehicle_id: string | null
  started_at: string
  started_by: string | null
  shift_crew: { user_id: string, role: 'driver' | 'assistant', left_at: string | null }[]
  /** One row per shift; PostgREST embeds it as a list (composite foreign key). */
  shift_check: ShiftCheckRow[] | ShiftCheckRow | null
}

export interface ShiftCheckRow {
  checked_at: string
  status: 'ok' | 'warn'
  result: ShiftCheckResult
}

export interface VehicleRow {
  id: string
  name: string
}

/** What Buspilot itself says, worst first; empty: working normally. */
export type ServiceProblem = 'unreachable' | 'not_ready' | 'database' | 'rider_data' | 'push'

/**
 * - `unreachable`: Office could not reach the engine (network, or the engine is down).
 * - otherwise the engine's own warnings.
 */
export function serviceProblems(service: EngineService | null, unreachable: boolean): ServiceProblem[] {
  if (unreachable || !service) return ['unreachable']
  const out: ServiceProblem[] = []
  if (service.positions !== 'ok') out.push('not_ready')
  if (service.database !== 'ok') out.push('database')
  if (service.riderData !== 'fresh') out.push('rider_data')
  if (service.push !== 'available') out.push('push')
  return out
}

/** One problem on a bus, with what to do (i18n key status.problem.<kind>). */
export type VehicleProblem =
  | 'no_position' // a trip runs or is due, and no recent position
  | 'no_shift' // a trip runs or is due, and nobody started a shift (and no position)
  | 'riders_no_audience'
  | 'riders_no_members'
  | 'riders_route_inactive'
  | 'riders_trip_hidden'
  | 'check_warn' // the crew's check found something

export interface VehicleStatusRow {
  vehicleId: string
  name: string
  /** Not followed by the engine (inactive, or not loaded yet) or the engine is unreachable. */
  known: boolean
  shift: { id: string, since: string, driverId: string | null, assistantIds: string[] } | null
  position: { status: 'received' | 'old' | 'none', ageS: number | null } | null
  trip: EngineVehicle['trip'] | null
  riders: 'yes' | 'no' | 'no_trip' | 'unknown'
  ridersReason: string | null
  members: number
  followers: number
  check: { at: string, status: 'ok' | 'warn', first: string | null, warnings: string[] } | null
  problems: VehicleProblem[]
}

/** Check items in the order the crew app shows them. */
export const CHECK_ITEMS = ['location', 'connection', 'battery', 'received', 'trip', 'riders'] as const

function checkOf(s: OpenShiftRow | undefined): VehicleStatusRow['check'] {
  const raw = s?.shift_check
  const c = Array.isArray(raw) ? raw[0] : raw
  if (!c) return null
  const items = c.result?.items ?? {}
  const warnings = CHECK_ITEMS.filter(k => items[k] === 'warn')
  return { at: c.checked_at, status: c.status, first: c.result?.first ?? warnings[0] ?? null, warnings }
}

/**
 * One row per active vehicle (by name), problems first. A vehicle with a
 * running or due trip gets the problems that need someone now; riders'
 * visibility problems show whenever a trip is next today.
 */
export function buildStatusRows(
  vehicles: readonly VehicleRow[],
  shifts: readonly OpenShiftRow[],
  engine: EngineStatus | null,
): VehicleStatusRow[] {
  const byVehicle = new Map((engine?.vehicles ?? []).map(v => [v.id, v]))
  const shiftByVehicle = new Map(shifts.filter(s => s.vehicle_id).map(s => [s.vehicle_id as string, s]))
  const rows = vehicles.map((v): VehicleStatusRow => {
    const e = byVehicle.get(v.id)
    const s = shiftByVehicle.get(v.id)
    const crew = (s?.shift_crew ?? []).filter(c => c.left_at === null)
    const known = !!e?.followed
    const trip = known ? e?.trip ?? null : null
    const riders = known && e?.riders
      ? (e.riders.status === 'visible' ? 'yes' : e.riders.status === 'not_visible' ? 'no' : e.riders.status)
      : 'unknown'
    const position = known && e?.position ? { status: e.position.status, ageS: e.position.ageS } : null
    const check = checkOf(s)
    const problems: VehicleProblem[] = []
    const now = trip?.status === 'running' || trip?.status === 'due'
    if (now && position && position.status !== 'received') problems.push(s ? 'no_position' : 'no_shift')
    if (riders === 'no' && e?.riders?.reason) {
      const map: Record<string, VehicleProblem> = {
        no_audience: 'riders_no_audience',
        no_members: 'riders_no_members',
        route_inactive: 'riders_route_inactive',
        trip_hidden: 'riders_trip_hidden',
      }
      const p = map[e.riders.reason]
      if (p) problems.push(p)
    }
    if (check?.status === 'warn') problems.push('check_warn')
    return {
      vehicleId: v.id,
      name: v.name,
      known,
      shift: s
        ? {
            id: s.id,
            since: s.started_at,
            driverId: crew.find(c => c.role === 'driver')?.user_id ?? s.started_by,
            assistantIds: crew.filter(c => c.role === 'assistant').map(c => c.user_id),
          }
        : null,
      position,
      trip,
      riders,
      ridersReason: e?.riders?.reason ?? null,
      members: e?.riders?.members ?? 0,
      followers: e?.riders?.followers ?? 0,
      check,
      problems,
    }
  })
  return rows.sort((a, b) => Number(b.problems.length > 0) - Number(a.problems.length > 0) || a.name.localeCompare(b.name, 'ja'))
}

/** Whole minutes for "2 min ago" (0 below a minute). */
export function minutesAgo(ageS: number | null): number | null {
  return ageS === null ? null : Math.floor(ageS / 60)
}

/**
 * The engine's base URL: NUXT_PUBLIC_ENGINE_URL, else derived from the
 * positions URL (…/v1/positions), which Office already has for the phone
 * setup QR code. Empty: not configured.
 */
export function engineBaseUrl(engineUrl: string, positionsUrl: string): string {
  const explicit = engineUrl.trim().replace(/\/+$/, '')
  if (explicit) return explicit
  const m = /^(https?:\/\/[^?#]+?)\/v1\/positions\/?$/.exec(positionsUrl.trim())
  return m?.[1] ?? ''
}
