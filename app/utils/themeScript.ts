/**
 * The inline script in <head> (nuxt.config.ts) that applies the screen
 * colours chosen in this browser before the first paint: it sets
 * html[data-theme] for the brand tokens. A constant, so its CSP hash
 * (scripts/write-headers.mjs hashes every inline script) only changes when
 * this text does. Without it, or without JavaScript, the tokens follow the
 * system.
 */
/** Where the choice is kept (localStorage of this browser). */
export const THEME_KEY = 'buspilot_theme'

export const themeScript = `try{var t=localStorage.getItem('buspilot_theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`
