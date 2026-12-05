<script setup lang="ts">
// The number of buses the operator declares (office#88, server#168). It
// decides the plan's size; paused buses need not be counted. Owners change
// it (set_declared_buses), editors see it. The page remounts the card for
// each operator, so an open edit never carries over to another operator.
import type { Database } from '~/types/database.types'

const props = defineProps<{
  /** The declared count, or null when not set yet. */
  declared: number | null
}>()
const emit = defineEmits<{ saved: [value: number] }>()

const { t } = useI18n()
const supabase = useSupabaseClient<Database>()
const op = useOperator()
const notify = useNotify()

const editing = ref(false)
const input = ref<string | null>('')
const inputText = computed(() => String(input.value ?? '').trim())
const busy = ref(false)
const parsed = computed(() => parseBusCount(inputText.value))

function edit() {
  input.value = props.declared === null ? '' : String(props.declared)
  editing.value = true
}

async function save() {
  const operatorId = op.currentId.value
  if (busy.value || parsed.value === null || !operatorId) return
  busy.value = true
  const { error } = await supabase.rpc('set_declared_buses', { p_operator_id: operatorId, p_declared_buses: parsed.value })
  busy.value = false
  if (error) return notify.error(error)
  notify.success(t('common.saved'))
  editing.value = false
  emit('saved', parsed.value)
}
</script>

<template>
  <v-card border flat data-testid="bus-count">
    <v-card-text class="d-flex flex-wrap align-center ga-4">
      <div class="flex-grow-1" style="min-width: 240px">
        <div class="text-subtitle-1">{{ t('vehicles.busCount.title') }}</div>
        <div class="text-body-2 text-medium-emphasis">{{ t('vehicles.busCount.explain') }}</div>
      </div>
      <div v-if="editing" class="d-flex align-center ga-2">
        <v-text-field
          v-model="input"
          inputmode="numeric"
          :label="t('vehicles.busCount.label')"
          :error-messages="inputText !== '' && parsed === null ? [t('vehicles.busCount.invalid', { max: MAX_DECLARED_BUSES })] : []"
          density="compact"
          hide-details="auto"
          style="width: 140px"
          autofocus
          data-testid="bus-count-input"
          @keydown.enter="save"
        />
        <v-btn variant="text" @click="editing = false">{{ t('common.cancel') }}</v-btn>
        <v-btn color="primary" variant="flat" :loading="busy" :disabled="parsed === null" data-testid="bus-count-save" @click="save">{{ t('common.save') }}</v-btn>
      </div>
      <template v-else>
        <div class="text-h5 tabular" data-testid="bus-count-value">
          {{ declared === null ? t('vehicles.busCount.notSet') : t('vehicles.busCount.value', { n: declared }, declared) }}
        </div>
        <v-btn v-if="op.isOwner.value" variant="tonal" prepend-icon="mdi-pencil" data-testid="bus-count-edit" @click="edit">{{ t('common.edit') }}</v-btn>
        <span v-else class="text-caption text-medium-emphasis">{{ t('vehicles.busCount.ownerOnly') }}</span>
      </template>
    </v-card-text>
  </v-card>
</template>
