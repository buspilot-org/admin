// Brand map markers (public/markers/, copied unchanged from buspilot-org/brand
// markers/) and their size in CSS px. The base map follows the screen
// colours, and so do the markers: on a dark map the -dark files. The
// direction chevrons follow the route colour instead (arrowImage).
import type { Map as MapLibreMap } from 'maplibre-gl'
import brand from '../assets/brand/colors.json'
import { contrastRatio } from './color'

export const MARKERS = {
  'bp-stop': { url: '/markers/stop.svg', width: 20, height: 20 },
  'bp-start': { url: '/markers/start.svg', width: 26, height: 26 },
  'bp-destination': { url: '/markers/destination.svg', width: 26, height: 26 },
  'bp-loop': { url: '/markers/loop.svg', width: 40, height: 26 },
  // Direction chevrons: both on every map, light and dark alike; the route's
  // colour picks one (arrowImage), not the screen colours (office#46).
  'bp-arrow-white': { url: '/markers/route-arrow.svg', width: 6, height: 6, themed: false },
  'bp-arrow-dark': { url: '/markers/route-arrow-dark.svg', width: 6, height: 6, themed: false },
} as const

/** Stroke colours of the two chevron files (brand markers/: onPrimary of light and dark). */
export const ARROW_COLORS = { 'bp-arrow-white': brand.light.onPrimary, 'bp-arrow-dark': brand.dark.onPrimary } as const

/**
 * The chevron that stands out more on a route line of this colour ("#1E6FD9"
 * or "1E6FD9"): white on dark and mid colours, the dark one on light colours.
 * On the brand primaries this gives what the brand README asks for (white on
 * light primary, dark on dark primary); on an operator's own colour it no
 * longer depends on the screen colours.
 */
export function arrowImage(lineColor: string): keyof typeof ARROW_COLORS {
  return contrastRatio(lineColor, ARROW_COLORS['bp-arrow-white']) >= contrastRatio(lineColor, ARROW_COLORS['bp-arrow-dark'])
    ? 'bp-arrow-white'
    : 'bp-arrow-dark'
}

export type MarkerName = keyof typeof MARKERS

/**
 * Rasterises the brand SVGs at the screen's pixel ratio and adds them to the
 * style. `current()` is false once the style was replaced while an image
 * decoded; that style's own load adds the right variant.
 */
export async function addMarkerImages(m: MapLibreMap, darkMap: boolean, current: () => boolean, names: readonly MarkerName[] = Object.keys(MARKERS) as MarkerName[]) {
  const ratio = Math.max(1, Math.ceil(window.devicePixelRatio || 1))
  // One failing image must not stop the others.
  await Promise.allSettled(names.map(async (name) => {
    const marker = MARKERS[name]
    const { url, width, height } = marker
    if (m.hasImage(name)) return
    const img = new Image(width * ratio, height * ratio)
    img.src = darkMap && !('themed' in marker) ? url.replace(/\.svg$/, '-dark.svg') : url
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = width * ratio
    canvas.height = height * ratio
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    if (current() && !m.hasImage(name)) m.addImage(name, ctx.getImageData(0, 0, canvas.width, canvas.height), { pixelRatio: ratio })
  }))
}
