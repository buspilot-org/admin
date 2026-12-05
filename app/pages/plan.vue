<script setup lang="ts">
// The operator's plan (office#90): what it includes and what is used. Owners
// and editors, so whoever adds vehicles or timetables sees the limits.
import type { Database } from '~/types/database.types'
import type { PlanUsage } from '~/utils/plan'

definePageMeta({ roles: ['owner', 'editor'] })

const { t } = useI18n()
const supabase = useSupabaseClient<Database>()
const text = useText()

const usage = shallowRef<PlanUsage | null>(null)
const planName = ref('')

const { loading, error } = useOperatorLoader(async (operatorId, isStale) => {
  const { data, error: err } = await supabase.rpc('operator_plan_usage', { p_operator_id: operatorId })
  if (isStale()) return
  if (err) throw err
  const u = parsePlanUsage(data)
  let name = ''
  if (u) {
    const { data: p } = await supabase.from('plan').select('name').eq('key', u.plan).maybeSingle()
    if (isStale()) return
    name = p ? text(p.name) : ''
  }
  usage.value = u
  planName.value = name || u?.plan || ''
})
</script>

<template>
  <div>
    <PageHeader :title="t('plan.title')" />
    <v-alert v-if="error" type="error" variant="tonal" class="mb-4">{{ t('common.loadFailed', { message: error }) }}</v-alert>
    <PlanCard v-if="usage" :usage="usage" :plan-name="planName" />
    <v-progress-linear v-else-if="loading" indeterminate />
  </div>
</template>
