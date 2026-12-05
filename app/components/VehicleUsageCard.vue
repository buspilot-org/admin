<script setup lang="ts">
// Which vehicles count in a month (office#88, server#168,
// vehicle_month_usage): days run, days paused, days run while paused. A
// preview from today's data; nothing is billed from here. Owners and
// editors (the vehicles page).
import type { Database } from '~/types/database.types'
import type { MonthUsage } from '~/utils/vehiclePause'

const props = defineProps<{
  /** Today in the operator's time zone (YYYY-MM-DD). */
  today: string
  declared: number | null
}>()

const { t, locale } = useI18n()
const supabase = useSupabaseClient<Database>()
const op = useOperator()

// 0: this month, -1: last month.
const offset = ref(0)
const month = computed(() => addMonths(props.today, offset.value))
const rows = shallowRef<MonthUsage[]>([])
const loading = ref(false)
const error = ref('')
const counting = computed(() => countingVehicles(rows.value))
const monthDays = computed(() => daysInMonth(month.value))
// "11月" / "November", in the UI language.
const monthName = computed(() => new Intl.DateTimeFormat(locale.value, { month: 'long', timeZone: 'UTC' }).format(new Date(`${month.value}T00:00:00Z`)))
let seq = 0

async function load() {
  const mine = ++seq
  const operatorId = op.currentId.value
  if (!operatorId) {
    loading.value = false
    rows.value = []
    return
  }
  loading.value = true
  const { data, error: err } = await supabase.rpc('vehicle_month_usage', { p_operator_id: operatorId, p_month: month.value })
  if (mine !== seq) return
  loading.value = false
  error.value = err ? err.message : ''
  rows.value = (data ?? []) as MonthUsage[]
}
watch([month, () => op.currentId.value], load, { immediate: true })
defineExpose({ reload: load })
</script>

<template>
  <v-card border flat :loading="loading" data-testid="vehicle-usage">
    <v-card-title class="d-flex flex-wrap align-center ga-2">
      <span>{{ t('vehicles.usage.title') }}</span>
      <v-spacer />
      <v-btn-toggle v-model="offset" mandatory density="compact" variant="outlined" divided>
        <v-btn :value="0" size="small" data-testid="usage-this-month">{{ t('vehicles.usage.thisMonth') }}</v-btn>
        <v-btn :value="-1" size="small" data-testid="usage-last-month">{{ t('vehicles.usage.lastMonth') }}</v-btn>
      </v-btn-toggle>
    </v-card-title>
    <v-card-text>
      <p class="text-body-2 text-medium-emphasis mb-3">{{ t('vehicles.usage.explain', { n: FREE_DAYS_WHILE_PAUSED }) }}</p>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-3">{{ t('common.loadFailed', { message: error }) }}</v-alert>
      <div class="text-subtitle-1 mb-1" data-testid="usage-summary">
        {{ t('vehicles.usage.summary', { month: monthName, n: counting }) }}
      </div>
      <v-alert
        v-if="declared !== null && counting > declared"
        type="info"
        variant="tonal"
        density="compact"
        class="mb-3"
        data-testid="usage-above-declared"
      >
        {{ t('vehicles.usage.aboveDeclared', { month: monthName, n: counting, declared }) }}
      </v-alert>
      <v-table density="compact" data-testid="usage-table">
        <thead>
          <tr>
            <th>{{ t('vehicles.name') }}</th>
            <th class="text-right">{{ t('vehicles.usage.daysRun') }}</th>
            <th class="text-right">{{ t('vehicles.usage.pausedDays') }}</th>
            <th class="text-right">{{ t('vehicles.usage.runWhilePaused') }}</th>
            <th>{{ t('vehicles.usage.counts') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.vehicle_id">
            <td>{{ r.vehicle_name }}</td>
            <td class="text-right tabular">{{ r.days_run }}</td>
            <td class="text-right tabular">{{ r.paused_days }}</td>
            <td class="text-right tabular">{{ r.days_run_while_paused }}</td>
            <td data-testid="usage-counts">
              <StatusChip :tone="r.counts ? 'primary' : 'unknown'">{{ r.counts ? t('vehicles.usage.yes') : t('vehicles.usage.no') }}</StatusChip>
              <div class="text-caption text-medium-emphasis">{{ t(`vehicles.usage.why.${usageReason(r, monthDays)}`, { n: FREE_DAYS_WHILE_PAUSED }) }}</div>
            </td>
          </tr>
        </tbody>
      </v-table>
    </v-card-text>
  </v-card>
</template>
