// Tells the person when a newer Office build is deployed (office#80). Office
// tabs stay open for days, so they keep running an old build after a deploy.
//
// - Nuxt checks builds/latest.json every BUILD_CHECK_MINUTES and calls
//   app:manifest:update when it names another build. This plugin then shows
//   the bar (components/NewVersionBar.vue). It never reloads by itself, so
//   nothing typed into a form is lost.
// - Nuxt's own chunk-reload plugin also listens to app:manifest:update: the
//   next navigation (a menu link, a save that opens another page) loads the
//   page fresh instead of in the old build. Leaving a page drops its form
//   anyway, so that loses nothing more.
// - A script chunk that fails to load (app:chunkError) is the other sign of
//   a deploy: the new deploy removed the old build's files. During a
//   navigation Nuxt reloads the target page itself. Outside one (a dialog's
//   lazy part), this plugin checks latest.json at once, so the bar does not
//   wait for the next scheduled check, and a failure while offline does not
//   claim a new version.
import { latestBuildUrl, newerBuildId } from '~/utils/newVersion'

export default defineNuxtPlugin({
  name: 'buspilot:new-version',
  setup(nuxtApp) {
    const available = useNewVersion()
    const app = useRuntimeConfig().app

    nuxtApp.hook('app:manifest:update', () => {
      available.value = true
    })

    let checking = false
    async function checkNow() {
      if (available.value || checking) return
      checking = true
      try {
        const res = await fetch(latestBuildUrl(app.baseURL, app.buildAssetsDir), { cache: 'no-store' })
        if (!res.ok) return
        const meta: unknown = await res.json()
        const id = newerBuildId(meta, app.buildId)
        if (id && !available.value) {
          const timestamp = (meta as { timestamp?: unknown }).timestamp
          await nuxtApp.callHook('app:manifest:update', { id, timestamp: typeof timestamp === 'number' ? timestamp : Date.now() })
        }
      }
      catch {
        // Offline or not a Nuxt build: Nuxt's scheduled check tries again.
      }
      finally {
        checking = false
      }
    }
    nuxtApp.hook('app:chunkError', () => {
      void checkNow()
    })

    // Nuxt's check first reads this build's own manifest
    // (builds/meta/<id>.json). After a deploy that file is gone, and the
    // single-page fallback answers with index.html, which stops the check for
    // good. Reading it now, while it still exists, keeps it in memory.
    if (!import.meta.test) {
      onNuxtReady(() => {
        getAppManifest().catch(() => {})
      })
    }
  },
})
