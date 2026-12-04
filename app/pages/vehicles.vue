<script setup lang="ts">
// Vehicles with their current state and drivers. The tracker ID
// (vehicle.traccar_device_id) decides whose bus a tracker's positions belong
// to, so only the Buspilot team sets it (column privilege in the schema);
// editors see it read-only, and only for vehicles with an installed tracker
// (no sign-in, or an ID already set). The screen never says "Traccar".
// A phone that stays in a bus gets its ID from Office instead (BusPhoneDialog,
// server#50): the table shows "bus phone" for such IDs, never the ID, since
// it is the credential for the bus's location.
// "Sign-in required" (server#29): positions only from the phone of an open
// shift. Only owners switch it (trigger in the schema); editors see it.
import type { Database } from '~/types/database.types'

definePageMeta({ roles: ['owner', 'editor'] })

type T = Database['public']['Tables']
type VehicleRow = T['vehicle']['Row']
type StateRow = T['vehicle_state']['Row']

const { t } = useI18n()
const supabase = useSupabaseClient<Database>()
const config = useRuntimeConfig()
const op = useOperator()
const notify = useNotify()

const vehicles = shallowRef<VehicleRow[]>([])
const states = shallowRef<StateRow[]>([])
const activeTrips = shallowRef<{ id: string, status: string }[]>([])
const drivers = shallowRef<string[]>([])
// The tracker column only when at least one vehicle has a tracker.
const showTrackers = computed(() => vehicles.value.some(hasTracker))
const assignments = shallowRef<{ user_id: string, vehicle_id: string }[]>([])
const now = ref(new Date())
const staffNames = useStaffNames()
const user = useSupabaseUser()

const { loading, error, reload } = useOperatorLoader(async (operatorId, isStale) => {
  now.value = new Date()
  const [v, s, d, dv] = await Promise.all([
    supabase.from('vehicle').select('*').eq('operator_id', operatorId).order('name'),
    supabase.from('vehicle_state').select('*').eq('operator_id', operatorId),
    supabase.from('staff_role').select('user_id').eq('operator_id', operatorId).eq('role', 'driver').order('created_at'),
    supabase.from('driver_vehicle').select('user_id, vehicle_id').eq('operator_id', operatorId),
    // Best effort: without names, drivers show as id labels.
    staffNames.load(operatorId, isStale),
  ])
  if (isStale()) return
  for (const res of [v, s, d, dv]) if (res.error) throw res.error
  vehicles.value = v.data ?? []
  states.value = s.data ?? []
  drivers.value = (d.data ?? []).map(x => x.user_id)
  assignments.value = dv.data ?? []
  const tripIds = states.value.map(x => x.trip_instance_id).filter((id): id is string => !!id)
  if (tripIds.length > 0) {
    const ti = await supabase.from('trip_instance').select('id, status').in('id', tripIds)
    if (isStale()) return
    if (ti.error) throw ti.error
    activeTrips.value = ti.data
  }
  else {
    activeTrips.value = []
  }
})

function stateOf(v: VehicleRow) {
  const s = states.value.find(x => x.vehicle_id === v.id)
  if (!s) return { label: t('vehicles.state.noData'), tone: 'unknown' as const, detail: '' }
  const age = (now.value.getTime() - new Date(s.recorded_at).getTime()) / 1000
  const trip = activeTrips.value.find(x => x.id === s.trip_instance_id)
  const detail = t('vehicles.lastPosition', { time: formatClock(s.recorded_at, op.timezone.value), date: dateInTimeZone(new Date(s.recorded_at), op.timezone.value) })
  if (trip?.status === 'active') {
    return age > Number(config.public.stalePositionSeconds)
      // No recent position: the brand's "unknown" grey, not the delayed orange.
      ? { label: t('vehicles.state.stale'), tone: 'unknown' as const, detail }
      : { label: t('vehicles.state.onTrip'), tone: 'primary' as const, detail }
  }
  return { label: t('vehicles.state.idle'), tone: 'unknown' as const, detail }
}

// Drivers
const driversOf = (v: VehicleRow) => assignments.value.filter(a => a.vehicle_id === v.id).map(a => a.user_id)
// Names from list_staff; drivers without a name are "Driver 1a2b3c4d".
const driverLabel = (userId: string) => personLabel(userId, staffNames.names.value, user.value?.sub ?? null, {
  you: t('drivers.you'),
  driver: t('drivers.driver'),
  unknown: t('drivers.unknown'),
})
const driverDialog = ref(false)
const driverVehicle = ref<VehicleRow | null>(null)
function openDrivers(v: VehicleRow) {
  driverVehicle.value = v
  driverDialog.value = true
}

// "Connect a phone" (setup QR code for the vehicle app)
const phoneDialog = ref(false)

// "Connect a phone that stays in this bus" (per vehicle without sign-in)
const busPhoneDialog = ref(false)
const busPhoneVehicle = ref<VehicleRow | null>(null)
function openBusPhone(v: VehicleRow) {
  busPhoneVehicle.value = v
  busPhoneDialog.value = true
}
// The dialog's vehicle follows reloads (its ID changes when the code is made or replaced).
watch(vehicles, (list) => {
  const current = busPhoneVehicle.value
  if (current) busPhoneVehicle.value = list.find(v => v.id === current.id) ?? current
})

// Dialog
const dialog = ref(false)
const editing = ref<VehicleRow | null>(null)
const name = ref('')
const capacity = ref<string>('')
const active = ref(true)
const signIn = ref(true)
// The read-only tracker ID in the dialog follows the sign-in switch: turning
// sign-in off means a device kept in the bus, whose ID the Buspilot team sets.
const dialogHasTracker = computed(() => hasTracker({ sign_in_required: signIn.value, traccar_device_id: editing.value?.traccar_device_id ?? null }))
const busy = ref(false)
function openDialog(v: VehicleRow | null) {
  editing.value = v
  name.value = v?.name ?? ''
  capacity.value = v?.capacity ? String(v.capacity) : ''
  active.value = v?.active ?? true
  signIn.value = v?.sign_in_required ?? true
  dialog.value = true
}
const capacityValue = computed(() => (capacity.value.trim() === '' ? null : Number(capacity.value)))
const valid = computed(() => !!name.value.trim() && (capacityValue.value === null || (Number.isInteger(capacityValue.value) && capacityValue.value > 0)))

async function save() {
  if (!valid.value || !op.currentId.value) return
  busy.value = true
  // Only the columns editors may write: never traccar_device_id.
  // sign_in_required only from owners: the schema refuses a change by others.
  const values = {
    name: name.value.trim(),
    capacity: capacityValue.value,
    active: active.value,
    ...(op.isOwner.value ? { sign_in_required: signIn.value } : {}),
  }
  const { error: err } = editing.value
    ? await supabase.from('vehicle').update(values).eq('id', editing.value.id)
    : await supabase.from('vehicle').insert({ ...values, operator_id: op.currentId.value })
  busy.value = false
  if (err) return notify.error(err)
  notify.success(t('common.saved'))
  dialog.value = false
  await reload()
}
</script>

<template>
  <div>
    <PageHeader :title="t('vehicles.title')">
      <v-btn variant="tonal" prepend-icon="mdi-cellphone-link" data-testid="connect-phone" @click="phoneDialog = true">{{ t('vehicles.connectPhone') }}</v-btn>
      <v-btn color="primary" prepend-icon="mdi-plus" @click="openDialog(null)">{{ t('vehicles.new') }}</v-btn>
    </PageHeader>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-4">{{ t('common.loadFailed', { message: error }) }}</v-alert>

    <v-card v-if="vehicles.length > 0" border flat>
      <v-table data-testid="vehicles-table">
        <thead>
          <tr>
            <th>{{ t('vehicles.name') }}</th>
            <th>{{ t('vehicles.capacity') }}</th>
            <th v-if="showTrackers">{{ t('vehicles.trackerId') }}</th>
            <th>{{ t('vehicles.signIn') }}</th>
            <th>{{ t('vehicles.stateLabel') }}</th>
            <th>{{ t('drivers.title') }}</th>
            <th>{{ t('vehicles.active') }}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="v in vehicles" :key="v.id">
            <td>{{ v.name }}</td>
            <td class="tabular">{{ v.capacity ?? '—' }}</td>
            <td v-if="showTrackers" class="tabular" data-testid="vehicle-tracker">
              <span v-if="isBusPhoneId(v.traccar_device_id)" data-testid="vehicle-bus-phone">{{ t('vehicles.busPhone') }}</span>
              <span v-else-if="v.traccar_device_id">{{ v.traccar_device_id }}</span>
              <span v-else-if="hasTracker(v)" class="text-medium-emphasis">{{ t('vehicles.trackerNotSet') }}</span>
              <template v-else>
                <span class="text-medium-emphasis" aria-hidden="true">—</span>
                <span class="d-sr-only">{{ t('vehicles.noTracker') }}</span>
              </template>
            </td>
            <td data-testid="vehicle-sign-in">
              <StatusChip :tone="v.sign_in_required ? 'primary' : 'unknown'">{{ v.sign_in_required ? t('vehicles.signInRequired') : t('vehicles.noSignIn') }}</StatusChip>
            </td>
            <td>
              <StatusChip :tone="stateOf(v).tone">{{ stateOf(v).label }}</StatusChip>
              <div v-if="stateOf(v).detail" class="text-caption text-medium-emphasis">{{ stateOf(v).detail }}</div>
            </td>
            <td>
              <div class="d-flex flex-wrap align-center ga-1" data-testid="vehicle-drivers">
                <v-chip v-for="d in driversOf(v)" :key="d" size="small" variant="tonal" prepend-icon="mdi-card-account-details-outline">{{ driverLabel(d) }}</v-chip>
                <span v-if="driversOf(v).length === 0" class="text-caption text-medium-emphasis">{{ t('drivers.anyDriver') }}</span>
                <v-btn size="small" variant="text" icon="mdi-account-edit" :aria-label="t('drivers.assign')" :title="t('drivers.assign')" data-testid="assign-drivers" @click="openDrivers(v)" />
              </div>
            </td>
            <td><v-icon :icon="v.active ? 'mdi-check' : 'mdi-minus'" :aria-label="v.active ? t('common.yes') : t('common.no')" /></td>
            <td class="text-right text-no-wrap">
              <v-btn
                v-if="!v.sign_in_required"
                size="small"
                variant="text"
                icon="mdi-qrcode"
                :aria-label="t('vehicles.connectBusPhone')"
                :title="t('vehicles.connectBusPhone')"
                data-testid="connect-bus-phone"
                @click="openBusPhone(v)"
              />
              <v-btn size="small" variant="text" icon="mdi-pencil" :aria-label="t('common.edit')" @click="openDialog(v)" />
            </td>
          </tr>
        </tbody>
      </v-table>
    </v-card>
    <EmptyState v-else-if="!loading" icon="mdi-bus" :title="t('vehicles.empty')" />

    <PhoneSetupDialog v-model="phoneDialog" />
    <BusPhoneDialog v-model="busPhoneDialog" :vehicle="busPhoneVehicle" @changed="reload" />
    <DriverVehicleDialog v-model="driverDialog" :vehicle="driverVehicle" :drivers="drivers" :assigned="driverVehicle ? driversOf(driverVehicle) : []" :label-of="driverLabel" @saved="reload" />

    <v-dialog v-model="dialog" max-width="480">
      <v-card :title="editing ? t('vehicles.edit') : t('vehicles.new')">
        <v-card-text>
          <v-text-field v-model="name" :label="t('vehicles.name')" :maxlength="TEXT_MAX.shortName" :counter="TEXT_MAX.shortName" autofocus />
          <v-text-field v-model="capacity" type="number" min="1" :label="t('vehicles.capacity')" />
          <v-text-field
            v-if="dialogHasTracker"
            :model-value="isBusPhoneId(editing?.traccar_device_id) ? t('vehicles.busPhone') : (editing?.traccar_device_id ?? '')"
            :label="t('vehicles.trackerId')"
            :placeholder="t('vehicles.trackerNotSet')"
            :hint="t('vehicles.trackerHint')"
            persistent-hint
            persistent-placeholder
            readonly
            disabled
            data-testid="tracker-id"
          />
          <v-switch v-model="active" color="primary" :label="t('vehicles.active')" class="mt-2" hide-details />
          <v-switch
            v-model="signIn"
            color="primary"
            :label="t('vehicles.signInRequired')"
            :disabled="!op.isOwner.value"
            :hint="op.isOwner.value ? (signIn ? t('vehicles.signInHint') : t('vehicles.noSignInHint')) : t('vehicles.signInOwnerOnly')"
            persistent-hint
            data-testid="sign-in-switch"
          />
          <v-alert v-if="signIn && editing?.traccar_device_id" type="warning" variant="tonal" density="compact" class="mt-2" data-testid="sign-in-tracker-warning">{{ t('vehicles.signInTrackerWarning') }}</v-alert>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="dialog = false">{{ t('common.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :loading="busy" :disabled="!valid" @click="save">{{ t('common.save') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>
