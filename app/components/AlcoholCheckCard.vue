<script setup lang="ts">
// Alcohol check setting (server#36): short self-declaration or full legal
// record, and N hours for the short one. Saving calls
// create_alcohol_check_template, which saves the setting on the operator and
// creates or rebuilds the shift-start and shift-end alcohol checks. The short
// check does not meet the legal duty of operators that must appoint a safe
// driving manager (安全運転管理者), so the card says so when it is picked.
import type { Database } from '~/types/database.types'
import type { AlcoholKind, AlcoholSetting } from '~/utils/alcoholCheck'

const props = defineProps<{
  saved: AlcoholSetting
  /** The operator has no alcohol check checklist for at least one moment. */
  missing: boolean
  /** It has none at all (first setup). */
  none: boolean
}>()
const emit = defineEmits<{ saved: [] }>()

const { t } = useI18n()
const supabase = useSupabaseClient<Database>()
const op = useOperator()
const notify = useNotify()

const kind = ref<AlcoholKind>(props.saved.kind)
const hoursText = ref(String(props.saved.hours))
watch(() => props.saved, (s) => {
  kind.value = s.kind
  hoursText.value = String(s.hours)
})

const hours = computed(() => parseAlcoholHours(hoursText.value))
const hoursRule = () => hours.value !== null || t('alcoholCheck.hoursInvalid', { min: ALCOHOL_HOURS_MIN, max: ALCOHOL_HOURS_MAX })
// Hours only count for the short check; keep the saved ones otherwise.
const draft = computed<AlcoholSetting>(() => ({
  kind: kind.value,
  hours: kind.value === 'short' ? (hours.value ?? props.saved.hours) : props.saved.hours,
}))
const changed = computed(() => alcoholSettingChanged(props.saved, draft.value, props.missing))
const canSave = computed(() => changed.value && (kind.value === 'full' || hours.value !== null))

// First setup adds; a deleted moment is added back; otherwise it saves.
const buttonLabel = computed(() => {
  if (props.none) return t('alcoholCheck.add')
  if (props.missing && !alcoholSettingChanged(props.saved, draft.value, false)) return t('alcoholCheck.addMissing')
  return t('common.save')
})

const busy = ref(false)
async function save() {
  const operatorId = op.currentId.value
  if (!operatorId || !canSave.value) return
  busy.value = true
  const { error } = await supabase.rpc('create_alcohol_check_template', {
    p_operator_id: operatorId,
    p_kind: draft.value.kind,
    p_hours: draft.value.hours,
  })
  busy.value = false
  if (error) return notify.error(error)
  notify.success(props.missing ? t('alcoholCheck.added') : t('alcoholCheck.saved'))
  emit('saved')
}
</script>

<template>
  <v-card border flat class="mb-6" data-testid="alcohol-setting">
    <v-card-item prepend-icon="mdi-glass-wine" :title="t('alcoholCheck.title')" />
    <v-card-text>
      <p class="text-body-2 text-medium-emphasis mb-2">{{ t('alcoholCheck.kept') }}</p>
      <v-radio-group v-model="kind" :label="t('alcoholCheck.kind')" hide-details class="mb-2" data-testid="alcohol-kind">
        <v-radio value="short" data-testid="alcohol-kind-short">
          <template #label>
            <div class="py-1">
              <div class="font-weight-bold">{{ t('alcoholCheck.short') }}</div>
              <div class="text-body-2 text-medium-emphasis">{{ t('alcoholCheck.shortText', { n: draft.hours }) }}</div>
            </div>
          </template>
        </v-radio>
        <v-radio value="full" data-testid="alcohol-kind-full">
          <template #label>
            <div class="py-1">
              <div class="font-weight-bold">{{ t('alcoholCheck.full') }}</div>
              <div class="text-body-2 text-medium-emphasis">{{ t('alcoholCheck.fullText') }}</div>
            </div>
          </template>
        </v-radio>
      </v-radio-group>

      <template v-if="kind === 'short'">
        <v-text-field
          v-model="hoursText"
          type="number"
          inputmode="numeric"
          :min="ALCOHOL_HOURS_MIN"
          :max="ALCOHOL_HOURS_MAX"
          :label="t('alcoholCheck.hours')"
          :suffix="t('alcoholCheck.hoursSuffix')"
          :rules="[hoursRule]"
          :hint="t('alcoholCheck.hoursHint')"
          persistent-hint
          class="mt-2 mb-4"
          style="max-width: 320px"
          data-testid="alcohol-hours"
        />
        <v-alert type="warning" variant="tonal" role="note" :title="t('alcoholCheck.shortWarningTitle')" class="mb-2" data-testid="alcohol-short-warning">
          {{ t('alcoholCheck.shortWarning') }}
        </v-alert>
      </template>

      <p v-if="!none && saved.kind !== kind" class="text-body-2 mt-2" data-testid="alcohol-switch-note">
        {{ t('alcoholCheck.switchNote') }}
      </p>
    </v-card-text>
    <v-card-actions>
      <v-btn
        color="primary"
        :variant="none ? 'flat' : 'tonal'"
        :disabled="!canSave"
        :loading="busy"
        data-testid="save-alcohol-check"
        @click="save"
      >
        {{ buttonLabel }}
      </v-btn>
    </v-card-actions>
  </v-card>
</template>
