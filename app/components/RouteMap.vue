<script setup lang="ts">
// MapLibre map of one route pattern: the shape with direction chevrons and
// the stops in pattern order, the first and last stop with their own markers
// and 「始発」/「終点」 (brand README, Map markers). A stop served twice gets
// one marker with both sequence numbers.
import { Map as MapLibreMap, NavigationControl, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl'
// MapLibre finds its worker next to its own module file, which moves when
// bundled. Point it at the worker file that Vite emits as an asset.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import type { LngLat } from '~/utils/wkb'
import { bbox } from '~/utils/wkb'
import { DEFAULT_COLOR } from '~/utils/color'
import brand from '~/assets/brand/colors.json'
import { stopMarkers, type RouteStop } from '~/utils/routeEnds'

export type MapStop = RouteStop

// Brand markers (public/markers/, copied unchanged from buspilot-org/brand
// markers/) and their size in CSS px. The basemap is light in both themes,
// so the light variants are used.
const MARKERS = {
  'bp-stop': { url: '/markers/stop.svg', width: 20, height: 20 },
  'bp-start': { url: '/markers/start.svg', width: 26, height: 26 },
  'bp-destination': { url: '/markers/destination.svg', width: 26, height: 26 },
  'bp-loop': { url: '/markers/loop.svg', width: 40, height: 26 },
  'bp-arrow': { url: '/markers/route-arrow.svg', width: 6, height: 6 },
} as const

const props = withDefaults(defineProps<{
  line: LngLat[] | null
  stops: MapStop[]
  color?: string
  height?: string
}>(), { color: DEFAULT_COLOR, height: '420px' })

const { t, locale } = useI18n()
const config = useRuntimeConfig()
const container = ref<HTMLDivElement | null>(null)
const failed = ref(false)
let map: MapLibreMap | null = null
// Set on the first 'load'. isStyleLoaded() is also false while tiles load,
// which would drop updates.
let ready = false

function stopFeatures() {
  const markers = stopMarkers(props.stops, {
    start: t('routes.start'),
    destination: t('routes.destination'),
    loop: t('routes.startAndDestination'),
  })
  return {
    type: 'FeatureCollection' as const,
    features: markers.map(m => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: m.coordinates },
      // The loop pill is wider: its label sits further out on the sides.
      properties: { label: m.label, icon: m.icon, z: m.z, end: m.end !== null, side: m.end === 'loop' && (m.side === 'left' || m.side === 'right') ? `${m.side}-wide` : m.side },
    })),
  }
}

/** Rasterises the brand SVGs at the screen's pixel ratio and adds them to the style. */
async function addMarkerImages(m: MapLibreMap) {
  const ratio = Math.max(1, Math.ceil(window.devicePixelRatio || 1))
  // One failing image must not stop the others.
  await Promise.allSettled(Object.entries(MARKERS).map(async ([name, { url, width, height }]) => {
    if (m.hasImage(name)) return
    const img = new Image(width * ratio, height * ratio)
    img.src = url
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = width * ratio
    canvas.height = height * ratio
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    if (!m.hasImage(name)) m.addImage(name, ctx.getImageData(0, 0, canvas.width, canvas.height), { pixelRatio: ratio })
  }))
}

function lineFeature() {
  return {
    type: 'FeatureCollection' as const,
    features: props.line && props.line.length > 1
      ? [{ type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates: props.line }, properties: {} }]
      : [],
  }
}

function fit() {
  if (!map) return
  const box = bbox([...(props.line ?? []), ...props.stops.flatMap(s => s.coordinates ? [s.coordinates] : [])])
  if (box) map.fitBounds(box, { padding: 48, maxZoom: 16, duration: 0 })
}

function render() {
  if (!map || !ready) return
  const color = `#${props.color}`
  const line = map.getSource('route-line') as GeoJSONSource | undefined
  const stops = map.getSource('route-stops') as GeoJSONSource | undefined
  if (line && stops) {
    line.setData(lineFeature())
    stops.setData(stopFeatures())
    map.setPaintProperty('route-line', 'line-color', color)
  }
  else {
    map.addSource('route-line', { type: 'geojson', data: lineFeature() })
    map.addSource('route-stops', { type: 'geojson', data: stopFeatures() })
    // Brand README, Map markers: the route 6 px wide with a 2 px white casing.
    // The basemap is light in both themes, so the light colours are used.
    map.addLayer({ id: 'route-casing', type: 'line', source: 'route-line', paint: { 'line-color': '#FFFFFF', 'line-width': 10 }, layout: { 'line-join': 'round', 'line-cap': 'round' } })
    map.addLayer({ id: 'route-line', type: 'line', source: 'route-line', paint: { 'line-color': color, 'line-width': 6 }, layout: { 'line-join': 'round', 'line-cap': 'round' } })
    // Direction of travel: a chevron every 120 px, rotated with the line. It
    // gives way to the stop markers (collision), so none is drawn through a stop.
    map.addLayer({
      id: 'route-arrows',
      type: 'symbol',
      source: 'route-line',
      layout: { 'symbol-placement': 'line', 'symbol-spacing': 120, 'icon-image': 'bp-arrow', 'icon-rotation-alignment': 'map', 'icon-keep-upright': false },
    })
    // Stops always show: icon-allow-overlap on purpose (the brand README
    // leaves it off so stops block chevrons, which still holds: without
    // ignore-placement they still enter the collision index, and they are
    // placed before the chevrons below them). The first and last stop are
    // drawn above the others.
    map.addLayer({
      id: 'route-stops',
      type: 'symbol',
      source: 'route-stops',
      layout: { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': true, 'symbol-sort-key': ['get', 'z'] },
    })
    // Labels next to the marker, never inside it; 始発 / 終点 in bold.
    map.addLayer({
      id: 'route-stop-labels',
      type: 'symbol',
      source: 'route-stops',
      layout: {
        'text-field': ['get', 'label'],
        'text-size': 13,
        // The preferred side first (for the ends: away from the route), the
        // others when it collides. Offsets in ems (13 px) from the stop: the
        // 26 px end markers need 1.5 on the sides, the 40 px loop pill 2.
        'text-variable-anchor-offset': ['match', ['get', 'side'],
          'above', ['literal', ['bottom', [0, -1.2], 'left', [1.5, 0], 'right', [-1.5, 0], 'top', [0, 1.2]]],
          'left', ['literal', ['right', [-1.5, 0], 'top', [0, 1.2], 'bottom', [0, -1.2], 'left', [1.5, 0]]],
          'right', ['literal', ['left', [1.5, 0], 'top', [0, 1.2], 'bottom', [0, -1.2], 'right', [-1.5, 0]]],
          'left-wide', ['literal', ['right', [-2, 0], 'top', [0, 1.2], 'bottom', [0, -1.2], 'left', [2, 0]]],
          'right-wide', ['literal', ['left', [2, 0], 'top', [0, 1.2], 'bottom', [0, -1.2], 'right', [-2, 0]]],
          ['literal', ['top', [0, 1.2], 'bottom', [0, -1.2], 'left', [1.5, 0], 'right', [-1.5, 0]]],
        ],
        'text-justify': 'auto',
        'text-max-width': 16,
        'text-font': ['case', ['get', 'end'], ['literal', ['Noto Sans Bold']], ['literal', ['Noto Sans Regular']]],
        'symbol-sort-key': ['-', 1, ['get', 'z']],
      },
      paint: { 'text-color': brand.light.text, 'text-halo-color': '#FFFFFF', 'text-halo-width': 1.5 },
    })
  }
  fit()
}

onMounted(() => {
  if (!container.value) return
  setWorkerUrl(workerUrl)
  try {
    map = new MapLibreMap({
      container: container.value,
      style: config.public.mapStyleUrl as string,
      center: [135.19, 34.7],
      zoom: 12,
      attributionControl: { compact: true },
    })
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    map.on('load', async () => {
      const m = map
      if (!m) return
      try {
        await addMarkerImages(m)
      }
      catch {
        // A marker that fails to load leaves its stops without an icon; the
        // labels still show.
      }
      if (map !== m) return
      ready = true
      render()
    })
    map.on('error', (e: { error?: { message?: string } }) => {
      // Tile or glyph errors are not fatal; a failing style is.
      if (!ready && String(e.error?.message ?? '').includes('style')) failed.value = true
    })
  }
  catch {
    failed.value = true // e.g. no WebGL
  }
})

// The locale too: 始発 / 終点 are part of the labels.
watch(() => [props.line, props.stops, props.color, locale.value], render, { deep: true })

onBeforeUnmount(() => {
  map?.remove()
  map = null
  ready = false
})
</script>

<template>
  <div class="route-map rounded border" :style="{ height }">
    <div ref="container" class="w-100 h-100" role="region" :aria-label="t('routes.map')" />
    <div v-if="failed" class="route-map__error text-body-2 pa-4">{{ t('routes.mapFailed') }}</div>
  </div>
</template>

<style scoped>
.route-map {
  position: relative;
  overflow: hidden;
}
.route-map__error {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgb(var(--v-theme-surface));
}
</style>
