import { useTheme } from 'vuetify'

/** Screen colours: Auto (follows the browser), light or dark. */
export type ThemeMode = 'system' | 'light' | 'dark'
export const THEME_MODES: readonly ThemeMode[] = ['system', 'light', 'dark']
export const THEME_KEY = 'buspilot_theme'

/**
 * The choice remembered in this browser (localStorage only, never sent).
 * Anything else, or storage that cannot be read, counts as Auto.
 */
export function storedThemeMode(): ThemeMode {
  try {
    const stored = localStorage.getItem(THEME_KEY)
    return stored === 'light' || stored === 'dark' ? stored : 'system'
  }
  catch {
    return 'system'
  }
}

/**
 * The screen colours choice in the user menu. The stored choice is applied
 * before the first paint (the inline script in nuxt.config.ts sets
 * html[data-theme] and plugins/theme.ts starts Vuetify with it); this
 * changes it afterwards.
 */
export function useThemeMode() {
  const theme = useTheme()
  const mode = useState<ThemeMode>('theme-mode', storedThemeMode)

  function apply(next: ThemeMode) {
    mode.value = next
    theme.change(next)
    // The brand tokens (--bp-*) follow the system unless data-theme is set.
    if (next === 'system') delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = next
    try {
      if (next === 'system') localStorage.removeItem(THEME_KEY)
      else localStorage.setItem(THEME_KEY, next)
    }
    catch {
      // Not remembered; applies until the page is reloaded.
    }
  }

  return { mode, apply }
}
