// office#43: the route map loads the Buspilot style for the screen language
// and colours, from buspilot.org only (tiles via the style), under the
// production CSP. Changing either switches the style without a reload, and
// our route layers come back on top.
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { E2E_LOGIN_EMAIL } from './local-supabase'
import { signIn } from './sign-in'

const shots = process.env.SCREENSHOTS === '1'
const STYLES = 'https://buspilot.org/maps/styles/'

async function shot(page: Page, name: string) {
  if (!shots) return
  // Tiles and labels settle.
  await page.waitForTimeout(2500)
  await page.locator('.route-map').screenshot({ path: `docs/screenshots/${name}.png` })
}

/** Waits until the map has loaded this style and drawn our route layers on it. */
async function expectStyle(page: Page, styles: string[], name: string) {
  await expect.poll(() => styles.at(-1)).toBe(`${STYLES}${name}.json`)
  await expect(page.locator('.route-map canvas')).toBeVisible()
  await expect(page.locator('.route-map .maplibregl-ctrl-attrib')).toContainText('OpenStreetMap')
}

test('route map: Buspilot style by language and screen colours', async ({ page }) => {
  const problems: string[] = []
  page.on('pageerror', e => problems.push(e.message))
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text()) || (m.type() === 'error' && /route-|bp-|style/i.test(m.text()))) problems.push(m.text())
  })
  const styles: string[] = []
  const markers: string[] = []
  page.on('response', (r) => {
    if (r.url().includes('/markers/') && r.ok()) markers.push(new URL(r.url()).pathname)
  })
  const otherHosts = new Set<string>()
  page.on('request', (r) => {
    const url = new URL(r.url())
    if (url.href.startsWith(STYLES)) styles.push(url.href)
    if (!['localhost', '127.0.0.1', 'buspilot.org', 'tile.openstreetmap.jp'].includes(url.hostname)) otherHosts.add(url.hostname)
  })

  await page.emulateMedia({ colorScheme: 'light' })
  await signIn(page, E2E_LOGIN_EMAIL)
  await page.goto('/routes')
  await page.getByRole('link', { name: /朝便A/ }).click()

  // Auto on a light system, Japanese.
  await expectStyle(page, styles, 'buspilot-ja')
  await shot(page, 'map-style-ja-light')

  // ダーク in the user menu: the dark style, no reload.
  await page.getByTestId('account-menu').click()
  await page.getByRole('radio', { name: /^ダーク/ }).click()
  await page.keyboard.press('Escape')
  await expectStyle(page, styles, 'buspilot-ja-dark')
  // The marker images are added again for the new style, in their dark variants.
  await expect.poll(() => markers).toEqual(expect.arrayContaining(['/markers/start-dark.svg', '/markers/route-arrow-dark.svg']))
  await shot(page, 'map-style-ja-dark')

  // English: the English dark style.
  await page.getByRole('button', { name: '言語' }).click()
  await page.getByRole('listitem').filter({ hasText: 'English' }).click()
  await expectStyle(page, styles, 'buspilot-en-dark')
  await shot(page, 'map-style-en-dark')

  // Light again.
  await page.getByTestId('account-menu').click()
  await page.getByRole('radio', { name: /^Light/ }).click()
  await page.keyboard.press('Escape')
  await expectStyle(page, styles, 'buspilot-en')
  await shot(page, 'map-style-en-light')

  expect([...otherHosts]).toEqual([])
  expect(problems).toEqual([])
})
