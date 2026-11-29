<script setup lang="ts">
// The vehicles one driver may drive (driver_vehicle): they can start shifts
// on these, and see their trips on Today. The other side of
// DriverVehicleDialog (drivers of one vehicle).
import type { Database } from '~/types/database.types'

const props = defineProps<{
  person: { userId: string, label: string } | null
  vehicles: readonly { id: string, name: string, active: boolean }[]
  assigned: readonly string[]
}>()
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ saved: [] }>()

const { t } = useI18n()
const supabase = useSupabaseClient<Database>()
const op = useOperator()
const notify = useNotify()

const selected = ref<string[]>([])
const busy = ref(false)

watch(open, (isOpen) => {
  if (isOpen) selected.value = [...props.assigned]
}, { immediate: true })

async function save() {
  const operatorId = op.currentId.value
  if (!props.person || !operatorId) return
  const userId = props.person.userId
  const { add, remove } = diffIds(props.assigned, selected.value)
  busy.value = true
  const results = await Promise.all([
    add.length > 0
      ? supabase.from('driver_vehicle').insert(add.map(vehicleId => ({ operator_id: operatorId, user_id: userId, vehicle_id: vehicleId })))
      : null,
    remove.length > 0
      ? supabase.from('driver_vehicle').delete().eq('operator_id', operatorId).eq('user_id', userId).in('vehicle_id', remove)
      : null,
  ])
  busy.value = false
  const failed = results.find(r => r?.error)
  if (failed?.error) {
    notify.error(failed.error)
    emit('saved')
    return
  }
  notify.success(t('common.saved'))
  open.value = false
  emit('saved')
}
</script>

<template>
  <v-dialog v-model="open" max-width="480" scrollable>
    <v-card :title="t('staff.vehiclesTitle', { person: person?.label ?? '' })">
      <v-card-text>
        <p class="text-body-2 mb-3">{{ t('staff.vehiclesText') }}</p>
        <template v-if="vehicles.length > 0">
          <v-checkbox
            v-for="v in vehicles"
            :key="v.id"
            v-model="selected"
            :value="v.id"
            :label="v.active ? v.name : `${v.name} (${t('staff.inactive')})`"
            density="compact"
            hide-details
            data-testid="vehicle-option"
          />
        </template>
        <v-alert v-else type="info" variant="tonal" density="compact">{{ t('staff.noVehicles') }}</v-alert>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="open = false">{{ t('common.cancel') }}</v-btn>
        <v-btn color="primary" variant="flat" :loading="busy" :disabled="vehicles.length === 0" data-testid="save-vehicles" @click="save">{{ t('common.save') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
