<script setup lang="ts">
// Screen colours in the user menu: Auto / Light / Dark (自動 / ライト /
// ダーク), the same three choices as the apps and the website. Remembered
// in this browser only.
const { t } = useI18n()
const { mode, apply } = useThemeMode()
const choices = THEME_MODES
const icons = { system: 'mdi-theme-light-dark', light: 'mdi-white-balance-sunny', dark: 'mdi-weather-night' } as const
const headingId = useId()
</script>

<template>
  <!-- Inside the menu's v-list (role="list"): a list item holding the group. -->
  <div class="theme-choice" role="listitem">
    <v-list-subheader :id="headingId">{{ t('theme.title') }}</v-list-subheader>
    <div role="radiogroup" :aria-labelledby="headingId">
      <v-list-item
        v-for="m in choices"
        :key="m"
        role="radio"
        :aria-checked="mode === m ? 'true' : 'false'"
        :active="mode === m"
        :prepend-icon="icons[m]"
        :title="t(`theme.${m}`)"
        :subtitle="m === 'system' ? t('theme.systemHint') : undefined"
        :data-testid="`theme-${m}`"
        @click="apply(m)"
      >
        <template v-if="mode === m" #append>
          <v-icon icon="mdi-check" size="small" />
        </template>
      </v-list-item>
    </div>
  </div>
</template>
