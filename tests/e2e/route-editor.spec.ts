// The route editor saves a pattern's stops with one server call
// (save_pattern_stops, office#57) and says in plain words what to do when
// the server refuses: a trip of the pattern is running, or someone else
// saved first. A pattern no longer used is archived (office#55): hidden from
// the route page and the 時刻表 picker, shown again on request, and used
// again from there.
// Routes and stops are labelled "e2e …" and deleted afterwards.
// SCREENSHOTS=1 writes docs/screenshots/route-editor-*-{light,dark}.png.
import { expect, test, type Page } from '@playwright/test'
import { api, asUser, E2E_LABEL_PREFIX, OPERATOR_ID, select, tokenOf } from './local-supabase'
import { OWNER_STATE } from './global-setup'

test.describe.configure({ mode: 'serial' })
test.use({ storageState: OWNER_STATE })

const shots = process.env.SCREENSHOTS === '1'
const run_ = Date.now()
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo' }).format(new Date())
const routeName = `${E2E_LABEL_PREFIX}経路編集 ${run_}`
const names = ['駅前', '中央', '公園', '港'].map(n => `${E2E_LABEL_PREFIX}${n} ${run_}`)
let routeId = ''
let stopIds: string[] = []
let patternId = ''

const like = encodeURIComponent(`${E2E_LABEL_PREFIX}*`)
async function cleanUp() {
  await api(`/rest/v1/route?name->>ja=like.${like}&operator_id=eq.${OPERATOR_ID}`, { method: 'DELETE' })
  await api(`/rest/v1/stop?name->>ja=like.${like}&operator_id=eq.${OPERATOR_ID}`, { method: 'DELETE' })
}

async function asOwner(path: string, body: unknown) {
  const res = await asUser(await tokenOf(OWNER_STATE), path, {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify(body),
  })
  expect(res.ok, await res.clone().text()).toBe(true)
  const json = await res.json()
  return Array.isArray(json) ? json[0] : json
}

/** An extra trip on the pattern, made by the owner (RLS applies; no row returned, as the live trip tests do). */
async function extraTrip(): Promise<string> {
  const id = crypto.randomUUID()
  const res = await asUser(await tokenOf(OWNER_STATE), '/rest/v1/trip_instance', {
    method: 'POST',
    body: JSON.stringify({ id, operator_id: OPERATOR_ID, service_date: today(), kind: 'live', title: { ja: `${E2E_LABEL_PREFIX}臨時 ${run_}` }, pattern_id: patternId }),
  })
  expect(res.status, await res.clone().text()).toBe(201)
  return id
}

async function patchAsOwner(path: string, body: unknown) {
  const res = await asUser(await tokenOf(OWNER_STATE), path, { method: 'PATCH', body: JSON.stringify(body) })
  expect(res.ok, await res.clone().text()).toBe(true)
}

/** Saves the pattern as the owner, through the same RPC (someone else's save). */
async function saveAsOwner(stops: { seq: number | null, stop: string, at: number }[], name: string) {
  return asOwner('/rest/v1/rpc/save_pattern_stops', {
    p_pattern_id: patternId,
    p_route_id: null,
    p_name: name,
    p_stops: stops.map(s => ({ stop_sequence: s.seq, stop_id: s.stop, arrival_offset: s.at, departure_offset: s.at })),
  })
}

async function savedStops(): Promise<string[]> {
  const rows = await select<{ stop_id: string }>('pattern_stop', `pattern_id=eq.${patternId}&select=stop_id&order=stop_sequence`)
  return rows.map(r => r.stop_id)
}

/** Light and dark screenshots of the page as it is (SCREENSHOTS=1). */
async function shot(page: Page, name: string) {
  if (!shots) return
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    await page.waitForTimeout(800)
    await page.screenshot({ path: `docs/screenshots/route-editor-${name}-${scheme}.png` })
  }
  await page.emulateMedia({ colorScheme: 'light' })
}

const rows = (page: Page) => page.getByTestId('pattern-edit-stops').locator('tbody tr')

test.beforeAll(async () => {
  await cleanUp()
  routeId = (await asOwner('/rest/v1/route?select=id', { operator_id: OPERATOR_ID, name: { ja: routeName }, active: true })).id
  stopIds = []
  for (const [i, name] of names.entries()) {
    stopIds.push((await asOwner('/rest/v1/stop?select=id', {
      operator_id: OPERATOR_ID, name: { ja: name }, location: `SRID=4326;POINT(${135.19 + i * 0.002} 34.70)`,
    })).id)
  }
  patternId = await asOwner('/rest/v1/rpc/save_pattern_stops', {
    p_pattern_id: null,
    p_route_id: routeId,
    p_name: '往路',
    p_stops: stopIds.slice(0, 3).map((id, i) => ({ stop_sequence: null, stop_id: id, arrival_offset: i * 300, departure_offset: i * 300 })),
  })
})

test.afterAll(cleanUp)

test('reorder and take a stop off: one server call saves the whole list', async ({ page }) => {
  const writes: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    // Writes to the timetable tables (not the console's own bookkeeping).
    if (r.method() !== 'GET' && /^\/rest\/v1\/(trip_pattern|pattern_stop|rpc\/save_pattern_stops)/.test(path)) writes.push(`${r.method()} ${path}`)
  })
  await page.goto(`/routes/${routeId}`)
  await page.getByTestId('edit-stops').click()
  await expect(rows(page)).toHaveCount(3)
  await shot(page, 'dialog')

  // 公園 up before 中央, 中央 off, 港 added at the end.
  await rows(page).nth(2).getByRole('button', { name: '上へ' }).click()
  await rows(page).nth(2).getByRole('button', { name: 'この経路から外す' }).click()
  await page.getByTestId('nearest-stops').getByText(names[3]!).click()
  await rows(page).nth(1).locator('input').fill('5')
  await rows(page).nth(2).locator('input').fill('12')
  await page.getByTestId('pattern-save').click()
  await expect(page.getByTestId('pattern-dialog')).toBeHidden()

  expect(await savedStops()).toEqual([stopIds[0], stopIds[2], stopIds[3]])
  expect(writes).toEqual(['POST /rest/v1/rpc/save_pattern_stops'])
  await expect(page.getByTestId('pattern-stops').locator('tbody tr').nth(2)).toContainText('12分')
})

test('while a trip runs: the list stays and the dialog says what can be saved now', async ({ page }) => {
  // An extra trip on the pattern, started.
  const run = { id: await extraTrip() }
  await patchAsOwner(`/rest/v1/trip_instance?id=eq.${run.id}`, { status: 'active', started_at: new Date().toISOString() })
  try {
    await page.goto(`/routes/${routeId}`)
    await page.getByTestId('edit-stops').click()
    await expect(rows(page)).toHaveCount(3)
    await rows(page).nth(1).getByRole('button', { name: 'この経路から外す' }).click()
    await page.getByTestId('pattern-save').click()
    const problem = page.getByTestId('pattern-save-problem')
    await expect(problem).toContainText('この経路の便がいま運行中です')
    await expect(problem).toContainText('時刻の変更と、最後の停留所の後ろへの追加だけ')
    await expect(rows(page)).toHaveCount(2)
    await expect(page.getByTestId('pattern-dialog')).toBeVisible()
    expect(await savedStops()).toEqual([stopIds[0], stopIds[2], stopIds[3]])
    await shot(page, 'trip-running')

    // New times are fine while it runs.
    await page.getByRole('button', { name: 'キャンセル' }).click()
    await page.getByTestId('edit-stops').click()
    await rows(page).nth(2).locator('input').fill('15')
    await page.getByTestId('pattern-save').click()
    await expect(page.getByTestId('pattern-dialog')).toBeHidden()
    await expect(page.getByTestId('pattern-stops').locator('tbody tr').nth(2)).toContainText('15分')
  }
  finally {
    await patchAsOwner(`/rest/v1/trip_instance?id=eq.${run.id}`, { status: 'completed', ended_at: new Date().toISOString() })
  }
})

test('someone else saved first: says so and shows the latest list', async ({ page }) => {
  await page.goto(`/routes/${routeId}`)
  await page.getByTestId('edit-stops').click()
  await expect(rows(page)).toHaveCount(3)
  // Meanwhile, in another tab: 港 comes off.
  await saveAsOwner([{ seq: 1, stop: stopIds[0]!, at: 0 }, { seq: 2, stop: stopIds[2]!, at: 300 }], '往路')

  await rows(page).nth(1).locator('input').fill('6')
  await page.getByTestId('pattern-save').click()
  await expect(page.getByTestId('pattern-dialog')).toBeHidden()
  await expect(page.getByText('この経路は、ほかの人が先に変更していました')).toBeVisible()
  await expect(page.getByTestId('pattern-stops').locator('tbody tr')).toHaveCount(2)
  expect(await savedStops()).toEqual([stopIds[0], stopIds[2]])
  await shot(page, 'changed')
})

test('archive: refused while a timetable trip uses it', async ({ page }) => {
  const [calendar] = await select<{ id: string }>('service_calendar', `operator_id=eq.${OPERATOR_ID}&select=id&limit=1`)
  const trip = await asOwner('/rest/v1/trip?select=id', { operator_id: OPERATOR_ID, pattern_id: patternId, service_calendar_id: calendar!.id, start_time: 23 * 3600 + 30 * 60 })
  try {
    await page.goto(`/routes/${routeId}`)
    await page.getByTestId('edit-stops').click()
    await page.getByTestId('pattern-archive').click()
    await page.getByRole('dialog').filter({ hasText: '使わないようにしますか' }).getByRole('button', { name: '使わないようにする' }).click()
    const refused = page.getByTestId('pattern-archive-refused')
    await expect(refused).toContainText('時刻表の便がこの経路を使っています')
    await expect(refused.getByRole('link', { name: '時刻表を開く' })).toBeVisible()
    await shot(page, 'archive-refused')
    expect((await select<{ archived_at: string | null }>('trip_pattern', `id=eq.${patternId}&select=archived_at`))[0]!.archived_at).toBeNull()
  }
  finally {
    await api(`/rest/v1/trip?id=eq.${trip.id}`, { method: 'DELETE' })
  }
})

test('archive a pattern with a recorded run, show it again, use it again', async ({ page }) => {
  // A second pattern in use, so the route page still has tabs.
  await asOwner('/rest/v1/rpc/save_pattern_stops', {
    p_pattern_id: null,
    p_route_id: routeId,
    p_name: '復路',
    p_stops: [stopIds[2], stopIds[0]].map((id, i) => ({ stop_sequence: null, stop_id: id, arrival_offset: i * 300, departure_offset: i * 300 })),
  })
  // A past run: the pattern cannot be deleted, so the editor offers to stop using it.
  const past = { id: await extraTrip() }
  await patchAsOwner(`/rest/v1/trip_instance?id=eq.${past.id}`, { status: 'completed', ended_at: new Date().toISOString() })

  await page.goto(`/routes/${routeId}`)
  await page.getByRole('tab', { name: '往路' }).click()
  await page.getByTestId('edit-stops').click()
  await page.getByTestId('pattern-delete').click()
  const inUse = page.getByTestId('pattern-in-use')
  await expect(inUse).toContainText('記録を残すため、この経路は削除できません')
  await expect(inUse).toContainText('「この経路を使わない」を選んでください')
  await shot(page, 'delete-offers-archive')
  await inUse.getByTestId('pattern-archive').click()
  const confirm = page.getByRole('dialog').filter({ hasText: '使わないようにしますか' })
  await expect(confirm).toContainText('運行の記録は残り')
  // Riders' follows for this route end, and using it again does not bring them back.
  await expect(confirm).toContainText('終わった登録は戻りません')
  await shot(page, 'archive-confirm')
  await confirm.getByRole('button', { name: '使わないようにする' }).click()
  await expect(page.getByText('この経路を使わないようにしました')).toBeVisible()
  await expect(page.getByTestId('pattern-dialog')).toBeHidden()

  // Hidden: one pattern left on the page, the toggle counts the other.
  await expect(page.getByRole('tab')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '復路' })).toBeVisible()
  expect((await select<{ archived_at: string | null }>('trip_pattern', `id=eq.${patternId}&select=archived_at`))[0]!.archived_at).not.toBeNull()
  // Not in the 時刻表 picker either.
  // A link to it falls back to a pattern in use; the list does not offer it.
  await page.goto(`/schedule?pattern=${patternId}`)
  const picker = page.locator('.v-select').filter({ hasText: '経路' }).first()
  await expect(picker).toBeVisible()
  await expect(picker).not.toContainText('往路')
  await picker.click()
  await expect(page.getByRole('option', { name: new RegExp(`${routeName}.*復路`) })).toBeVisible()
  await expect(page.getByRole('option', { name: new RegExp(`${routeName}.*往路`) })).toHaveCount(0)
  await page.keyboard.press('Escape')

  await page.goto(`/routes/${routeId}`)
  await page.getByTestId('show-archived').getByRole('checkbox').check()
  await page.getByRole('tab', { name: '往路' }).click()
  await expect(page.getByTestId('pattern-archived')).toContainText('この経路は使っていません')
  await shot(page, 'archived-shown')
  await page.getByTestId('pattern-use-again').click()
  await expect(page.getByText('この経路をもう一度使えるようにしました')).toBeVisible()
  await expect(page.getByTestId('pattern-archived')).toHaveCount(0)
  expect((await select<{ archived_at: string | null }>('trip_pattern', `id=eq.${patternId}&select=archived_at`))[0]!.archived_at).toBeNull()
  await expect(page.getByTestId('show-archived')).toHaveCount(0)
})
