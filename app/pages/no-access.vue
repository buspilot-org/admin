<script setup lang="ts">
const { t } = useI18n()
const supabase = useSupabaseClient()
const op = useOperator()

// A Buspilot support account is staff nowhere: it sees operators only while
// one has given support access (office#98, server#189). If the check fails,
// the usual text is shown.
const isSupport = ref(false)
onMounted(async () => {
  const { data, error } = await supabase.rpc('is_support_account')
  isSupport.value = !error && data === true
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
    :title="isSupport ? t('noAccess.supportTitle') : t('noAccess.title')"
    :text="isSupport ? t('noAccess.supportText') : t('noAccess.text')"
  >
    <v-btn variant="tonal" @click="signOut">{{ t('auth.signOut') }}</v-btn>
  </EmptyState>
</template>
