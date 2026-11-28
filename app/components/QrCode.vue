<script setup lang="ts">
// QR code as inline SVG in the brand style (utils/brandQr.ts). Generated
// locally; the content never leaves the browser.
const props = withDefaults(defineProps<{ value: string, size?: number, label: string }>(), { size: 200 })
const svg = computed(() => brandQr(props.value).svg)
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -- SVG generated locally from our own string -->
  <div class="qr" role="img" :aria-label="label" :style="{ width: `${size}px`, height: `${size}px` }" v-html="svg" />
</template>

<style scoped>
.qr :deep(svg) {
  display: block;
  width: 100%;
  height: 100%;
}
</style>
