<script setup lang="ts">
// Stop using a route pattern (office#55, server#78): sets
// trip_pattern.archived_at. The pattern keeps its stops, runs and
// recordings, but no longer shows on the route page, in the 時刻表 picker or
// in the rider app, and gets no new trips. The server refuses while a
// timetable trip uses it, or a run of it is running or planned (55006).
// Riders who follow a stop only for this pattern's route are told by the
// server that the route no longer stops there.
import type { Database } from '~/types/database.types'

const props = defineProps<{ pattern: { id: string, name: string }, disabled?: boolean, variant?: 'text' | 'tonal' }>()
const emit = defineEmits<{ archived: [] }>()

const { t } = useI18n()
const supabase = useSupabaseClient<Database>()
const notify = useNotify()

const confirm = ref(false)
const busy = ref(false)
/** Why the server refused: timetable trips, or runs planned or running. */
const refused = ref<'timetable' | 'runs' | null>(null)

async function archive() {
  busy.value = true
  try {
    const { data, error } = await supabase.from('trip_pattern')
      .update({ archived_at: new Date().toISOString() })
      .eq('id', props.pattern.id)
      .is('archived_at', null)
      .select('id')
    if (error) throw error
    confirm.value = false
    // Nothing changed: archived or deleted meanwhile (the page shows which).
    notify.success(data.length > 0 ? t('patterns.archived') : t('patterns.alreadyArchived'))
    emit('archived')
  }
  catch (err) {
    const { code, message } = (err ?? {}) as { code?: string, message?: string }
    if (code === '55006') {
      confirm.value = false
      refused.value = message?.includes('timetable') ? 'timetable' : 'runs'
      return
    }
    notify.error(err)
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <v-btn :variant="variant ?? 'text'" prepend-icon="mdi-archive-outline" :disabled="disabled" data-testid="pattern-archive" @click="confirm = true">
    {{ t('patterns.archive') }}
  </v-btn>
  <ConfirmDialog
    v-model="confirm"
    :title="t('patterns.archiveTitle', { name: pattern.name })"
    :text="t('patterns.archiveText')"
    :confirm-label="t('patterns.archiveConfirm')"
    confirm-color="primary"
    :busy="busy"
    @confirm="archive"
  />
  <v-dialog :model-value="refused !== null" max-width="480" @update:model-value="refused = null">
    <v-card :title="t('patterns.cannotArchiveTitle')" data-testid="pattern-archive-refused">
      <v-card-text>{{ refused === 'timetable' ? t('patterns.archiveUsedByTimetable') : t('patterns.archiveRunsPlanned') }}</v-card-text>
      <v-card-actions>
        <v-btn v-if="refused === 'timetable'" variant="text" prepend-icon="mdi-timetable" :to="`/schedule?pattern=${pattern.id}`">{{ t('patterns.openSchedule') }}</v-btn>
        <v-spacer />
        <v-btn color="primary" variant="flat" @click="refused = null">{{ t('common.close') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
