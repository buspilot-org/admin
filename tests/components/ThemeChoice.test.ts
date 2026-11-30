// Screen colours in the user menu (office#41).
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import ThemeChoice from '~/components/ThemeChoice.vue'
import { THEME_COLORS, themeColorMeta } from '~/utils/themeScript'

beforeEach(async () => {
  await useNuxtApp().$i18n.setLocale('ja')
})

afterEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.theme
  useState('theme-mode').value = 'system'
})

function item(wrapper: Awaited<ReturnType<typeof mountSuspended>>, mode: string) {
  return wrapper.find(`[data-testid="theme-${mode}"]`)
}

describe('ThemeChoice', () => {
  it('offers 自動 / ライト / ダーク, Auto chosen by default', async () => {
    const wrapper = await mountSuspended(ThemeChoice)
    expect(wrapper.text()).toContain('画面の色')
    expect(item(wrapper, 'system').text()).toContain('自動')
    expect(item(wrapper, 'system').text()).toContain('端末の設定に合わせます')
    expect(item(wrapper, 'light').text()).toContain('ライト')
    expect(item(wrapper, 'dark').text()).toContain('ダーク')
    expect(item(wrapper, 'system').attributes('aria-checked')).toBe('true')
    expect(item(wrapper, 'dark').attributes('aria-checked')).toBe('false')
    expect(wrapper.find('[role="radiogroup"]').attributes('aria-labelledby')).toBeTruthy()
    // Valid inside the menu's v-list (role="list").
    expect(wrapper.find('.theme-choice').attributes('role')).toBe('listitem')
  })

  it('English labels', async () => {
    await useNuxtApp().$i18n.setLocale('en')
    const wrapper = await mountSuspended(ThemeChoice)
    expect(wrapper.text()).toContain('Screen colours')
    for (const label of ['Auto', 'Light', 'Dark']) expect(wrapper.text()).toContain(label)
  })

  it('Dark and Light apply at once and are remembered in this browser; Auto forgets', async () => {
    const wrapper = await mountSuspended(ThemeChoice)
    const theme = useNuxtApp().$vuetify.theme

    await item(wrapper, 'dark').trigger('click')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('buspilot_theme')).toBe('dark')
    expect(theme.name.value).toBe('dark')
    expect(item(wrapper, 'dark').attributes('aria-checked')).toBe('true')

    await item(wrapper, 'light').trigger('click')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(localStorage.getItem('buspilot_theme')).toBe('light')
    expect(theme.name.value).toBe('light')

    await item(wrapper, 'system').trigger('click')
    expect(document.documentElement.dataset.theme).toBeUndefined()
    expect(localStorage.getItem('buspilot_theme')).toBeNull()
  })

  it('the browser bar follows the choice, and the system again on Auto', async () => {
    // The two tags in index.html (server/plugins/theme-color.ts).
    const metas = themeColorMeta.map((m) => {
      const el = document.createElement('meta')
      el.setAttribute('name', 'theme-color')
      el.setAttribute('content', m.content)
      el.setAttribute('media', m.media)
      document.head.append(el)
      return el
    })
    const bar = () => metas.map(m => m.getAttribute('content'))
    try {
      const wrapper = await mountSuspended(ThemeChoice)
      await item(wrapper, 'dark').trigger('click')
      expect(bar()).toEqual([THEME_COLORS.dark, THEME_COLORS.dark])
      await item(wrapper, 'light').trigger('click')
      expect(bar()).toEqual([THEME_COLORS.light, THEME_COLORS.light])
      await item(wrapper, 'system').trigger('click')
      expect(bar()).toEqual([THEME_COLORS.light, THEME_COLORS.dark])
    }
    finally {
      for (const m of metas) m.remove()
    }
  })
})

describe('storedThemeMode', () => {
  it('reads Light and Dark; anything else is Auto', () => {
    localStorage.setItem('buspilot_theme', 'dark')
    expect(storedThemeMode()).toBe('dark')
    localStorage.setItem('buspilot_theme', 'light')
    expect(storedThemeMode()).toBe('light')
    localStorage.setItem('buspilot_theme', 'sepia')
    expect(storedThemeMode()).toBe('system')
    localStorage.removeItem('buspilot_theme')
    expect(storedThemeMode()).toBe('system')
  })
})
