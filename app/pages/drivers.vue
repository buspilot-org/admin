<script setup lang="ts">
// Drivers and assistants: staff with the driver role. A driver starts shifts
// on the vehicles chosen here (driver_vehicle); any staff member can join a
// shift as an assistant, so assistants need no vehicles. Owners remove staff
// (staff_role, RLS: owners only). Inviting staff needs a server function that
// does not exist yet (see the info box).
import type { Database } from '~/types/database.types'

definePageMeta({ roles: ['owner', 'editor'] })

const { t } = useI18n()
const supabase = useSupabaseClient<Database>()
const op = useOperator()
const notify = useNotify()
const staffNames = useStaffNames()

const drivers = shallowRef<{ user_id: string, created_at: string }[]>([])
const vehicles = shallowRef<{ id: string, name: string, active: boolean }[]>([])
const assignments = shallowRef<{ user_id: string, vehicle_id: string }[]>([])
const openCrew = shallowRef<{ user_id: string, role: string, shift: { vehicle_name: string, started_at: string } | null }[]>([])

const { loading, error, reload } = useOperatorLoader(async (operatorId, isStale) => {
  const [d, v, dv, crew] = await Promise.all([
    supabase.from('staff_role').select('user_id, created_at').eq('operator_id', operatorId).eq('role', 'driver').order('created_at'),
    supabase.from('vehicle').select('id, name, active').eq('operator_id', operatorId).order('name'),
    supabase.from('driver_vehicle').select('user_id, vehicle_id').eq('operator_id', operatorId),
    supabase.from('shift_crew').select('user_id, role, shift!inner(vehicle_name, started_at, ended_at)').eq('operator_id', operatorId).is('left_at', null).is('shift.ended_at', null),
  ])
  if (isStale()) return
  for (const res of [d, v, dv, crew]) if (res.error) throw res.error
  drivers.value = d.data ?? []
  vehicles.value = v.data ?? []
  assignments.value = dv.data ?? []
  openCrew.value = (crew.data ?? []) as unknown as typeof openCrew.value
  await staffNames.load(operatorId, isStale)
})

const vehiclesOf = (userId: string) => assignments.value.filter(a => a.user_id === userId).map(a => a.vehicle_id)
const vehicleName = (id: string) => vehicles.value.find(v => v.id === id)?.name ?? '—'
const inShift = (userId: string) => openCrew.value.find(c => c.user_id === userId) ?? null

// Vehicles of one driver
const vehicleDialog = ref(false)
const person = ref<{ userId: string, label: string } | null>(null)
function openVehicles(userId: string) {
  person.value = { userId, label: staffNames.label(userId) }
  vehicleDialog.value = true
}

const phoneDialog = ref(false)

// Remove (owners)
const removeDialog = ref(false)
const removing = ref<string | null>(null)
const busy = ref(false)
function askRemove(userId: string) {
  removing.value = userId
  removeDialog.value = true
}
async function remove() {
  const operatorId = op.currentId.value
  if (!removing.value || !operatorId) return
  busy.value = true
  // driver_vehicle rows go with the role (foreign key cascade). The shift log
  // and records stay: they keep the person's id and a copy of the name.
  const { data, error: err } = await supabase
    .from('staff_role')
    .delete()
    .eq('operator_id', operatorId)
    .eq('user_id', removing.value)
    .eq('role', 'driver')
    .select('user_id')
  busy.value = false
  if (err) return notify.error(err)
  if (!data || data.length === 0) return notify.error(t('staff.removeRefused'))
  removeDialog.value = false
  notify.success(t('staff.removed'))
  await reload()
}
</script>

<template>
  <div>
    <PageHeader :title="t('staff.title')" :subtitle="t('staff.subtitle')">
      <v-btn variant="tonal" prepend-icon="mdi-cellphone-link" data-testid="connect-phone" @click="phoneDialog = true">{{ t('vehicles.connectPhone') }}</v-btn>
    </PageHeader>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-4">{{ t('common.loadFailed', { message: error }) }}</v-alert>

    <v-alert type="info" variant="tonal" density="compact" class="mb-4" icon="mdi-account-plus" data-testid="invite-info">
      <div class="font-weight-bold">{{ t('staff.inviteTitle') }}</div>
      <div class="text-body-2">{{ t('staff.inviteText') }}</div>
    </v-alert>

    <v-card v-if="drivers.length > 0" border flat>
      <v-list lines="three" data-testid="staff-list">
        <template v-for="(d, i) in drivers" :key="d.user_id">
          <v-divider v-if="i > 0" />
          <v-list-item data-testid="staff-row" :data-user-id="d.user_id">
            <template #prepend>
              <v-avatar color="primary" variant="tonal"><v-icon icon="mdi-card-account-details-outline" /></v-avatar>
            </template>
            <v-list-item-title class="font-weight-bold">{{ staffNames.label(d.user_id) }}</v-list-item-title>
            <div class="d-flex flex-wrap align-center ga-1 mt-1" data-testid="staff-vehicles">
              <v-chip v-for="vid in vehiclesOf(d.user_id)" :key="vid" size="small" variant="tonal" prepend-icon="mdi-bus">{{ vehicleName(vid) }}</v-chip>
              <span v-if="vehiclesOf(d.user_id).length === 0" class="text-caption text-medium-emphasis">{{ t('staff.assistantOnly') }}</span>
            </div>
            <div v-if="inShift(d.user_id)" class="mt-1">
              <StatusChip tone="primary" data-testid="staff-in-shift">
                {{ t('staff.inShift', { vehicle: inShift(d.user_id)!.shift?.vehicle_name ?? '', time: formatClock(inShift(d.user_id)!.shift?.started_at ?? new Date(), op.timezone.value) }) }}
              </StatusChip>
            </div>
            <template #append>
              <div class="d-flex flex-column flex-sm-row ga-1">
                <v-btn size="small" variant="tonal" prepend-icon="mdi-bus" data-testid="edit-staff-vehicles" @click="openVehicles(d.user_id)">{{ t('staff.vehicles') }}</v-btn>
                <v-btn v-if="op.isOwner.value" size="small" variant="text" color="error" prepend-icon="mdi-account-remove" data-testid="remove-staff" @click="askRemove(d.user_id)">{{ t('staff.remove') }}</v-btn>
              </div>
            </template>
          </v-list-item>
        </template>
      </v-list>
    </v-card>
    <EmptyState v-else-if="!loading" icon="mdi-card-account-details-outline" :title="t('staff.empty')" :text="t('staff.emptyText')" />

    <PhoneSetupDialog v-model="phoneDialog" />
    <StaffVehicleDialog v-model="vehicleDialog" :person="person" :vehicles="vehicles" :assigned="person ? vehiclesOf(person.userId) : []" @saved="reload" />

    <ConfirmDialog
      v-model="removeDialog"
      :title="t('staff.removeTitle', { person: removing ? staffNames.label(removing) : '' })"
      :text="t('staff.removeText')"
      :confirm-label="t('staff.remove')"
      :busy="busy"
      @confirm="remove"
    >
      <v-card-text v-if="removing && inShift(removing)" class="pt-0">
        <v-alert type="warning" variant="tonal" density="compact" data-testid="remove-in-shift">{{ t('staff.removeInShift') }}</v-alert>
      </v-card-text>
    </ConfirmDialog>
  </div>
</template>
