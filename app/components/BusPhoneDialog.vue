<script setup lang="ts">
// "Connect a phone that stays in this bus" (utils/busPhone.ts): the QR code
// for one vehicle's own phone. Opening it gets the vehicle's phone ID from
// public.issue_vehicle_phone_id, which creates one on first use. "Replace
// code" makes a new ID: the phone that has the old code stops.
import type { Database } from '~/types/database.types'

type VehicleRow = Database['public']['Tables']['vehicle']['Row']

const props = defineProps<{ vehicle: VehicleRow | null }>()
const open = defineModel<boolean>({ required: true })
// The vehicle's phone ID changed (created or replaced): reload the list.
const emit = defineEmits<{ changed: [] }>()

const { t } = useI18n()
const supabase = useSupabaseClient<Database>()
const config = useRuntimeConfig()
const op = useOperator()
const notify = useNotify()

type State = 'loading' | 'ready' | 'otherTracker' | 'failed'
const state = ref<State>('loading')
const deviceId = ref<string | null>(null)
const busy = ref(false)
const confirmReplace = ref(false)
// Answers of an older request (closed and opened for another vehicle
// meanwhile) are dropped.
let request = 0

async function load(replace: boolean) {
  const v = props.vehicle
  if (!v) return
  const mine = ++request
  if (!replace) state.value = 'loading'
  busy.value = true
  const { data, error } = await supabase.rpc('issue_vehicle_phone_id', { p_vehicle_id: v.id, p_replace: replace })
  if (mine !== request) return
  busy.value = false
  if (error) {
    if (error.code === OTHER_TRACKER_CODE && !replace) {
      state.value = 'otherTracker'
      return
    }
    if (replace) {
      notify.error(error)
      return
    }
    state.value = 'failed'
    return
  }
  const changed = data !== v.traccar_device_id
  deviceId.value = data
  state.value = 'ready'
  if (replace) notify.success(t('busPhone.replaced'))
  if (changed) emit('changed')
}

watch(open, (isOpen) => {
  if (isOpen) {
    deviceId.value = null
    void load(false)
  }
  else {
    request++
    busy.value = false
    confirmReplace.value = false
  }
}, { immediate: true })

async function replace() {
  await load(true)
  confirmReplace.value = false
}

const result = computed(() => {
  const o = op.operator.value
  if (!o || !props.vehicle || !deviceId.value) return null
  return busPhonePayload({
    positionsUrl: positionsUrlFrom(config.public),
    deviceId: deviceId.value,
    vehicleName: props.vehicle.name,
    operatorName: pickText(o.name, o.languages[0] ?? 'ja', o.languages),
  })
})
</script>

<template>
  <v-dialog v-model="open" max-width="480" scrollable>
    <v-card :title="t('busPhone.title', { vehicle: vehicle?.name ?? '' })" data-testid="bus-phone">
      <v-card-text>
        <div v-if="state === 'loading'" class="d-flex justify-center py-8">
          <v-progress-circular indeterminate color="primary" :aria-label="t('busPhone.loading')" />
        </div>

        <template v-else-if="state === 'otherTracker'">
          <v-alert type="warning" variant="tonal" density="compact" class="mb-3" data-testid="bus-phone-other-tracker">{{ t('busPhone.otherTracker') }}</v-alert>
          <v-btn color="primary" variant="flat" :loading="busy" data-testid="bus-phone-switch" @click="load(true)">{{ t('busPhone.switchToPhone') }}</v-btn>
        </template>

        <v-alert v-else-if="state === 'failed'" type="error" variant="tonal" density="compact" data-testid="bus-phone-failed">{{ t('busPhone.failed') }}</v-alert>

        <template v-else-if="result && 'payload' in result">
          <p class="text-body-2 mb-3">{{ t('busPhone.text', { vehicle: vehicle?.name ?? '' }) }}</p>
          <div class="d-flex justify-center mb-3">
            <QrCode :value="result.payload" :size="280" :label="t('busPhone.qrLabel', { vehicle: vehicle?.name ?? '' })" data-testid="bus-phone-qr" :data-payload="result.payload" />
          </div>
          <v-alert v-if="result.localOnly" type="warning" variant="tonal" density="compact" class="mb-3" data-testid="bus-phone-local">{{ t('phoneSetup.localOnly') }}</v-alert>
          <ol class="text-body-2 pl-5">
            <li>{{ t('busPhone.step1') }}</li>
            <li>{{ t('busPhone.step2') }}</li>
            <li>{{ t('busPhone.step3', { vehicle: vehicle?.name ?? '' }) }}</li>
          </ol>
          <p class="text-caption text-medium-emphasis mt-3">{{ t('busPhone.keepPrivate') }}</p>
        </template>
        <v-alert v-else-if="result" type="info" variant="tonal" density="compact" data-testid="bus-phone-problem">{{ t(`busPhone.problem.${result.problem}`) }}</v-alert>
      </v-card-text>
      <v-card-actions>
        <v-btn v-if="state === 'ready'" variant="text" color="error" prepend-icon="mdi-refresh" data-testid="bus-phone-replace" @click="confirmReplace = true">{{ t('busPhone.replace') }}</v-btn>
        <v-spacer />
        <v-btn variant="text" @click="open = false">{{ t('common.done') }}</v-btn>
      </v-card-actions>
    </v-card>
    <ConfirmDialog
      v-model="confirmReplace"
      :title="t('busPhone.replaceTitle')"
      :text="t('busPhone.replaceText', { vehicle: vehicle?.name ?? '' })"
      :confirm-label="t('busPhone.replaceConfirm')"
      :busy="busy"
      @confirm="replace"
    />
  </v-dialog>
</template>
