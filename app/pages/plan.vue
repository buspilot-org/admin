<script setup lang="ts">
// The operator's plan (office#90): what it includes and what is used. Owners
// and editors, so whoever adds vehicles or timetables sees the limits.
import type { Database } from '~/types/database.types'
import type { PlanUsage } from '~/utils/plan'

definePageMeta({ roles: ['owner', 'editor'] })

const { t } = useI18n()
const supabase = useSupabaseClient<Database>()
const text = useText()

const op = useOperator()
const usage = shallowRef<PlanUsage | null>(null)
const planName = ref('')
// The operator the plan was loaded for: never show another operator's plan.
const loadedFor = ref<string | null>(null)
const current = computed(() => (loadedFor.value === op.currentId.value ? usage.value : null))

const { loading, error } = useOperatorLoader(async (operatorId, isStale) => {
  loadedFor.value = null
  const { data, error: err } = await supabase.rpc('operator_plan_usage', { p_operator_id: operatorId })
  if (isStale()) return
  if (err) throw err
  const u = parsePlanUsage(data)
  if (!u) throw new Error(t('plan.notLoaded'))
  const { data: p } = await supabase.from('plan').select('name').eq('key', u.plan).maybeSingle()
  if (isStale()) return
  usage.value = u
  // Without a name (lookup failed), a plain word instead of the plan key.
  planName.value = (p ? text(p.name) : '') || t('plan.unnamed')
  loadedFor.value = operatorId
})
</script>

<template>
  <div>
    <PageHeader :title="t('plan.title')" />
    <v-alert v-if="error" type="error" variant="tonal" class="mb-4">{{ t('common.loadFailed', { message: error }) }}</v-alert>
    <PlanCard v-if="current" :usage="current" :plan-name="planName" />
    <v-progress-linear v-else-if="loading" indeterminate />
  </div>
</template>
