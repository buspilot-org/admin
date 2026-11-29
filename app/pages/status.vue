<script setup lang="ts">
// Status (office#22): is every bus visible to riders today? So office staff
// see problems before parents call. Per vehicle: who is on shift, the last
// position, the trip the engine matches, whether riders can see it, and the
// crew's last system check (vehicle-app#18). Buspilot itself on top. The
// engine answers with status codes (GET /v1/staff/operators/:id/status,
// server#31); this page turns them into plain words. Owners and editors.
import type { Database } from '~/types/database.types'
import type { EngineStatus, OpenShiftRow, VehicleProblem, VehicleStatusRow } from '~/utils/systemStatus'
import { buildStatusRows, engineBaseUrl, minutesAgo, serviceProblems } from '~/utils/systemStatus'

definePageMeta({ roles: ['owner', 'editor'] })

const { t } = useI18n()
const supabase = useSupabaseClient<Database>()
const config = useRuntimeConfig()
const op = useOperator()
const text = useText()
const staffNames = useStaffNames()

const REFRESH_MS = 30_000

const engineUrl = computed(() => engineBaseUrl(String(config.public.engineUrl ?? ''), String(config.public.positionsUrl ?? '')))
const vehicles = shallowRef<{ id: string, name: string }[]>([])
const shifts = shallowRef<OpenShiftRow[]>([])
const engine = shallowRef<EngineStatus | null>(null)
const engineUnreachable = ref(false)
const checkedAt = ref<Date | null>(null)

async function fetchEngine(operatorId: string): Promise<EngineStatus | null> {
  if (!engineUrl.value) return null
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return null
  const res = await fetch(`${engineUrl.value}/v1/staff/operators/${encodeURIComponent(operatorId)}/status`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`engine ${res.status}`)
  return await res.json() as EngineStatus
}

const { loading, error, reload } = useOperatorLoader(async (operatorId, isStale) => {
  const [veh, sh, eng] = await Promise.all([
    supabase.from('vehicle').select('id, name').eq('operator_id', operatorId).eq('active', true).order('name'),
    supabase
      .from('shift')
      .select('id, vehicle_id, started_at, started_by, shift_crew(user_id, role, left_at), shift_check(checked_at, status, result)')
      .eq('operator_id', operatorId)
      .is('ended_at', null),
    fetchEngine(operatorId).then(e => ({ e, failed: false }), () => ({ e: null, failed: true })),
  ])
  if (isStale()) return
  if (veh.error) throw veh.error
  if (sh.error) throw sh.error
  vehicles.value = veh.data ?? []
  shifts.value = sh.data as unknown as OpenShiftRow[]
  engine.value = eng.e
  engineUnreachable.value = eng.failed
  checkedAt.value = new Date()
  await staffNames.load(operatorId, isStale)
})

let timer: ReturnType<typeof setInterval> | null = null
onMounted(() => {
  timer = setInterval(() => {
    if (!loading.value && document.visibilityState === 'visible') void reload()
  }, REFRESH_MS)
})
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})

const configured = computed(() => !!engineUrl.value)
const problems = computed(() => (configured.value ? serviceProblems(engine.value?.service ?? null, engineUnreachable.value || !engine.value) : []))
const rows = computed(() => buildStatusRows(vehicles.value, shifts.value, configured.value && !engineUnreachable.value ? engine.value : null))
const busesWithProblems = computed(() => rows.value.filter(r => r.problems.length > 0).length)

const clock = (iso: string) => formatClock(iso, op.timezone.value)

function crewLine(r: VehicleStatusRow): string {
  if (!r.shift) return t('status.noShift')
  const names = [r.shift.driverId, ...r.shift.assistantIds].map(id => staffNames.label(id)).join('・')
  return t('status.onShift', { names, time: clock(r.shift.since) })
}

function positionLine(r: VehicleStatusRow): string {
  if (!r.position) return t('status.position.unknown')
  if (r.position.status === 'none') return t('status.position.none')
  const m = minutesAgo(r.position.ageS) ?? 0
  return m < 1 ? t('status.position.justNow') : t('status.position.ago', { n: m })
}

function tripName(r: VehicleStatusRow): string {
  const trip = r.trip
  if (!trip) return ''
  if (trip.kind === 'live') return text(trip.title) || t('today.liveTrip')
  return trip.routeShortName || text(trip.routeName) || t('status.trip.unnamed')
}

function tripLine(r: VehicleStatusRow): string {
  const trip = r.trip
  if (!trip) return t('status.trip.unknown')
  if (trip.status === 'none') return t(`status.trip.none.${trip.reason ?? 'no_trip_today'}`)
  return t(`status.trip.${trip.status}`, { name: tripName(r), time: trip.startsAt ? clock(trip.startsAt) : '' })
}

function ridersLine(r: VehicleStatusRow): string {
  if (r.riders === 'yes') return r.members > 0 ? t('status.riders.yesCount', { n: r.members }) : t('status.riders.yes')
  if (r.riders === 'no') return t('status.riders.no')
  if (r.riders === 'no_trip') return t('status.riders.noTrip')
  return t('status.riders.unknown')
}

function checkLine(r: VehicleStatusRow): string {
  if (!r.shift) return ''
  const c = r.check
  if (!c) return t('status.check.none')
  if (c.status === 'ok') return t('status.check.ok', { time: clock(c.at) })
  return t('status.check.warn', { time: clock(c.at), n: c.warnings.length, what: c.first ? t(`status.checkItem.${c.first}`) : '' })
}

const problemText = (p: VehicleProblem) => t(`status.problem.${p}`)
const ridersTone = (r: VehicleStatusRow) => (r.riders === 'yes' ? 'on-time' : r.riders === 'no' ? 'delayed' : 'unknown')
</script>

<template>
  <div>
    <PageHeader :title="t('status.title')" :subtitle="t('status.subtitle')">
      <v-btn variant="tonal" prepend-icon="mdi-refresh" :loading="loading" data-testid="status-refresh" @click="reload">{{ t('status.refresh') }}</v-btn>
    </PageHeader>

    <v-alert v-if="error" type="error" variant="tonal" class="mb-4">{{ t('common.loadFailed', { message: error }) }}</v-alert>

    <!-- Buspilot itself -->
    <v-alert v-if="!configured" type="info" variant="tonal" class="mb-4" data-testid="status-not-configured">{{ t('status.notConfigured') }}</v-alert>
    <v-alert v-else-if="checkedAt && problems.length === 0" type="success" variant="tonal" class="mb-4" data-testid="status-service-ok">
      {{ t('status.service.ok') }}
    </v-alert>
    <v-alert v-else-if="checkedAt" type="warning" variant="tonal" class="mb-4" data-testid="status-service-warn">
      <div v-for="p in problems" :key="p">{{ t(`status.service.${p}`) }}</div>
    </v-alert>

    <div v-if="checkedAt" class="text-body-2 text-medium-emphasis mb-3" data-testid="status-summary">
      <div>{{ busesWithProblems === 0 ? t('status.allGood') : t('status.someProblems', { n: busesWithProblems }) }}</div>
      <div>{{ t('status.updated', { time: clock(checkedAt.toISOString()) }) }}</div>
    </div>

    <EmptyState v-if="checkedAt && rows.length === 0" icon="mdi-bus" :title="t('status.noVehicles')" />

    <v-card
      v-for="r in rows"
      :key="r.vehicleId"
      border
      flat
      class="mb-3"
      data-testid="status-vehicle"
      :data-vehicle-id="r.vehicleId"
    >
      <v-card-item>
        <div class="d-flex flex-wrap align-center ga-2">
          <span class="text-h6">{{ r.name }}</span>
          <StatusChip :tone="ridersTone(r)" data-testid="status-riders">{{ ridersLine(r) }}</StatusChip>
        </div>
      </v-card-item>
      <v-card-text class="pt-0">
        <v-alert
          v-for="p in r.problems"
          :key="p"
          type="warning"
          variant="tonal"
          density="compact"
          class="mb-2"
          data-testid="status-problem"
          :data-problem="p"
        >
          {{ problemText(p) }}
        </v-alert>
        <div class="status-lines">
          <div><v-icon size="small" icon="mdi-account-tie" class="mr-1" />{{ crewLine(r) }}</div>
          <div data-testid="status-position"><v-icon size="small" icon="mdi-map-marker-radius-outline" class="mr-1" />{{ positionLine(r) }}</div>
          <div data-testid="status-trip"><v-icon size="small" icon="mdi-bus-clock" class="mr-1" />{{ tripLine(r) }}</div>
          <div v-if="r.shift" data-testid="status-check"><v-icon size="small" icon="mdi-clipboard-check-outline" class="mr-1" />{{ checkLine(r) }}</div>
        </div>
      </v-card-text>
    </v-card>
  </div>
</template>

<style scoped>
.status-lines {
  display: grid;
  gap: 4px;
  font-size: 15px;
}
</style>
