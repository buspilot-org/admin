// Tells the person when a newer Office build is deployed (office#80). Office
// tabs stay open for days, so they keep running an old build after a deploy.
//
// - Every buildCheckSeconds (and when the tab comes back into view) this
//   plugin reads builds/latest.json and compares its id with the running
//   build's. When they differ it calls app:manifest:update, and the bar
//   appears (components/NewVersionBar.vue). It never reloads by itself, so
//   nothing typed into a form is lost.
// - Nuxt has its own hourly check that calls the same hook, but it first
//   reads the running build's builds/meta/<id>.json. After a deploy that
//   file is gone, the single-page fallback answers with index.html, and the
//   error stops Nuxt's check for good. Comparing with the build id needs no
//   such file. Nuxt's check stays as a backup; when both fire, the hook runs
//   twice, which is harmless.
// - Nuxt's chunk-reload plugin also listens to app:manifest:update: the next
//   navigation (a menu link, a save that opens another page) loads the page
//   fresh instead of in the old build. Leaving a page drops its form anyway.
// - A script chunk that fails to load (app:chunkError) is another sign of a
//   deploy: it removed the old build's files. During a navigation Nuxt
//   reloads the target page itself. Outside one (a dialog's lazy part), this
//   plugin checks at once instead of waiting for the next check. A failure
//   while offline does not claim a new version.
import type { NuxtApp } from '#app'
import { latestBuildUrl, newerBuildId } from '~/utils/newVersion'

export default defineNuxtPlugin({
  name: 'buspilot:new-version',
  setup(nuxtApp) {
    // Like Nuxt's own check: not in the test app (tests call
    // watchForNewVersion with their own hooks and timers).
    if (import.meta.test) return
    watchForNewVersion(nuxtApp)
  },
})

export function watchForNewVersion(nuxtApp: NuxtApp) {
  const available = useNewVersion()
  const config = useRuntimeConfig()
  const app = config.app
  const intervalMs = Math.max(10, Number(config.public.buildCheckSeconds) || 600) * 1000

  let timer: ReturnType<typeof setInterval> | undefined
  function stop() {
    if (timer) clearInterval(timer)
    timer = undefined
    document.removeEventListener('visibilitychange', onVisible)
  }

  nuxtApp.hook('app:manifest:update', () => {
    available.value = true
    stop()
  })

  let checking = false
  let lastCheck = Date.now()
  async function checkNow() {
    if (available.value || checking) return
    checking = true
    lastCheck = Date.now()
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
      // Offline or not a Nuxt build: the next check tries again.
    }
    finally {
      checking = false
    }
  }

  // Back in view after a while (a laptop that slept, a tab in the
  // background, where timers run late): check now, at most once a minute.
  function onVisible() {
    if (document.visibilityState === 'visible' && Date.now() - lastCheck > 60_000) void checkNow()
  }

  nuxtApp.hook('app:chunkError', () => {
    void checkNow()
  })
  timer = setInterval(() => void checkNow(), intervalMs)
  document.addEventListener('visibilitychange', onVisible)
}
