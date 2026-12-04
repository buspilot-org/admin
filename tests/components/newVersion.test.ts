// office#80: the bar that offers a reload once a newer build is deployed.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { VLayout } from 'vuetify/components'
import NewVersionBar from '~/components/NewVersionBar.vue'
import newVersionPlugin from '~/plugins/new-version.client'

const { reload } = vi.hoisted(() => ({ reload: vi.fn() }))
mockNuxtImport('reloadNuxtApp', () => reload)

afterEach(() => {
  useNewVersion().value = false
  reload.mockReset()
  vi.unstubAllGlobals()
})

// The plugin with its own hook registry, so the test app's Nuxt hooks (and
// Nuxt's reload-on-navigation) are untouched.
async function startPlugin() {
  const nuxtApp = useNuxtApp()
  const hooks: Record<string, (arg?: unknown) => unknown> = {}
  const called: unknown[] = []
  const fake = {
    ...nuxtApp,
    hook: (name: string, fn: (arg?: unknown) => unknown) => (hooks[name] = fn),
    callHook: async (name: string, arg: unknown) => {
      called.push(arg)
      await hooks[name]?.(arg)
    },
  }
  await newVersionPlugin(fake as never)
  return { hooks, called }
}

function latestJson(body: unknown, ok = true) {
  const fetch = vi.fn(async () => ({ ok, json: async () => body }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

describe('new-version plugin', () => {
  it('marks a new version when Nuxt finds a newer build', async () => {
    const { hooks } = await startPlugin()
    expect(useNewVersion().value).toBe(false)
    await hooks['app:manifest:update']?.({ id: 'next', timestamp: 1 })
    expect(useNewVersion().value).toBe(true)
  })

  it('checks latest.json at once after a chunk fails to load', async () => {
    const fetch = latestJson({ id: 'next-build', timestamp: 5 })
    const { hooks, called } = await startPlugin()
    hooks['app:chunkError']?.({ error: new TypeError('Failed to fetch dynamically imported module') })
    await flush()
    expect(fetch).toHaveBeenCalledOnce()
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toMatch(/\/_nuxt\/builds\/latest\.json\?\d+$/)
    expect(called).toEqual([{ id: 'next-build', timestamp: 5 }])
    expect(useNewVersion().value).toBe(true)
  })

  it('does not claim a new version when the chunk failed for another reason', async () => {
    // Same build still deployed (a network hiccup).
    latestJson({ id: useRuntimeConfig().app.buildId, timestamp: 5 })
    let { hooks } = await startPlugin()
    hooks['app:chunkError']?.({ error: new Error('x') })
    await flush()
    expect(useNewVersion().value).toBe(false)

    // Offline.
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    }))
    ;({ hooks } = await startPlugin())
    hooks['app:chunkError']?.({ error: new Error('x') })
    await flush()
    expect(useNewVersion().value).toBe(false)

    // The single-page fallback's index.html instead of JSON.
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => {
      throw new SyntaxError('Unexpected token <')
    } })))
    ;({ hooks } = await startPlugin())
    hooks['app:chunkError']?.({ error: new Error('x') })
    await flush()
    expect(useNewVersion().value).toBe(false)
  })
})

// A system bar needs a Vuetify layout around it, as in the app's layouts.
const InLayout = defineComponent({ render: () => h(VLayout, () => h(NewVersionBar)) })

describe('NewVersionBar', () => {
  it('is hidden while the running build is the latest', async () => {
    const wrapper = await mountSuspended(InLayout)
    expect(wrapper.find('[data-testid="new-version-bar"]').exists()).toBe(false)
  })

  it('offers a reload and reloads only when asked', async () => {
    const wrapper = await mountSuspended(InLayout)
    useNewVersion().value = true
    await nextTick()
    const bar = wrapper.find('[data-testid="new-version-bar"]')
    expect(bar.exists()).toBe(true)
    expect(bar.attributes('role')).toBe('status')
    expect(bar.text()).toContain('A new version of Office is available.')
    expect(reload).not.toHaveBeenCalled()
    await wrapper.find('[data-testid="new-version-reload"]').trigger('click')
    expect(reload).toHaveBeenCalledWith({ force: true })
  })
})
