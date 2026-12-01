// office#46: the direction chevrons on the route map are white or dark by
// contrast with the route's colour, on light and dark maps alike. The test
// shows the demo route in several colours (the colour is swapped in the
// API response, the database is not touched) and checks that the map draws
// without errors. With SCREENSHOTS=1 it writes one contact sheet,
// docs/screenshots/route-arrows.png, to look at.
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { OWNER_STATE } from './global-setup'

const shots = process.env.SCREENSHOTS === '1'
const ROUTE_ID = 'd0000000-0000-4000-8000-000000000101'
// null: no colour of its own (the brand primary of the screen colours).
const COLORS: (string | null)[] = [null, '1E6FD9', 'B42335', '1B7547', 'F8B500', 'FFE600', '9AD3F0']

test.use({ storageState: OWNER_STATE, viewport: { width: 900, height: 700 }, deviceScaleFactor: 2 })

/**
 * Gives the demo route this colour in every API response that carries it.
 * Returns a counter of the rows changed, so the test knows the swap hit.
 */
async function withRouteColor(page: Page, color: string | null) {
  const swapped = { rows: 0 }
  await page.unroute('**/rest/v1/**')
  await page.route('**/rest/v1/**', async (route) => {
    const response = await route.fetch()
    const type = response.headers()['content-type'] ?? ''
    const body = type.includes('json') && response.status() === 200 ? await response.text() : ''
    if (!body) return route.fulfill({ response })
    const recolor = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(recolor)
      if (value && typeof value === 'object') {
        const entries = Object.entries(value).map(([k, v]) => [k, recolor(v)])
        const obj = Object.fromEntries(entries) as Record<string, unknown>
        if (obj.id === ROUTE_ID && 'color' in obj) {
          swapped.rows++
          obj.color = color
          if ('text_color' in obj) obj.text_color = null
        }
        return obj
      }
      return value
    }
    return route.fulfill({ response, json: recolor(JSON.parse(body)) })
  })
  return swapped
}

test('route map: chevrons by route colour, light and dark', async ({ page }) => {
  test.setTimeout(180_000)
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' && /route-|bp-/.test(m.text())) errors.push(m.text())
  })

  const cells: { scheme: string, color: string, png: string }[] = []
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    for (const color of COLORS) {
      const swapped = await withRouteColor(page, color)
      await page.goto(`/routes/${ROUTE_ID}`)
      await expect(page.locator('.route-map canvas')).toBeVisible()
      await expect(page.locator('.v-application')).toHaveClass(scheme === 'dark' ? /v-theme--dark/ : /v-theme--light/)
      // The page got the route in this colour (else every cell would show the primary).
      expect(swapped.rows, `route colour ${color}`).toBeGreaterThan(0)
      // Tiles, labels and chevrons settle; map errors show up meanwhile.
      await page.waitForTimeout(shots ? 2500 : 1000)
      if (!shots) continue
      const png = await page.locator('.route-map').screenshot()
      cells.push({ scheme, color: color ?? 'primary', png: png.toString('base64') })
    }
  }
  expect(errors).toEqual([])

  if (!shots) return
  // One sheet: a row per screen colour, a column per route colour; each
  // cell the middle of the map (where the route runs), enlarged.
  await page.unroute('**/rest/v1/**')
  await page.setViewportSize({ width: 7 * 260 + 140, height: 2 * 230 + 40 })
  await page.setContent(`<body style="margin:0;font:14px sans-serif;background:#fff">
    <table style="border-collapse:collapse">
      <tr><th></th>${COLORS.map(c => `<th style="padding:6px">${c ? `#${c}` : 'primary'}</th>`).join('')}</tr>
      ${(['light', 'dark'] as const).map(scheme => `<tr><th style="padding:6px">${scheme}</th>${cells.filter(c => c.scheme === scheme).map(c => `<td style="padding:2px"><div style="width:256px;height:200px;overflow:hidden"><img style="width:360%;margin:-56% 0 0 -125%" src="data:image/png;base64,${c.png}"></div></td>`).join('')}</tr>`).join('')}
    </table></body>`)
  await page.locator('table').screenshot({ path: 'docs/screenshots/route-arrows.png' })
})
