<script setup lang="ts">
// Managed mode (office#96, server#189, internal#66): owners let Buspilot
// support edit for 7 or 30 days, end it at any time, and see what support
// changed. Support gets editor rights only: no staff, plan, pauses or
// deleting the operator (checked by the server).
import type { Database } from '~/types/database.types'
import type { SupportGrant } from '~/utils/support'

definePageMeta({ roles: ['owner'] })

type Change = Pick<Database['public']['Tables']['support_change']['Row'], 'id' | 'changed_at' | 'table_name' | 'action'>

const { t, locale } = useI18n()
const supabase = useSupabaseClient<Database>()
const op = useOperator()
const notify = useNotify()
const access = useSupportAccess()

const grants = shallowRef<SupportGrant[]>([])
const changes = shallowRef<Change[]>([])
const busy = ref(false)
const now = ref(new Date())
const open = computed(() => openGrant(grants.value, now.value))
const when = (iso: string) => formatSupportTime(iso, locale.value, op.timezone.value)
// The history spans years: with the year there.
const whenLong = (iso: string) => formatSupportTime(iso, locale.value, op.timezone.value, true)
// Changes shown, newest first.
const CHANGE_LIMIT = 200

const { loading, error, reload } = useOperatorLoader(async (operatorId, isStale) => {
  now.value = new Date()
  const [g, c] = await Promise.all([
    supabase.from('support_access').select('id, granted_at, valid_until, ended_at')
      .eq('operator_id', operatorId).order('granted_at', { ascending: false }).limit(50),
    supabase.from('support_change').select('id, changed_at, table_name, action')
      .eq('operator_id', operatorId).order('changed_at', { ascending: false }).limit(CHANGE_LIMIT),
  ])
  if (isStale()) return
  if (g.error) throw g.error
  if (c.error) throw c.error
  grants.value = g.data ?? []
  changes.value = c.data ?? []
})

async function grant(days: number) {
  const operatorId = op.currentId.value
  if (!operatorId || busy.value) return
  busy.value = true
  const { error: err } = await supabase.rpc('grant_support_access', { p_operator_id: operatorId, p_days: days })
  busy.value = false
  if (err) return notify.error(err)
  notify.success(t('support.granted', { n: days }))
  await Promise.all([reload(), access.reload()])
}

async function end() {
  const operatorId = op.currentId.value
  if (!operatorId || busy.value) return
  busy.value = true
  const { error: err } = await supabase.rpc('end_support_access', { p_operator_id: operatorId })
  busy.value = false
  if (err) return notify.error(err)
  notify.success(t('support.endedNow'))
  await Promise.all([reload(), access.reload()])
}
</script>

<template>
  <div>
    <PageHeader :title="t('support.title')" />
    <v-alert v-if="error" type="error" variant="tonal" class="mb-4">{{ t('common.loadFailed', { message: error }) }}</v-alert>

    <v-card border flat class="mb-4" data-testid="support-card">
      <v-card-text>
        <p class="mb-2">{{ t('support.explain') }}</p>
        <p class="text-body-2 text-medium-emphasis mb-2">{{ t('support.notAllowed') }}</p>
        <p class="text-body-2 text-medium-emphasis mb-4">{{ t('support.afterEnd') }}</p>
        <v-alert v-if="open" type="info" variant="tonal" density="compact" class="mb-4" data-testid="support-open">
          {{ t('support.openUntil', { when: when(open.valid_until) }) }}
        </v-alert>
        <p v-else class="mb-4" data-testid="support-closed">{{ t('support.closed') }}</p>
        <div class="d-flex flex-wrap ga-2">
          <v-btn
            v-for="d in SUPPORT_DAYS"
            :key="d"
            :color="open ? undefined : 'primary'"
            :variant="open ? 'tonal' : 'flat'"
            :loading="busy"
            :disabled="loading || !!error"
            :data-testid="`support-grant-${d}`"
            @click="grant(d)"
          >
            {{ open ? t('support.grantAgain', { n: d }) : t('support.grant', { n: d }) }}
          </v-btn>
          <v-btn v-if="open" variant="tonal" color="error" :loading="busy" data-testid="support-end" @click="end">
            {{ t('support.end') }}
          </v-btn>
        </div>
      </v-card-text>
    </v-card>

    <v-card border flat class="mb-4" data-testid="support-changes">
      <v-card-title>{{ t('support.changesTitle') }}</v-card-title>
      <v-card-text>
        <p v-if="changes.length === 0" class="text-medium-emphasis" data-testid="support-no-changes">{{ t('support.noChanges') }}</p>
        <v-table v-else density="compact">
          <thead>
            <tr>
              <th>{{ t('support.when') }}</th>
              <th>{{ t('support.what') }}</th>
              <th>{{ t('support.how') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in changes" :key="c.id" data-testid="support-change">
              <td class="tabular">{{ whenLong(c.changed_at) }}</td>
              <td>{{ t(`support.tables.${supportTableKey(c.table_name)}`) }}</td>
              <td>{{ t(`support.actions.${c.action}`) }}</td>
            </tr>
          </tbody>
        </v-table>
        <p v-if="changes.length >= CHANGE_LIMIT" class="text-caption text-medium-emphasis mt-2">{{ t('support.latestOnly', { n: CHANGE_LIMIT }) }}</p>
      </v-card-text>
    </v-card>

    <v-card v-if="grants.length > 0" border flat data-testid="support-history">
      <v-card-title>{{ t('support.historyTitle') }}</v-card-title>
      <v-card-text>
        <v-table density="compact">
          <thead>
            <tr>
              <th>{{ t('support.from') }}</th>
              <th>{{ t('support.until') }}</th>
              <th>{{ t('support.state') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="g in grants" :key="g.id">
              <td class="tabular">{{ whenLong(g.granted_at) }}</td>
              <td class="tabular">{{ whenLong(g.valid_until) }}</td>
              <td>
                {{ grantState(g, now) === 'ended' ? t('support.states.ended', { when: whenLong(g.ended_at!) }) : t(`support.states.${grantState(g, now)}`) }}
              </td>
            </tr>
          </tbody>
        </v-table>
      </v-card-text>
    </v-card>
    <v-progress-linear v-if="loading" indeterminate />
  </div>
</template>
