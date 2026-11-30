// Screen colours: Auto / Light / Dark in the user menu (office#41), served
// like production (static build, _headers with the CSP).
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import brand from '../../app/assets/brand/colors.json' with { type: 'json' }
import { E2E_LOGIN_EMAIL } from './local-supabase'
import { signIn } from './sign-in'

const shots = process.env.SCREENSHOTS === '1'
// The browser bar colours (app/utils/themeScript.ts, THEME_COLORS).
const THEME_COLORS = { light: brand.light.primary, dark: brand.dark.background }

/** A screenshot for the pull request, after colour transitions settle. */
async function shot(page: Page, name: string) {
  if (!shots) return
  await page.waitForTimeout(800)
  await page.screenshot({ path: `docs/screenshots/${name}.png` })
}

async function closeMenu(page: Page) {
  await page.keyboard.press('Escape')
  await expect(page.getByRole('radiogroup', { name: '画面の色' })).toBeHidden()
}

/** The browser bar colour on a light and a dark system: the first matching theme-color tag. */
function bar(page: Page) {
  return page.evaluate(() => (['light', 'dark'] as const).map(scheme => [...document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')]
    .find(m => !m.media || m.media.includes(scheme))?.content))
}

async function choose(page: Page, label: string) {
  await page.getByTestId('account-menu').click()
  await page.getByRole('radio', { name: new RegExp(`^${label}`) }).click()
}

test('choose ダーク / ライト / 自動; the choice applies before the first paint', async ({ page }) => {
  const cspErrors: string[] = []
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) cspErrors.push(m.text())
  })
  await page.emulateMedia({ colorScheme: 'light' })
  await signIn(page, E2E_LOGIN_EMAIL)

  // Auto by default: the system's light theme.
  await page.getByTestId('account-menu').click()
  await expect(page.getByRole('radiogroup', { name: '画面の色' })).toBeVisible()
  await expect(page.getByRole('radio', { name: /^自動/ })).toHaveAttribute('aria-checked', 'true')
  expect(await bar(page)).toEqual([THEME_COLORS.light, THEME_COLORS.dark])
  await shot(page, 'theme-menu-light-ja')
  await closeMenu(page)

  await choose(page, 'ダーク')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('.v-application')).toHaveClass(/v-theme--dark/)
  expect(await page.evaluate(() => localStorage.getItem('buspilot_theme'))).toBe('dark')
  if (shots) {
    // Let the menu close and the colours settle, then open it for the shot.
    await page.waitForTimeout(800)
    if (await page.getByRole('radiogroup', { name: '画面の色' }).isVisible()) await closeMenu(page)
    await page.getByTestId('account-menu').click()
    await expect(page.getByRole('radiogroup', { name: '画面の色' })).toBeVisible()
    await page.waitForTimeout(400)
    await page.screenshot({ path: 'docs/screenshots/theme-menu-dark-ja.png' })
    await closeMenu(page)
  }

  // Reload: dark from the first paint. Record the theme of everything
  // painted, from before any page script runs.
  await page.addInitScript(() => {
    const seen: string[] = []
    ;(window as unknown as { seenThemes: string[] }).seenThemes = seen
    new MutationObserver(() => {
      const html = document.documentElement
      if (document.body) seen.push(`html:${html.dataset.theme ?? 'none'}`)
      // The browser bar on this light system: the first matching theme-color
      // tag, once the body starts (nothing is painted before).
      const bar = [...document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')].find(m => !m.media || m.media.includes('light'))
      if (document.body && bar) seen.push(`bar:${bar.content}`)
      const app = document.querySelector('.v-application')
      if (app) seen.push(app.classList.contains('v-theme--dark') ? 'app:dark' : 'app:light')
    }).observe(document, { childList: true, subtree: true, attributes: true })
  })
  await page.reload()
  await expect(page.getByRole('heading', { name: '今日の運行' })).toBeVisible()
  const seen = await page.evaluate(() => (window as unknown as { seenThemes: string[] }).seenThemes)
  expect(seen.length).toBeGreaterThan(0)
  expect(seen.filter(s => s === 'app:light' || s === 'html:none' || s === `bar:${THEME_COLORS.light}`)).toEqual([])
  expect(await bar(page)).toEqual([THEME_COLORS.dark, THEME_COLORS.dark])
  // Only the two tags from index.html: no second copies from the head manager.
  await expect(page.locator('meta[name=theme-color]')).toHaveCount(2)
  await shot(page, 'theme-today-dark-ja')

  // Light on a dark system stays light.
  await page.emulateMedia({ colorScheme: 'dark' })
  await choose(page, 'ライト')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('.v-application')).toHaveClass(/v-theme--light/)
  expect(await bar(page)).toEqual([THEME_COLORS.light, THEME_COLORS.light])
  await closeMenu(page)

  // Auto again: follows the (dark) system and forgets the choice.
  await choose(page, '自動')
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/)
  await expect(page.locator('.v-application')).toHaveClass(/v-theme--dark/)
  expect(await page.evaluate(() => localStorage.getItem('buspilot_theme'))).toBeNull()
  // The bar follows the system again: each tag back to its own theme.
  expect(await bar(page)).toEqual([THEME_COLORS.light, THEME_COLORS.dark])

  expect(cspErrors).toEqual([])
})
