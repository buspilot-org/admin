// plugins/theme.ts starts Vuetify with the stored screen colours (office#41).
import { afterEach, describe, expect, it } from 'vitest'
import themePlugin from '~/plugins/theme'

afterEach(() => localStorage.clear())

async function startOptions(stored: string | null) {
  if (stored) localStorage.setItem('buspilot_theme', stored)
  const nuxtApp = useNuxtApp()
  const themes = { light: { dark: false }, dark: { dark: true } }
  const vuetifyOptions = { theme: { defaultTheme: 'system', themes } }
  // Its own hook registry, so the test app's Vuetify is untouched.
  const hooks: Record<string, (arg: unknown) => unknown> = {}
  await themePlugin({ ...nuxtApp, hook: (name: string, fn: (arg: unknown) => unknown) => (hooks[name] = fn) } as never)
  await hooks['vuetify:before-create']?.({ isDev: false, vuetifyOptions })
  return { theme: vuetifyOptions.theme, themes }
}

describe('theme plugin', () => {
  it('starts Vuetify dark when Dark was chosen, keeping the themes', async () => {
    const { theme, themes } = await startOptions('dark')
    expect(theme.defaultTheme).toBe('dark')
    expect(theme.themes).toBe(themes)
  })

  it('starts with the system theme for Auto and unknown values', async () => {
    expect((await startOptions(null)).theme.defaultTheme).toBe('system')
    expect((await startOptions('sepia')).theme.defaultTheme).toBe('system')
  })

  it('runs before the Vuetify plugin', () => {
    expect((themePlugin as unknown as { meta?: { enforce?: string } }).meta?.enforce ?? (themePlugin as unknown as { enforce?: string }).enforce).toBe('pre')
  })
})
