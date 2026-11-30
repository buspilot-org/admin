/**
 * The Buspilot base map (buspilot-org/brand maps/, served by the website).
 * Apps only load this style URL, never a tile host, so the tiles behind it
 * can change without a new build (office#43).
 */
export const DEFAULT_MAP_STYLE_URL = 'https://buspilot.org/maps/styles/buspilot-{lang}{dark}.json'

/**
 * The style for the screen language and colours. In the template, {lang}
 * becomes ja or en (ja for anything else that is not English) and {dark}
 * becomes "-dark" on a dark screen, otherwise nothing. A URL without the
 * placeholders (another style for local development) is used as it is.
 */
export function mapStyleUrl(template: string, locale: string, dark: boolean): string {
  const lang = locale.toLowerCase().startsWith('en') ? 'en' : 'ja'
  return template.replaceAll('{lang}', lang).replaceAll('{dark}', dark ? '-dark' : '')
}

/**
 * Font stacks of the Buspilot style (the website serves their glyphs). Our
 * own labels must use these: the glyph host has no other fonts.
 */
export const MAP_FONT_REGULAR = 'MPLUSRounded1c-Medium'
export const MAP_FONT_BOLD = 'MPLUSRounded1c-Bold'
