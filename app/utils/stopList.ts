// The operator's stops with their positions and the routes that serve them
// (office#50). Staff read every stop of their operator and its location
// (server: stop_access is 3 for staff).
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '~/types/database.types'
import type { LngLat } from './wkb'
import { tryParseWkb } from './wkb'
import { fetchAllPages } from './paging'

type RouteRow = Database['public']['Tables']['route']['Row']
export type StopRoute = Pick<RouteRow, 'id' | 'name' | 'short_name' | 'color' | 'text_color' | 'visibility' | 'active'>

export interface StopItem {
  id: string
  name: unknown
  notes: unknown
  gtfs_id: string | null
  coordinates: LngLat | null
  /** Routes with a pattern that stops here, each once. */
  routes: StopRoute[]
}

interface StopRow {
  id: string
  name: unknown
  notes: unknown
  gtfs_id: string | null
  pattern_stop: { trip_pattern: { archived_at: string | null, route: StopRoute | null } | null }[]
}

export async function loadStops(supabase: SupabaseClient<Database>, operatorId: string): Promise<{ stops: StopItem[], truncated: boolean }> {
  const [s, l] = await Promise.all([
    fetchAllPages<StopRow>((from, to) => supabase
      .from('stop')
      .select('id, name, notes, gtfs_id, pattern_stop(trip_pattern(archived_at, route(id, name, short_name, color, text_color, visibility, active)))')
      .eq('operator_id', operatorId)
      .order('id')
      .range(from, to) as unknown as PromiseLike<{ data: StopRow[] | null, error: unknown }>),
    fetchAllPages<{ id: string | null, location: unknown }>((from, to) => supabase
      .from('stop_location')
      .select('id, location')
      .eq('operator_id', operatorId)
      .order('id')
      .range(from, to)),
  ])
  const where = new Map<string, LngLat>()
  for (const row of l.rows) {
    const g = tryParseWkb(row.location)
    if (row.id && g?.type === 'Point') where.set(row.id, g.coordinates)
  }
  const stops = s.rows.map((row): StopItem => {
    const routes = new Map<string, StopRoute>()
    // Patterns no longer used (archived, office#55) serve no stop: riders
    // and public pages do not see them either (server#78).
    for (const ps of row.pattern_stop) {
      if (ps.trip_pattern?.archived_at) continue
      const r = ps.trip_pattern?.route
      if (r && !routes.has(r.id)) routes.set(r.id, r)
    }
    return {
      id: row.id,
      name: row.name,
      notes: row.notes,
      gtfs_id: row.gtfs_id,
      coordinates: where.get(row.id) ?? null,
      routes: [...routes.values()],
    }
  })
  return { stops, truncated: s.truncated || l.truncated }
}

/** A stop's page and QR sheet work while an active public route serves it (server: public_routes_of_stop). */
export function isPublicStop(stop: Pick<StopItem, 'routes'>, defaultVisibility: string | null | undefined): boolean {
  return stop.routes.some(r => r.active && (r.visibility ?? defaultVisibility ?? 'invited_eta') === 'public')
}
