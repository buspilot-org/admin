import brand from '../assets/brand/colors.json'

/** Where the choice is kept (localStorage of this browser). */
export const THEME_KEY = 'buspilot_theme'

/** The browser bar colour (meta theme-color) of each theme. */
export const THEME_COLORS = { light: brand.light.primary, dark: brand.dark.background } as const

/**
 * The two meta theme-color tags for Auto: each theme's colour on its system
 * setting. server/plugins/theme-color.ts writes them into every generated
 * HTML shell (index, 200, 404 and the prerendered routes) before the script
 * below (not through useHead: in this single-page app the head
 * manager would render its own copies after them). The script and
 * useThemeMode() set both to the chosen colour for Light or Dark.
 */
export const themeColorMeta = (['light', 'dark'] as const).map(t => ({
  content: THEME_COLORS[t],
  media: `(prefers-color-scheme: ${t})`,
}))

/** The two tags as HTML, for server/plugins/theme-color.ts. */
export function themeColorTags() {
  return themeColorMeta.map(m => `<meta name="theme-color" content="${m.content}" media="${m.media}">`).join('')
}

/**
 * The inline script in <head> (nuxt.config.ts) that applies the screen
 * colours chosen in this browser before the first paint: it sets
 * html[data-theme] for the brand tokens, and the browser bar colour
 * (meta theme-color) to the chosen theme. A constant, so its CSP hash
 * (scripts/write-headers.mjs hashes every inline script) only changes when
 * this text or the brand colours do. Without it, or without JavaScript,
 * the tokens and the bar follow the system.
 */
export const themeScript = `try{var t=localStorage.getItem('${THEME_KEY}');if(t==='light'||t==='dark'){document.documentElement.dataset.theme=t;var c=t==='dark'?'${THEME_COLORS.dark}':'${THEME_COLORS.light}';document.querySelectorAll('meta[name=theme-color]').forEach(function(m){m.content=c})}}catch(e){}`
