<script setup lang="ts">
// Delete a route pattern (office#53), but only one that nothing uses.
// Deleting a pattern takes its timetable trips and all their runs (planned,
// running and past) with it (on delete cascade in the schema), so Office
// first asks what uses it. Timetable trips are removed on the Schedule page
// (their runs go with them there, as before); a pattern that extra trips
// use stays, so their record stays. Its stop list goes with it; the stops
// themselves stay.
import type { Database } from '~/types/database.types'

const props = defineProps<{ pattern: { id: string, name: string } }>()
const emit = defineEmits<{ deleted: [] }>()

const { t } = useI18n()
const supabase = useSupabaseClient<Database>()
const notify = useNotify()

const checking = ref(false)
const busy = ref(false)
const confirm = ref(false)
const blocked = ref(false)
const use = ref({ timetable: 0, extra: 0 })

/** Timetable trips, and extra (live) trips, that use the pattern. */
async function patternUse(id: string) {
  const [trips, live] = await Promise.all([
    supabase.from('trip').select('id', { count: 'exact', head: true }).eq('pattern_id', id),
    supabase.from('trip_instance').select('id', { count: 'exact', head: true }).eq('pattern_id', id).eq('kind', 'live'),
  ])
  if (trips.error) throw trips.error
  if (live.error) throw live.error
  return { timetable: trips.count ?? 0, extra: live.count ?? 0 }
}

async function ask() {
  checking.value = true
  try {
    use.value = await patternUse(props.pattern.id)
    if (use.value.timetable > 0 || use.value.extra > 0) blocked.value = true
    else confirm.value = true
  }
  catch (err) {
    notify.error(err)
  }
  finally {
    checking.value = false
  }
}

async function remove() {
  busy.value = true
  try {
    // Asked again right before: a trip may have been added since.
    const now = await patternUse(props.pattern.id)
    if (now.timetable > 0 || now.extra > 0) {
      use.value = now
      confirm.value = false
      blocked.value = true
      return
    }
    const { error } = await supabase.from('trip_pattern').delete().eq('id', props.pattern.id)
    if (error) throw error
    confirm.value = false
    notify.success(t('common.deleted'))
    emit('deleted')
  }
  catch (err) {
    notify.error(err)
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <v-btn variant="text" color="error" prepend-icon="mdi-delete" :loading="checking" data-testid="pattern-delete" @click="ask">
    {{ t('patterns.delete') }}
  </v-btn>
  <ConfirmDialog
    v-model="confirm"
    :title="t('patterns.deleteTitle', { name: pattern.name })"
    :text="t('patterns.deleteText')"
    :confirm-label="t('common.delete')"
    :busy="busy"
    @confirm="remove"
  />
  <v-dialog v-model="blocked" max-width="480">
    <v-card :title="t('patterns.cannotDeleteTitle')" data-testid="pattern-in-use">
      <v-card-text>
        <p v-if="use.timetable > 0" class="mb-3">{{ t('patterns.usedByTimetable', { n: use.timetable }, use.timetable) }}</p>
        <p v-if="use.extra > 0">{{ t('patterns.usedByExtraTrips', { n: use.extra }, use.extra) }}</p>
      </v-card-text>
      <v-card-actions>
        <v-btn v-if="use.timetable > 0" variant="text" prepend-icon="mdi-timetable" to="/schedule">{{ t('patterns.openSchedule') }}</v-btn>
        <v-spacer />
        <v-btn color="primary" variant="flat" @click="blocked = false">{{ t('common.close') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
