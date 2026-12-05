<script setup lang="ts">
const { t } = useI18n()
const supabase = useSupabaseClient()
const op = useOperator()

// A Buspilot support account is staff nowhere: it sees operators only while
// one has given support access (office#98, server#189). The text waits for
// the check, so support never reads "ask an owner to add you" first; if the
// check fails, the usual text is shown.
const kind = ref<'unknown' | 'support' | 'other'>('unknown')
onMounted(async () => {
  const { data, error } = await supabase.rpc('is_support_account')
  kind.value = !error && data === true ? 'support' : 'other'
})

async function signOut() {
  await supabase.auth.signOut()
  op.reset()
  await navigateTo('/login')
}
</script>

<template>
  <EmptyState
    icon="mdi-account-lock"
    :title="kind === 'support' ? t('noAccess.supportTitle') : t('noAccess.title')"
    :text="kind === 'unknown' ? undefined : kind === 'support' ? t('noAccess.supportText') : t('noAccess.text')"
  >
    <v-btn variant="tonal" @click="signOut">{{ t('auth.signOut') }}</v-btn>
  </EmptyState>
</template>
