<script setup lang="ts">
// Status chip in the brand status colours (brand Colour and Web boards):
// tint background with the status text colour, never the solid colour as
// text. Colours come from the brand tokens (assets/brand/tokens.css), which
// follow light and dark mode.
import type { ChipStatus } from '~/utils/today'

export type ChipTone = 'on-time' | 'delayed' | 'arriving' | 'unknown' | 'primary' | 'error'

// Either a status (mapped to its colours) or a tone directly.
const props = defineProps<{ status?: ChipStatus, tone?: ChipTone }>()
const tone = computed<ChipTone>(() => props.tone ?? ({
  onTime: 'on-time',
  delayed: 'delayed',
  arriving: 'arriving',
  unknown: 'unknown',
  active: 'primary',
  planned: 'primary',
  completed: 'unknown',
  // Not a brand colour yet (brand#4, decision D1): Vuetify's error tint.
  cancelled: 'error',
} as const)[props.status ?? 'unknown'])
</script>

<template>
  <span class="status-chip" :class="`status-chip--${tone}`" data-testid="status-chip"><slot /></span>
</template>

<style scoped>
.status-chip {
  display: inline-block;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.5;
  white-space: nowrap;
}
.status-chip--on-time {
  background: var(--bp-on-time-tint);
  color: var(--bp-on-time-text);
}
.status-chip--delayed {
  background: var(--bp-delayed-tint);
  color: var(--bp-delayed-text);
}
/* Yamabuki only as a fill: the text uses arrivingText. */
.status-chip--arriving {
  background: var(--bp-arriving-tint);
  color: var(--bp-arriving-text);
}
.status-chip--unknown {
  background: var(--bp-unknown-tint);
  color: var(--bp-unknown-text);
}
.status-chip--primary {
  background: var(--bp-primary-tint);
  color: var(--bp-on-primary-tint);
}
.status-chip--error {
  /* Vuetify's theme variables are "r,g,b" lists. */
  background: rgba(var(--v-theme-error), 0.12);
  color: rgb(var(--v-theme-error));
}
</style>
