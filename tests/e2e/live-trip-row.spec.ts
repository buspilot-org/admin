// office#16: the Today page's live trip row shows what each kind of live trip
// has. A trip that follows a route shows the route's stop count and when it
// actually left (and the ETA of its next stop); a trip with planned stops
// shows their count and its first and last planned time.
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { plannedInput } from '../../app/utils/liveTrip'
import { dateInTimeZone } from '../../app/utils/time'
import { OWNER_STATE } from './global-setup'
import { E2E_LABEL_PREFIX, OPERATOR_ID, VEHICLE_ID, api, asUser, deleteTestLiveTrips, tokenOf } from './local-supabase'

const shots = process.env.SCREENSHOTS === '1'
const TZ = 'Asia/Tokyo'
// The demo school's route 朝便A and its pattern (6 stops), from the server seed.
const ROUTE_ID = 'd0000000-0000-4000-8000-000000000101'
const PATTERN_ID = 'd0000000-0000-4000-8000-000000000301'
const STOP_FIRST = 'd0000000-0000-4000-8000-000000000201'
const STOP_LAST = 'd0000000-0000-4000-8000-000000000205'

const minutesFromNow = (m: number) => new Date(Date.now() + m * 60_000).toISOString()

async function shot(page: Page, name: string) {
  if (!shots) return
  await page.getByTestId('live-trips').screenshot({ path: `docs/screenshots/${name}.png` })
}

test.use({ storageState: OWNER_STATE })
test.beforeAll(deleteTestLiveTrips)
test.afterAll(deleteTestLiveTrips)

test('live trip rows: route-following and planned-stop trips', async ({ page }) => {
  // Left 5 minutes ago; its service date is the day it left (Today keeps
  // yesterday's running trips, so this also holds just after midnight). The
  // planned trips are today's.
  const startedAt = minutesFromNow(-5)
  const serviceDate = dateInTimeZone(new Date(startedAt), TZ)
  const today = dateInTimeZone(new Date(), TZ)
  const nextEta = minutesFromNow(6)
  const clock = (iso: string) => plannedInput(iso, serviceDate, TZ).slice(0, 5)
  const trip = (id: string, title: string, extra: Record<string, unknown>) => ({
    id,
    operator_id: OPERATOR_ID,
    service_date: today,
    kind: 'live',
    vehicle_id: VEHICLE_ID,
    started_by: 'driver',
    // PostgREST bulk inserts need the same keys in every row.
    pattern_id: null,
    route_id: null,
    started_at: null,
    title: { ja: `${E2E_LABEL_PREFIX}${title}`, en: `${E2E_LABEL_PREFIX}${title}` },
    ...extra,
  })
  const ROUTE_TRIP = crypto.randomUUID()
  const STOPS_TRIP = crypto.randomUUID()
  const LATER_TRIP = crypto.randomUUID()
  const CANCELLED_TRIP = crypto.randomUUID()
  // As the owner (RLS applies): the secret key may not run the title check.
  const owner = await tokenOf(OWNER_STATE)
  const created = await asUser(owner, '/rest/v1/trip_instance', {
    method: 'POST',
    body: JSON.stringify([
      trip(ROUTE_TRIP, '路線どおりの試運転', { pattern_id: PATTERN_ID, route_id: ROUTE_ID, status: 'active', started_at: startedAt, service_date: serviceDate }),
      trip(STOPS_TRIP, '清水寺遠足', { status: 'planned' }),
      trip(LATER_TRIP, '出発前の路線便', { pattern_id: PATTERN_ID, route_id: ROUTE_ID, status: 'planned' }),
      trip(CANCELLED_TRIP, '運休の路線便', { pattern_id: PATTERN_ID, route_id: ROUTE_ID, status: 'cancelled' }),
    ]),
  })
  expect(created.status).toBe(201)
  await api('/rest/v1/stop_event', {
    method: 'POST',
    body: JSON.stringify([
      { operator_id: OPERATOR_ID, trip_instance_id: ROUTE_TRIP, stop_sequence: 1, state: 'departed', eta: null, arrived_at: startedAt, departed_at: startedAt },
      { operator_id: OPERATOR_ID, trip_instance_id: ROUTE_TRIP, stop_sequence: 2, state: 'approaching', eta: nextEta, arrived_at: null, departed_at: null },
      { operator_id: OPERATOR_ID, trip_instance_id: ROUTE_TRIP, stop_sequence: 3, state: 'upcoming', eta: minutesFromNow(12), arrived_at: null, departed_at: null },
    ]),
  })
  const plannedFrom = new Date(`${today}T00:00:00Z`).toISOString() // 09:00 JST
  const plannedTo = new Date(`${today}T02:30:00Z`).toISOString() // 11:30 JST
  await api('/rest/v1/trip_instance_stop', {
    method: 'POST',
    body: JSON.stringify([
      { operator_id: OPERATOR_ID, trip_instance_id: STOPS_TRIP, stop_sequence: 10, stop_id: STOP_FIRST, planned_arrival: null, planned_departure: plannedFrom },
      { operator_id: OPERATOR_ID, trip_instance_id: STOPS_TRIP, stop_sequence: 20, stop_id: STOP_LAST, planned_arrival: plannedTo, planned_departure: null },
    ]),
  })

  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  const row = (title: string) => page.getByTestId('live-trips').locator('tr', { hasText: `${E2E_LABEL_PREFIX}${title}` })

  const running = row('路線どおりの試運転')
  await expect(running.getByTestId('live-trip-stops')).toHaveText(/^\s*6\s*路線どおり\s*$/)
  await expect(running.getByTestId('live-trip-times')).toContainText(`${clock(startedAt)} 出発`)
  await expect(running.getByTestId('live-trip-times')).toContainText(`次の停留所 ${clock(nextEta)}`)

  const waiting = row('出発前の路線便')
  await expect(waiting.getByTestId('live-trip-stops')).toHaveText(/^\s*6\s*路線どおり\s*$/)
  await expect(waiting.getByTestId('live-trip-times')).toHaveText('出発後に表示')

  // A cancelled trip will not leave: no "shown once the bus leaves".
  await expect(row('運休の路線便').getByTestId('live-trip-times')).toHaveText('—')

  const planned = row('清水寺遠足')
  await expect(planned.getByTestId('live-trip-stops')).toHaveText('2')
  await expect(planned.getByTestId('live-trip-times')).toHaveText('09:00–11:30')

  await shot(page, 'live-trip-rows-ja-light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('.v-application')).toHaveClass(/v-theme--dark/)
  // The colours fade over; wait until the table is on the dark surface.
  const surface = () => page.getByTestId('live-trips').evaluate(el => getComputedStyle(el).backgroundColor)
  await expect.poll(surface).toBe('rgb(22, 36, 39)')
  await shot(page, 'live-trip-rows-ja-dark')
})
