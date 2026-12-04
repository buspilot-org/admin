// Status (office#22): is every bus visible to riders today? The engine's
// answer (GET /v1/staff/operators/:id/status, server#31) is mocked in the
// browser; vehicles, open shifts and the crew's check come from the local
// database. Vehicles are labelled "e2e …" and removed afterwards.
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import type { EngineStatus } from '../../app/utils/systemStatus'
import { api, E2E_LABEL_PREFIX, OPERATOR_ID, select } from './local-supabase'
import { DRIVER_STATE, EDITOR_STATE } from './global-setup'

test.describe.configure({ mode: 'serial' })
test.use({ storageState: EDITOR_STATE })

const stamp = Date.now()
const okBus = `${E2E_LABEL_PREFIX}status OK ${stamp}`
const lateBus = `${E2E_LABEL_PREFIX}status late ${stamp}`
// The build's engine: positionsUrl (playwright.config.ts) without /v1/positions.
const ENGINE_STATUS = /\/v1\/staff\/operators\/[0-9a-f-]+\/status$/

let okId = ''
let lateId = ''

async function cleanUp() {
  await api(`/rest/v1/vehicle?name=like.${encodeURIComponent(`${E2E_LABEL_PREFIX}status*`)}&operator_id=eq.${OPERATOR_ID}`, { method: 'DELETE' })
}

test.beforeAll(async () => {
  await cleanUp()
  await api('/rest/v1/vehicle', {
    method: 'POST',
    body: JSON.stringify([
      { operator_id: OPERATOR_ID, name: okBus, sign_in_required: true },
      { operator_id: OPERATOR_ID, name: lateBus, sign_in_required: true },
    ]),
  })
  const rows = await select<{ id: string, name: string }>('vehicle', `name=like.${encodeURIComponent(`${E2E_LABEL_PREFIX}status*`)}&select=id,name`)
  okId = rows.find(r => r.name === okBus)!.id
  lateId = rows.find(r => r.name === lateBus)!.id
  // An open shift on the late bus whose crew check found a weak battery.
  const [editor] = await select<{ user_id: string }>('staff_role', `operator_id=eq.${OPERATOR_ID}&role=eq.editor&select=user_id&limit=1`)
  const [shift] = await api('/rest/v1/shift', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ operator_id: OPERATOR_ID, vehicle_id: lateId, vehicle_name: lateBus, started_by: editor?.user_id ?? null }),
  }) as { id: string }[]
  await api('/rest/v1/shift_check', {
    method: 'POST',
    body: JSON.stringify({
      shift_id: shift!.id,
      operator_id: OPERATOR_ID,
      status: 'warn',
      result: { v: 1, status: 'warn', items: { location: 'ok', connection: 'ok', battery: 'warn' }, first: 'battery' },
    }),
  })
})

test.afterAll(cleanUp)

function engineAnswer(): EngineStatus {
  const visible = { status: 'visible', reason: null, public: false, audiences: 1, members: 12, followers: 3 }
  const trip = { status: 'due', reason: null, forVehicle: 'own', tripInstanceId: 't', kind: 'scheduled', routeName: { ja: '朝便A', en: 'Morning A' }, routeShortName: null, title: null, startsAt: new Date(Date.now() + 10 * 60_000).toISOString() }
  return {
    v: 1,
    generatedAt: new Date().toISOString(),
    service: { status: 'degraded', positions: 'ok', database: 'ok', riderData: 'fresh', push: 'off' },
    vehicles: [
      { id: okId, followed: true, shiftId: null, position: { status: 'received', receivedAt: null, fixAt: null, ageS: 130, fixAgeS: 130, from: 'fixed_device' }, trip, riders: visible },
      { id: lateId, followed: true, shiftId: 'x', position: { status: 'old', receivedAt: null, fixAt: null, ageS: 900, fixAgeS: 900, from: 'this_shift' }, trip, riders: { ...visible, status: 'not_visible', reason: 'no_members', members: 0 } },
    ],
  }
}

async function openStatus(page: Page) {
  await page.goto('/status')
  await expect(page.getByRole('heading', { name: '運行状況', exact: true })).toBeVisible()
}

const card = (page: Page, id: string) => page.locator(`[data-testid="status-vehicle"][data-vehicle-id="${id}"]`)

test('each bus in plain words: riders can see it or what to do; Buspilot itself on top', async ({ page }) => {
  await page.route(ENGINE_STATUS, route => route.fulfill({ json: engineAnswer() }))
  await openStatus(page)

  await expect(page.getByTestId('status-service-warn')).toContainText('今は到着のお知らせが届きません')
  await expect(page.getByTestId('status-summary')).toContainText('確認が必要なバス')

  const ok = card(page, okId)
  await expect(ok.getByTestId('status-riders')).toHaveText('利用者に見えています')
  await expect(ok.getByTestId('status-position')).toHaveText(/位置: 2分前/)
  await expect(ok.getByTestId('status-trip')).toHaveText(/もうすぐ出発: 朝便A/)
  await expect(ok.getByTestId('status-problem')).toHaveCount(0)

  const late = card(page, lateId)
  await expect(late.getByTestId('status-riders')).toHaveText('利用者に見えていません')
  await expect(late.locator('[data-problem="no_position"]')).toContainText('乗務員に電話して')
  await expect(late.locator('[data-problem="riders_no_members"]')).toContainText('招待コードを利用者に配ってください')
  await expect(late.getByTestId('status-check')).toContainText('スマホの確認: 確認が必要なことがあります')
  await expect(late.getByTestId('status-check')).toContainText('電池')
  // Buses that need a look come first.
  await expect(page.getByTestId('status-vehicle').first()).toHaveAttribute('data-vehicle-id', lateId)
})

test('alerts in a dry run: its own message, not "notifications are not sent"', async ({ page }) => {
  const answer = engineAnswer()
  answer.service.push = 'dry_run'
  await page.route(ENGINE_STATUS, route => route.fulfill({ json: answer }))
  await openStatus(page)
  await expect(page.getByTestId('status-service-warn')).toContainText('到着のお知らせは試験中です')
  await expect(page.getByTestId('status-service-warn')).not.toContainText('今は到着のお知らせが届きません')
})

test('engine unreachable: a plain warning, the buses still listed', async ({ page }) => {
  await page.route(ENGINE_STATUS, route => route.abort())
  await openStatus(page)
  await expect(page.getByTestId('status-service-warn')).toContainText('Buspilot につながりません')
  await expect(card(page, okId).getByTestId('status-riders')).toHaveText('確認できません')
})

test.describe('drivers', () => {
  test.use({ storageState: DRIVER_STATE })
  test('do not see the Status page', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('link', { name: '運行状況' })).toHaveCount(0)
  })
})
