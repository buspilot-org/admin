<script setup lang="ts">
// Notices for paused vehicles that ran on their free days this month
// (office#94, internal#59): a vehicle paused all month may run on up to
// FREE_DAYS_WHILE_PAUSED days without counting; from the next day it counts
// for the month. Owners hear about it here, not by email (decided
// 2026-12-05). Rows come from vehicle_month_usage for this month.
import type { MonthUsage } from '~/utils/vehiclePause'

const props = defineProps<{
  rows: readonly MonthUsage[]
  /** A date in the month the rows are for (YYYY-MM-DD). */
  month: string
  /** Link to the vehicles page (on other pages). */
  link?: boolean
}>()

const { t } = useI18n()
const op = useOperator()
const notices = computed(() => pausedRunNotices(props.rows, daysInMonth(props.month)))
</script>

<template>
  <div v-if="notices.length > 0" data-testid="paused-run-notices">
    <v-alert
      v-for="n in notices"
      :key="n.vehicleId"
      type="info"
      variant="tonal"
      density="compact"
      class="mb-4"
      :data-testid="`paused-run-${n.kind}`"
    >
      {{ t(`vehicles.pausedRun.${n.kind}`, { name: n.name, n: FREE_DAYS_WHILE_PAUSED }) }}
      <!-- Ending the pause changes nothing this month; only owners can, and not for retired vehicles. -->
      <template v-if="n.kind === 'over' && n.active">
        {{ op.isOwner.value ? t('vehicles.pausedRun.overOwner') : t('vehicles.pausedRun.overEditor') }}
      </template>
      <NuxtLink v-if="link" to="/vehicles" class="ms-1">{{ t('vehicles.pausedRun.seeVehicles') }}</NuxtLink>
    </v-alert>
  </div>
</template>
