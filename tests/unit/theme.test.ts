// Screen colours: Auto / Light / Dark (office#41).
import { describe, expect, it } from 'vitest'
import brand from '../../app/assets/brand/colors.json'
import { contrastRatio } from '../../app/utils/color'
import { THEME_KEY, themeScript } from '../../app/utils/themeScript'

/** Runs the <head> script against a fake localStorage and <html>. */
function runScript(stored: string | null | Error) {
  const dataset: Record<string, string> = {}
  const localStorage = {
    getItem: () => {
      if (stored instanceof Error) throw stored
      return stored
    },
  }
  const document = { documentElement: { dataset } }
  new Function('localStorage', 'document', themeScript)(localStorage, document)
  return dataset.theme
}

describe('the script before the first paint', () => {
  it('applies a stored Light or Dark', () => {
    expect(runScript('dark')).toBe('dark')
    expect(runScript('light')).toBe('light')
  })

  it('leaves Auto, unknown values and blocked storage to the system', () => {
    expect(runScript(null)).toBeUndefined()
    expect(runScript('system')).toBeUndefined()
    expect(runScript('"><script>')).toBeUndefined()
    expect(runScript(new Error('SecurityError'))).toBeUndefined()
  })

  it('reads the key the choice writes', () => {
    expect(themeScript).toContain(`'${THEME_KEY}'`)
  })

  it('is one constant line (its CSP hash only changes when it does)', () => {
    expect(themeScript).not.toMatch(/\n|\$\{/)
    expect(themeScript.length).toBeLessThan(200)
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
