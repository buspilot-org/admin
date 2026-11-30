// Starts Vuetify with the screen colours chosen in this browser, so a
// chosen theme does not flash the system's one first. Runs before the
// Vuetify plugin creates its instance.
export default defineNuxtPlugin({
  name: 'buspilot:theme',
  enforce: 'pre',
  setup(nuxtApp) {
    nuxtApp.hook('vuetify:before-create', ({ vuetifyOptions }) => {
      vuetifyOptions.theme = { ...(vuetifyOptions.theme as object), defaultTheme: storedThemeMode() }
    })
  },
})
