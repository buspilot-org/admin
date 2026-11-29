<script setup lang="ts">
// Under a staff member's name: their email (owners only; list_staff sends it
// to nobody else) and, for owners, whether they have signed in since being
// added (for example after an invitation).
import type { StaffMember } from '~/utils/drivers'

defineProps<{ member: Pick<StaffMember, 'email' | 'signed_in' | 'is_me'> }>()
const { t } = useI18n()
</script>

<template>
  <div v-if="(member.email && !member.is_me) || member.signed_in === false" class="d-flex flex-wrap align-center ga-2 mt-1 text-body-2 text-medium-emphasis" data-testid="staff-contact">
    <span v-if="member.email && !member.is_me" class="text-break" data-testid="staff-email">{{ member.email }}</span>
    <StatusChip v-if="member.signed_in === false" tone="delayed" data-testid="staff-not-signed-in">{{ t('staff.notSignedIn') }}</StatusChip>
  </div>
</template>
