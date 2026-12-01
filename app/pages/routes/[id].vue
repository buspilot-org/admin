<script setup lang="ts">
// Route detail: patterns, stops in pattern order (a stop served twice is
// listed twice), the map, and QR codes for public places (office#40). The
// stops of a pattern are picked from the operator's stops (office#50,
// PatternStopsDialog); the stops themselves are changed on the Stops page.
import type { Database } from '~/types/database.types'
import type { MapStop } from '~/components/RouteMap.vue'

definePageMeta({ roles: ['owner', 'editor'] })

type T = Database['public']['Tables']
type RouteRow = T['route']['Row']
type PatternRow = T['trip_pattern']['Row'] & {
  shape: { geom: unknown } | null
  pattern_stop: (T['pattern_stop']['Row'] & { stop: { id: string, name: unknown } | null })[]
}

const { t } = useI18n()
const supabase = useSupabaseClient<Database>()
const routeParam = useRoute()
const op = useOperator()
const text = useText()

const route = shallowRef<RouteRow | null>(null)
const patterns = shallowRef<PatternRow[]>([])
const locations = ref(new Map<string, LngLat>())
const selected = ref<string | null>(null)
const dialog = ref(false)
const patternDialog = ref(false)
const editingPattern = ref<PatternRow | null>(null)
const id = computed(() => String(routeParam.params.id))

const { loading, error, reload } = useOperatorLoader(async (operatorId, isStale) => {
  const [r, p] = await Promise.all([
    supabase.from('route').select('*').eq('id', id.value).eq('operator_id', operatorId).maybeSingle(),
    supabase
      .from('trip_pattern')
      .select('*, shape(geom), pattern_stop(*, stop(id, name))')
      .eq('route_id', id.value)
      .eq('operator_id', operatorId)
      .order('name'),
  ])
  if (isStale()) return
  if (r.error) throw r.error
  if (p.error) throw p.error
  route.value = r.data
  patterns.value = (p.data as unknown as PatternRow[]).map(pt => ({
    ...pt,
    pattern_stop: [...pt.pattern_stop].sort((a, b) => a.stop_sequence - b.stop_sequence),
  }))
  if (!patterns.value.some(pt => pt.id === selected.value)) selected.value = patterns.value[0]?.id ?? null

  const stopIds = [...new Set(patterns.value.flatMap(pt => pt.pattern_stop.map(ps => ps.stop_id)))]
  const map = new Map<string, LngLat>()
  if (stopIds.length > 0) {
    const loc = await supabase.from('stop_location').select('id, location').in('id', stopIds)
    if (isStale()) return
    if (loc.error) throw loc.error
    for (const row of loc.data) {
      const g = tryParseWkb(row.location)
      if (row.id && g?.type === 'Point') map.set(row.id, g.coordinates)
    }
  }
  locations.value = map
})

const pattern = computed(() => patterns.value.find(p => p.id === selected.value) ?? null)
const line = computed<LngLat[] | null>(() => {
  const g = tryParseWkb(pattern.value?.shape?.geom)
  return g?.type === 'LineString' ? g.coordinates : null
})
const mapStops = computed<MapStop[]>(() =>
  // Stops without a location too: they still decide which stops are the
  // first and last (the map draws no marker for them).
  (pattern.value?.pattern_stop ?? []).map(ps => ({
    sequence: ps.stop_sequence,
    name: text(ps.stop?.name),
    coordinates: locations.value.get(ps.stop_id) ?? null,
    stopId: ps.stop_id,
  })),
)
const visitCount = computed(() => {
  const counts = new Map<string, number>()
  for (const ps of pattern.value?.pattern_stop ?? []) counts.set(ps.stop_id, (counts.get(ps.stop_id) ?? 0) + 1)
  return counts
})
// 始発 / 終点 next to the first and last stop, as on the map. On a loop the
// same stop is both; each row still says which end it is.
function endTag(index: number): 'start' | 'destination' | null {
  const n = pattern.value?.pattern_stop.length ?? 0
  if (n === 0) return null
  if (index === 0) return 'start'
  return index === n - 1 ? 'destination' : null
}
// Each stop once, in the order of the patterns, for the QR codes card.
const routeStops = computed(() => {
  const seen = new Map<string, { id: string, name: unknown }>()
  for (const pt of patterns.value) {
    for (const ps of pt.pattern_stop) {
      if (ps.stop && !seen.has(ps.stop.id)) seen.set(ps.stop.id, { id: ps.stop.id, name: ps.stop.name })
    }
  }
  return [...seen.values()]
})
function editStops(p: PatternRow | null) {
  editingPattern.value = p
  patternDialog.value = true
}
async function patternDeleted() {
  selected.value = null
  await reload()
}
async function patternSaved(patternId: string) {
  selected.value = patternId
  await reload()
}

const visibility = computed(() => route.value?.visibility ?? op.operator.value?.default_visibility ?? 'invited_eta')
</script>

<template>
  <div>
    <v-btn variant="text" prepend-icon="mdi-arrow-left" to="/routes" class="mb-2 px-0">{{ t('routes.title') }}</v-btn>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-4">{{ t('common.loadFailed', { message: error }) }}</v-alert>
    <EmptyState v-if="!loading && !route && !error" icon="mdi-map-marker-question" :title="t('routes.notFound')" />

    <template v-if="route">
      <PageHeader :title="text(route.name)" :subtitle="`${t(`visibility.${visibility}`)}${route.active ? '' : ` · ${t('routes.inactive')}`}`">
        <v-btn variant="tonal" prepend-icon="mdi-pencil" @click="dialog = true">{{ t('common.edit') }}</v-btn>
      </PageHeader>

      <EmptyState v-if="patterns.length === 0" icon="mdi-map-marker-plus" :title="t('routes.noPatterns')" :text="t('routes.noPatternsText')">
        <v-btn color="primary" prepend-icon="mdi-map-marker-plus" class="mt-2" data-testid="pick-stops" @click="editStops(null)">{{ t('patterns.pickStops') }}</v-btn>
      </EmptyState>

      <template v-else>
        <div class="d-flex flex-wrap align-center ga-2 mb-4">
          <v-tabs v-if="patterns.length > 1" v-model="selected" class="flex-grow-1">
            <v-tab v-for="p in patterns" :key="p.id" :value="p.id">{{ p.name }}</v-tab>
          </v-tabs>
          <h2 v-else class="text-subtitle-1 flex-grow-1">{{ pattern?.name }}</h2>
          <v-btn variant="tonal" prepend-icon="mdi-map-marker-multiple" data-testid="edit-stops" @click="editStops(pattern)">{{ t('patterns.editStops') }}</v-btn>
          <v-btn variant="text" prepend-icon="mdi-plus" data-testid="new-pattern" @click="editStops(null)">{{ t('patterns.new') }}</v-btn>
        </div>

        <v-row>
          <v-col cols="12" lg="5">
            <v-card border flat>
              <v-table density="compact" data-testid="pattern-stops">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>{{ t('routes.stop') }}</th>
                    <th>{{ t('routes.arrival') }}</th>
                    <th>{{ t('routes.departure') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(ps, i) in pattern?.pattern_stop ?? []" :key="ps.stop_sequence">
                    <td class="tabular">{{ ps.stop_sequence }}</td>
                    <td>
                      <NuxtLink :to="`/stops?stop=${ps.stop_id}`" class="text-decoration-none">{{ text(ps.stop?.name) }}</NuxtLink>
                      <v-chip v-if="endTag(i)" size="x-small" color="primary" variant="tonal" class="ml-1" :data-testid="`end-${endTag(i)}`">
                        {{ t(`routes.${endTag(i)}`) }}
                      </v-chip>
                      <v-chip v-if="(visitCount.get(ps.stop_id) ?? 0) > 1" size="x-small" class="ml-1" prepend-icon="mdi-repeat">
                        {{ t('routes.servedTwice') }}
                      </v-chip>
                      <v-icon v-if="!locations.has(ps.stop_id)" icon="mdi-map-marker-off" size="small" :title="t('routes.noLocation')" />
                    </td>
                    <td class="tabular">{{ t('routes.minutesOffset', { n: formatOffset(ps.arrival_offset) }) }}</td>
                    <td class="tabular">{{ t('routes.minutesOffset', { n: formatOffset(ps.departure_offset) }) }}</td>
                  </tr>
                </tbody>
              </v-table>
            </v-card>
            <div class="text-caption text-medium-emphasis mt-2">{{ t('routes.offsetsHint') }}</div>
          </v-col>
          <v-col cols="12" lg="7">
            <ClientOnly>
              <RouteMap :line="line" :stops="mapStops" :color="route.color" />
            </ClientOnly>
            <div v-if="!line" class="text-caption text-medium-emphasis mt-2">{{ t('routes.noShape') }}</div>
          </v-col>
        </v-row>
      </template>

      <PublicQrCard :route-id="route.id" :route-name="route.name" :stops="routeStops" :visibility="visibility" :active="route.active" />

      <RouteDialog v-model="dialog" :route="route" @saved="reload" />
      <PatternStopsDialog
        v-model="patternDialog"
        :route-id="route.id"
        :pattern="editingPattern"
        :default-name="t('patterns.defaultName', { n: patterns.length + 1 })"
        @saved="patternSaved"
        @deleted="patternDeleted"
      />
    </template>
  </div>
</template>
