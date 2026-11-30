// Brand map markers (public/markers/, copied unchanged from buspilot-org/brand
// markers/) and their size in CSS px. The base map follows the screen
// colours, and so do the markers: on a dark map the -dark files.
import type { Map as MapLibreMap } from 'maplibre-gl'

export const MARKERS = {
  'bp-stop': { url: '/markers/stop.svg', width: 20, height: 20 },
  'bp-start': { url: '/markers/start.svg', width: 26, height: 26 },
  'bp-destination': { url: '/markers/destination.svg', width: 26, height: 26 },
  'bp-loop': { url: '/markers/loop.svg', width: 40, height: 26 },
  'bp-arrow': { url: '/markers/route-arrow.svg', width: 6, height: 6 },
} as const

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
    const { url, width, height } = MARKERS[name]
    if (m.hasImage(name)) return
    const img = new Image(width * ratio, height * ratio)
    img.src = darkMap ? url.replace(/\.svg$/, '-dark.svg') : url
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
