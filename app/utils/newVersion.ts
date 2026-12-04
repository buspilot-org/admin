// A newer Office build is deployed (office#80). Nuxt compares the running
// build with builds/latest.json every few minutes and calls the
// app:manifest:update hook when they differ; plugins/new-version.client.ts
// then shows the bar (components/NewVersionBar.vue).

/** Minutes between Nuxt's checks for a newer build (experimental.checkOutdatedBuildInterval in nuxt.config.ts). */
export const BUILD_CHECK_MINUTES = 10

/** Where Nuxt publishes the id of the latest build, with a query that skips every cache. */
export function latestBuildUrl(baseURL: string, buildAssetsDir: string, now = Date.now()): string {
  const base = baseURL.replace(/\/+$/, '')
  const dir = buildAssetsDir.replace(/^\/+|\/+$/g, '')
  return `${base}/${dir}/builds/latest.json?${now}`
}

/** The latest build's id from builds/latest.json when it is not the running build, otherwise null. */
export function newerBuildId(latest: unknown, currentId: string): string | null {
  const id = latest && typeof latest === 'object' && 'id' in latest ? (latest as { id: unknown }).id : null
  return typeof id === 'string' && id !== '' && id !== currentId ? id : null
}
