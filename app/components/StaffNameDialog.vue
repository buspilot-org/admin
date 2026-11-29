<script setup lang="ts">
// Set a name (set_staff_display_name). For oneself (account menu): one's
// own name, shown at every operator one works for. For owners, someone on
// their staff: the name this operator gives, shown until the person has
// used this operator with a name of their own (can_rename). Empty clears it.
import type { Database } from '~/types/database.types'

const props = defineProps<{
  person: { userId: string, name: string | null, isMe: boolean } | null
}>()
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ saved: [name: string | null], refused: [] }>()

const { t } = useI18n()
const supabase = useSupabaseClient<Database>()
const notify = useNotify()
const op = useOperator()

const name = ref('')
const busy = ref(false)

watch(open, (isOpen) => {
  if (isOpen) name.value = props.person?.name ?? ''
}, { immediate: true })

const problem = computed(() => displayNameProblem(name.value))
const rules = [() => {
  const p = problem.value
  return p ? t(`staffName.${p}`, { max: DISPLAY_NAME_MAX }) : true
}]

async function save() {
  if (!props.person || problem.value || busy.value) return
  busy.value = true
  const { data, error } = await supabase.rpc('set_staff_display_name', {
    p_user_id: props.person.userId,
    p_display_name: cleanDisplayName(name.value) || null,
    // Owners rename for the current operator; one's own name needs none.
    ...(props.person.isMe ? {} : { p_operator_id: op.currentId.value ?? undefined }),
  })
  busy.value = false
  if (error) {
    // 42501: no longer allowed (the person left, or the caller is no longer an owner).
    if (error.code === '42501') {
      notify.error({ message: t('staffName.notAllowed') })
      open.value = false
      emit('refused')
      return
    }
    return notify.error(error)
  }
  notify.success(t('common.saved'))
  open.value = false
  emit('saved', data ?? null)
}
</script>

<template>
  <v-dialog v-model="open" max-width="440">
    <v-card :title="person?.isMe ? t('staffName.ownTitle') : t('staffName.title')">
      <v-form @submit.prevent="save">
        <v-card-text>
          <p class="text-body-2 mb-3">{{ person?.isMe ? t('staffName.ownText') : t('staffName.text') }}</p>
          <v-text-field
            v-model="name"
            :label="t('staffName.label')"
            :hint="t('staffName.hint')"
            persistent-hint
            :rules="rules"
            :counter="DISPLAY_NAME_MAX"
            :autocomplete="person?.isMe ? 'name' : 'off'"
            autofocus
            data-testid="staff-name-input"
          />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="open = false">{{ t('common.cancel') }}</v-btn>
          <v-btn type="submit" color="primary" variant="flat" :loading="busy" :disabled="!!problem" data-testid="save-staff-name">{{ t('common.save') }}</v-btn>
        </v-card-actions>
      </v-form>
    </v-card>
  </v-dialog>
</template>
