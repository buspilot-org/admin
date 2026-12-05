<script setup lang="ts">
// While Buspilot support may edit (office#96, server#189): owners and editors
// see until when; owners get a link to the support page. A support account
// sees that it works as support and that its changes are recorded.
const { t, locale } = useI18n()
const route = useRoute()
const op = useOperator()
const { grant, reload } = useSupportAccess()

watch(() => [op.currentId.value, op.canEdit.value] as const, ([id, canEdit]) => {
  if (id && canEdit && !op.supportUntil.value) void reload()
}, { immediate: true })

const until = computed(() => op.supportUntil.value ?? grant.value?.valid_until ?? null)
const when = computed(() => (until.value ? formatSupportTime(until.value, locale.value, op.timezone.value) : ''))
// Hide once the time is up (the page may stay open).
const now = ref(new Date())
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => { timer = setInterval(() => { now.value = new Date() }, 60_000) })
onBeforeUnmount(() => clearInterval(timer))
const open = computed(() => !!until.value && new Date(until.value).getTime() > now.value.getTime())
</script>

<template>
  <v-alert
    v-if="open && op.supportUntil.value"
    type="info"
    variant="tonal"
    density="compact"
    class="mb-4"
    data-testid="support-banner-self"
  >
    {{ t('support.bannerSelf', { when }) }}
  </v-alert>
  <v-alert
    v-else-if="open && op.canEdit.value && route.path !== '/support'"
    type="info"
    variant="tonal"
    density="compact"
    class="mb-4"
    data-testid="support-banner"
  >
    {{ t('support.banner', { when }) }}
    <NuxtLink v-if="op.isOwner.value" to="/support" class="ms-1">{{ t('support.bannerLink') }}</NuxtLink>
  </v-alert>
</template>
