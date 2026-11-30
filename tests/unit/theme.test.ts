// Screen colours: Auto / Light / Dark (office#41).
import { describe, expect, it } from 'vitest'
import brand from '../../app/assets/brand/colors.json'
import { contrastRatio } from '../../app/utils/color'
import { THEME_COLORS, THEME_KEY, themeColorMeta, themeColorTags, themeScript } from '../../app/utils/themeScript'

/** Runs the <head> script against a fake localStorage, <html> and the bar tags. */
function runScript(stored: string | null | Error) {
  const dataset: Record<string, string> = {}
  const metas = themeColorMeta.map(m => ({ ...m }))
  const localStorage = {
    getItem: () => {
      if (stored instanceof Error) throw stored
      return stored
    },
  }
  const document = {
    documentElement: { dataset },
    querySelectorAll: (selector: string) => (selector === 'meta[name=theme-color]' ? metas : []),
  }
  new Function('localStorage', 'document', themeScript)(localStorage, document)
  return { theme: dataset.theme, bar: metas.map(m => m.content) }
}

describe('the script before the first paint', () => {
  it('applies a stored Light or Dark, browser bar included', () => {
    expect(runScript('dark')).toEqual({ theme: 'dark', bar: [THEME_COLORS.dark, THEME_COLORS.dark] })
    expect(runScript('light')).toEqual({ theme: 'light', bar: [THEME_COLORS.light, THEME_COLORS.light] })
  })

  it('leaves Auto, unknown values and blocked storage to the system', () => {
    const auto = { theme: undefined, bar: [THEME_COLORS.light, THEME_COLORS.dark] }
    expect(runScript(null)).toEqual(auto)
    expect(runScript('system')).toEqual(auto)
    expect(runScript('"><script>')).toEqual(auto)
    expect(runScript(new Error('SecurityError'))).toEqual(auto)
  })

  it('the bar tags for Auto: each theme\'s colour on its system setting', () => {
    expect(themeColorMeta).toEqual([
      { content: THEME_COLORS.light, media: '(prefers-color-scheme: light)' },
      { content: THEME_COLORS.dark, media: '(prefers-color-scheme: dark)' },
    ])
    expect(themeColorTags()).toBe(
      `<meta name="theme-color" content="${THEME_COLORS.light}" media="(prefers-color-scheme: light)">`
      + `<meta name="theme-color" content="${THEME_COLORS.dark}" media="(prefers-color-scheme: dark)">`,
    )
    // Plain hex colours: they go into the script text and the HTML unescaped.
    for (const c of Object.values(THEME_COLORS)) expect(c).toMatch(/^#[0-9A-F]{6}$/i)
  })

  it('reads the key the choice writes', () => {
    expect(themeScript).toContain(`'${THEME_KEY}'`)
  })

  it('is one constant line (its CSP hash only changes when it does)', () => {
    expect(themeScript).not.toMatch(/\n|\$\{/)
    expect(themeScript.length).toBeLessThan(400)
  })
})

describe('brand colours are readable in both themes (WCAG AA, 4.5:1)', () => {
  for (const name of ['light', 'dark'] as const) {
    it(name, () => {
      const c = brand[name]
      const pairs: Record<string, [string, string]> = {
        'text on background': [c.text, c.background],
        'muted text on background': [c.textMuted, c.background],
        'primary on surface': [c.primary, c.surface],
        'on primary (buttons)': [c.onPrimary, c.primary],
        'on secondary': [c.onPrimary, c.primaryStrong],
        'on primary tint (status chip)': [c.onPrimaryTint, c.primaryTint],
        'on accent': [c.onAccent, c.accent],
      }
      for (const s of ['onTime', 'delayed', 'arriving', 'unknown', 'error'] as const) {
        pairs[`${s} text on its tint (status chip)`] = [c[`${s}Text`], c[`${s}Tint`]]
        pairs[`${s} text on surface`] = [c[`${s}Text`], c.surface]
        // Vuetify success / warning / error fills with on-status text;
        // yamabuki takes the dark on-accent text instead.
        if (s !== 'arriving') pairs[`on status on ${s}`] = [c.onStatus, c[s]]
      }
      for (const [what, [fg, bg]] of Object.entries(pairs)) {
        expect(contrastRatio(fg, bg), `${name}: ${what}`).toBeGreaterThanOrEqual(4.5)
      }
    })
  }
})
