import { expect, test } from '@playwright/test'
import { E2E_LOGIN_EMAIL } from './local-supabase'
import { signIn } from './sign-in'

// office#31: the first and last stop are marked 始発 / 終点 next to the stop
// list, and the route map loads the brand markers (start, destination,
// direction arrow) without errors.
test('route page: 始発 and 終点, map with the route markers', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  // MapLibre reports layer and expression errors on the console; the
  // basemap's own warnings are not ours.
  page.on('console', (m) => {
    if (m.type() === 'error' && /route-|bp-/.test(m.text())) errors.push(m.text())
  })
  const markers: string[] = []
  page.on('response', (r) => {
    if (r.url().includes('/markers/') && r.ok()) markers.push(new URL(r.url()).pathname)
  })

  await signIn(page, E2E_LOGIN_EMAIL)
  await page.goto('/routes')
  await page.getByRole('link', { name: /朝便A/ }).click()

  const rows = page.getByTestId('pattern-stops').locator('tbody tr')
  await expect(rows.first().getByTestId('end-start')).toHaveText('始発')
  await expect(rows.last().getByTestId('end-destination')).toHaveText('終点')
  await expect(page.getByTestId('end-start')).toHaveCount(1)
  await expect(page.getByTestId('end-destination')).toHaveCount(1)

  await expect(page.locator('.route-map canvas')).toBeVisible()
  await expect.poll(() => markers.sort()).toEqual(expect.arrayContaining([
    '/markers/destination.svg',
    '/markers/route-arrow.svg',
    '/markers/start.svg',
    '/markers/stop.svg',
  ]))
  expect(errors).toEqual([])
})
