// WCAG 2 contrast, for the operator and route colours.

/** Default operator and route colour: the Buspilot brand colour (asagi). */
export const DEFAULT_COLOR = '00777F'

/**
 * The colour to draw a route in (brand#4 D7): its GTFS `route_color` when one
 * is set and valid ("RRGGBB"), otherwise the brand primary.
 */
export function routeColor(color: string | null | undefined): string {
  return color && HEX6.test(color) ? color : DEFAULT_COLOR
}

/**
 * Text colour on a route's colour: its GTFS `route_text_color` only together
 * with its own valid `route_color`; with the primary fallback, the better of
 * black and white (a stored 000000 would fail AA on primary).
 */
export function routeTextColor(color: string | null | undefined, textColor: string | null | undefined): string {
  if (color && HEX6.test(color) && textColor && HEX6.test(textColor)) return textColor
  return bestTextColor(routeColor(color))
}

const HEX6 = /^[0-9A-Fa-f]{6}$/

/** "1E6FD9" or "#1e6fd9" → "1E6FD9"; null if not a 6-digit hex colour. */
export function normalizeHex(input: string | null | undefined): string | null {
  if (!input) return null
  const m = /^#?([0-9a-fA-F]{6})$/.exec(input.trim())
  return m ? m[1]!.toUpperCase() : null
}

function channel(c: number): number {
  const s = c / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

export function relativeLuminance(hex: string): number {
  const h = normalizeHex(hex)
  if (!h) throw new Error(`Invalid colour ${hex}`)
  const r = Number.parseInt(h.slice(0, 2), 16)
  const g = Number.parseInt(h.slice(2, 4), 16)
  const b = Number.parseInt(h.slice(4, 6), 16)
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  const [hi, lo] = la > lb ? [la, lb] : [lb, la]
  return (hi + 0.05) / (lo + 0.05)
}

/** Black or white, whichever reads better on the background. */
export function bestTextColor(background: string): 'FFFFFF' | '000000' {
  return contrastRatio(background, 'FFFFFF') >= contrastRatio(background, '000000') ? 'FFFFFF' : '000000'
}

export type ContrastLevel = 'AAA' | 'AA' | 'AA-large' | 'fail'

/** WCAG level for normal text (AA needs 4.5:1, AAA 7:1; 3:1 is enough only for large text). */
export function contrastLevel(ratio: number): ContrastLevel {
  if (ratio >= 7) return 'AAA'
  if (ratio >= 4.5) return 'AA'
  if (ratio >= 3) return 'AA-large'
  return 'fail'
}
