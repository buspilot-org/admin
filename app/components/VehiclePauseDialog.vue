<script setup lang="ts">
// Pause a vehicle, or end its pause (office#88, server#168). Owners only:
// pausing decides whether the vehicle counts for the plan. A paused vehicle
// still drives; up to 3 days a month while paused don't count. Dates are
// local days in the operator's time zone. The server keeps past days as
// they were: a pause starts today or later, and ending one keeps its past.
import type { Database } from '~/types/database.types'
import type { VehiclePause } from '~/utils/vehiclePause'

const props = defineProps<{
  vehicle: { id: string, name: string } | null
  /** The pause covering today, or the next one (relevantPause). */
  pause: VehiclePause | null
  /** Today in the operator's time zone (YYYY-MM-DD). */
  today: string
}>()
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ changed: [] }>()

const { t } = useI18n()
const supabase = useSupabaseClient<Database>()
const notify = useNotify()

const from = ref('')
const until = ref<string | null>('')
const busy = ref(false)

watch(open, (isOpen) => {
  if (!isOpen) return
  from.value = props.today
  until.value = ''
}, { immediate: true })

const problem = computed(() => pauseFormProblem({ from: from.value, until: until.value ?? '' }, props.today))
const problemText = computed(() => (problem.value && problem.value !== 'fromMissing' ? t(`vehicles.pause.problem.${problem.value}`) : ''))
const cancels = computed(() => !!props.pause && endNowCancels(props.pause, props.today))
// Begun today or earlier (a pause from today is running, but can still be removed).
const started = computed(() => !!props.pause && props.pause.paused_from <= props.today)
const hint = computed(() => {
  if (!cancels.value) return t('vehicles.pause.endHint')
  return started.value ? t('vehicles.pause.cancelTodayHint') : t('vehicles.pause.cancelHint')
})

function refused(err: unknown) {
  if (isPauseOverlap(err)) return notify.problem(t('vehicles.pause.overlap'))
  if (isPauseDateRefused(err)) return notify.problem(t('vehicles.pause.dateRefused'))
  notify.error(err)
}

async function pauseVehicle() {
  if (!props.vehicle || problem.value) return
  busy.value = true
  const { error } = await supabase.rpc('pause_vehicle', {
    p_vehicle_id: props.vehicle.id,
    p_paused_from: from.value,
    ...(until.value ? { p_paused_until: until.value } : {}),
  })
  busy.value = false
  if (error) return refused(error)
  notify.success(t('vehicles.pause.paused', { vehicle: props.vehicle.name }))
  open.value = false
  emit('changed')
}

async function endPause() {
  if (!props.pause || !props.vehicle) return
  busy.value = true
  const { error } = await supabase.rpc('end_vehicle_pause', {
    p_pause_id: props.pause.id,
    p_last_day: endNowLastDay(props.pause, props.today),
  })
  busy.value = false
  if (error) {
    refused(error)
    emit('changed')
    return
  }
  notify.success(t(cancels.value ? 'vehicles.pause.cancelled' : 'vehicles.pause.ended', { vehicle: props.vehicle.name }))
  open.value = false
  emit('changed')
}
</script>

<template>
  <v-dialog v-model="open" max-width="520">
    <v-card :title="t('vehicles.pause.title', { vehicle: vehicle?.name ?? '' })" data-testid="pause-dialog">
      <v-card-text>
        <p class="text-body-2 mb-4">{{ t('vehicles.pause.explain', { n: FREE_DAYS_WHILE_PAUSED }) }}</p>

        <template v-if="pause">
          <v-alert type="info" variant="tonal" density="compact" class="mb-2" data-testid="pause-current">
            {{ pause.paused_until
              ? t(started ? 'vehicles.pause.pausedUntil' : 'vehicles.pause.upcomingUntil', { from: shortDate(pause.paused_from), until: shortDate(pause.paused_until) })
              : t(started ? 'vehicles.pause.pausedOpen' : 'vehicles.pause.upcomingOpen', { from: shortDate(pause.paused_from) }) }}
          </v-alert>
          <p class="text-body-2 text-medium-emphasis">{{ hint }}</p>
        </template>

        <template v-else>
          <v-text-field
            v-model="from"
            type="date"
            :min="today"
            :label="t('vehicles.pause.from')"
            :error-messages="problem === 'fromPast' ? [problemText] : []"
            data-testid="pause-from"
          />
          <v-text-field
            v-model="until"
            type="date"
            :min="from || today"
            :label="t('vehicles.pause.until')"
            :hint="t('vehicles.pause.untilHint')"
            persistent-hint
            clearable
            :error-messages="problem === 'untilBeforeFrom' ? [problemText] : []"
            data-testid="pause-until"
          />
        </template>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="open = false">{{ t('common.cancel') }}</v-btn>
        <v-btn
          v-if="pause"
          color="primary"
          variant="flat"
          :loading="busy"
          data-testid="pause-end"
          @click="endPause"
        >
          {{ cancels ? t('vehicles.pause.cancel') : t('vehicles.pause.end') }}
        </v-btn>
        <v-btn
          v-else
          color="primary"
          variant="flat"
          :loading="busy"
          :disabled="!!problem"
          data-testid="pause-save"
          @click="pauseVehicle"
        >
          {{ t('vehicles.pause.save') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
