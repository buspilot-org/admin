import { describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import SupportBanner from '~/components/SupportBanner.vue'

const OP = 'd0000000-0000-4000-8000-000000000001'
let grants: unknown[] = []
// A query builder that returns `grants` whatever the filters.
function builder() {
  const b: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'is', 'gt', 'order']) b[m] = () => b
  b.limit = () => Promise.resolve({ data: grants, error: null })
  return b
}
const from = vi.fn(() => builder())
mockNuxtImport('useSupabaseClient', () => () => ({ from }))

const operator = { id: OP, slug: 'demo', name: { ja: 'デモ' }, timezone: 'Asia/Tokyo', languages: ['ja'], branding: {}, default_visibility: 'invited_eta', updated_at: '2026-11-26T00:00:00+00:00' }
const future = new Date(Date.now() + 3 * 86_400_000).toISOString()

function signIn(role: 'owner' | 'editor', supportUntil?: string) {
  useState('support-grant').value = null
  useState('support-grant-for').value = null
  useState<string | null>('operator-current').value = OP
  useState('operator-memberships').value = [{ role, canBook: true, operator, supportUntil }]
}

describe('SupportBanner', () => {
  it('tells owners until when support can edit, with a link', async () => {
    grants = [{ id: 'g', granted_at: new Date().toISOString(), valid_until: future, ended_at: null }]
    signIn('owner')
    const w = await mountSuspended(SupportBanner)
    await flushPromises()
    const banner = w.find('[data-testid="support-banner"]')
    expect(banner.text()).toContain('The Buspilot team can edit your settings until')
    expect(banner.find('a').attributes('href')).toBe('/support')
  })

  it('tells editors too, without the link', async () => {
    grants = [{ id: 'g', granted_at: new Date().toISOString(), valid_until: future, ended_at: null }]
    signIn('editor')
    const w = await mountSuspended(SupportBanner)
    await flushPromises()
    expect(w.find('[data-testid="support-banner"]').exists()).toBe(true)
    expect(w.find('a').exists()).toBe(false)
  })

  it('shows nothing without an open grant', async () => {
    grants = []
    signIn('owner')
    const w = await mountSuspended(SupportBanner)
    await flushPromises()
    expect(w.find('[data-testid="support-banner"]').exists()).toBe(false)
  })

  it('tells a support account that it works as support and is recorded', async () => {
    grants = []
    signIn('editor', future)
    const w = await mountSuspended(SupportBanner)
    await flushPromises()
    expect(w.find('[data-testid="support-banner-self"]').text()).toContain('Every change is recorded')
    expect(w.find('[data-testid="support-banner"]').exists()).toBe(false)
  })
})
