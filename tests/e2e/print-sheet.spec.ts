// QR sheets for public places (office#40; server#65, #70): print a sheet for
// a public route (a print_sheet row; the QR code holds the short-code link
// with ?src=<sheet id>), download the PDF and the QR code alone, see scans
// in totals, change the code (old sheets stop working), and no button on a
// private route. Needs server migrations 20261209100000 and 20261210100000
// in the local database. The route is labelled "e2e …" and deleted
// afterwards (its sheets go with it; the short code stays as a tombstone,
// since codes are never reused).
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { api, asUser, E2E_LABEL_PREFIX, OPERATOR_ID, select, tokenOf } from './local-supabase'
import { OWNER_STATE } from './global-setup'

test.describe.configure({ mode: 'serial' })
test.use({ storageState: OWNER_STATE })

const routeName = `${E2E_LABEL_PREFIX}公開便 ${Date.now()}`
const label = `${E2E_LABEL_PREFIX}ロビー 1階`
let routeId = ''

async function cleanUp() {
  await api(`/rest/v1/route?name->>ja=like.${encodeURIComponent(`${E2E_LABEL_PREFIX}*`)}&operator_id=eq.${OPERATOR_ID}`, { method: 'DELETE' })
}

async function activeCode(): Promise<string> {
  const [row] = await select<{ code: string }>('public_code', `route_id=eq.${routeId}&revoked_at=is.null&select=code`)
  return row!.code
}

test.beforeAll(async () => {
  await cleanUp()
  // As the owner: the route's checks run functions only staff may call.
  const res = await asUser(await tokenOf(OWNER_STATE), '/rest/v1/route', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ operator_id: OPERATOR_ID, name: { ja: routeName }, visibility: 'public', active: true }),
  })
  expect(res.ok, await res.clone().text()).toBe(true)
  routeId = (await res.json())[0].id
})

test.afterAll(cleanUp)

test('print a sheet for a public route: short-code link with ?src, PDF, PNG, scans, new code', async ({ page }) => {
  await page.goto(`/routes/${routeId}`)
  const card = page.getByTestId('public-qr')
  await expect(card).toContainText('ロビーや停留所に貼るQRコードを印刷できます')
  const code = await activeCode()
  expect(code).toMatch(/^[0-9a-hjkmnp-tv-z]{7}$/)
  await expect(page.getByTestId('public-codes')).toContainText(`buspilot.org/r/${code}`)

  await page.getByTestId('print-route').click()
  await page.getByTestId('sheet-label').locator('input').fill(label)
  await page.getByTestId('sheet-create').click()
  await expect(page.getByTestId('sheet-preview')).toBeVisible()

  const [sheet] = await select<{ id: string, code: string, label: string }>('print_sheet', `route_id=eq.${routeId}&select=id,code,label`)
  expect(sheet).toMatchObject({ code, label })

  // A6 PDF, named by code and sheet, never by operator.
  await page.getByTestId('sheet-size').getByLabel('A6（はがきくらい）').check()
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByTestId('sheet-pdf').click()])
  expect(pdf.suggestedFilename()).toBe(`buspilot-r-${code}-${sheet!.id}-a6.pdf`)
  const bytes = readFileSync((await pdf.path())!)
  expect(bytes.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4')
  expect(bytes.toString('latin1')).toContain('/MediaBox [0 0 297.64 419.53]')

  const [png] = await Promise.all([page.waitForEvent('download'), page.getByTestId('sheet-png').click()])
  expect(png.suggestedFilename()).toBe(`buspilot-r-${code}-${sheet!.id}-qr.png`)
  expect(readFileSync((await png.path())!).subarray(1, 4).toString('latin1')).toBe('PNG')

  if (process.env.E2E_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/print-sheet-dialog-ja.png` })
  await page.getByTestId('sheet-done').click()

  // Scans in totals (written by the engine; here by the test).
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo' }).format(new Date())
  await api('/rest/v1/print_sheet_scan', { method: 'POST', body: JSON.stringify({ sheet_id: sheet!.id, operator_id: OPERATOR_ID, day: today, scans: 7 }) })
  await page.reload()
  const row = page.getByTestId(`sheet-${sheet!.id}`)
  await expect(row).toContainText(label)
  await expect(row.getByTestId('sheet-total')).toHaveText('7')
  await expect(row.getByTestId('sheet-state')).toHaveText('使えます')
  if (process.env.E2E_SCREENSHOT_DIR) await card.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/print-sheet-card-ja.png` })

  // A new code: the warning names the sheets that stop working.
  await page.getByTestId(`revoke-${code}`).click()
  const confirm = page.getByRole('dialog').filter({ hasText: 'コードを新しくしますか' })
  await expect(confirm).toContainText(`今のコード（buspilot.org/r/${code}）で印刷した掲示物 1 枚は`)
  if (process.env.E2E_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/print-sheet-new-code-ja.png` })
  await confirm.getByRole('button', { name: '新しくする' }).click()
  await expect(row.getByTestId('sheet-state')).toHaveText('使えません（コードを新しくしました）')
  const next = await activeCode()
  expect(next).not.toBe(code)
  await expect(page.getByTestId('public-codes')).toContainText(`buspilot.org/r/${next}`)
})

test('a private route offers no QR code and says why', async ({ page }) => {
  const res = await asUser(await tokenOf(OWNER_STATE), `/rest/v1/route?id=eq.${routeId}`, { method: 'PATCH', body: JSON.stringify({ visibility: 'invited_eta' }) })
  expect(res.ok).toBe(true)
  await page.goto(`/routes/${routeId}`)
  await expect(page.getByTestId('public-qr-private')).toHaveText('この路線は招待した利用者だけが見られるので、掲示用のQRコードはありません。利用者には招待コードを渡してください。')
  await expect(page.getByTestId('print-route')).toHaveCount(0)
  // The sheet printed while it was public is still listed, as not shown.
  await expect(page.getByTestId('print-sheets').getByTestId('sheet-state').first()).toHaveText('使えません（コードを新しくしました）')
})
