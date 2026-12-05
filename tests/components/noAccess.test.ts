// The no-access page: its own text for a Buspilot support account (office#98).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import NoAccess from '~/pages/no-access.vue'

const rpc = vi.fn()
mockNuxtImport('useSupabaseClient', () => () => ({ rpc: (...a: unknown[]) => rpc(...a), auth: { signOut: vi.fn() } }))

async function text() {
  const wrapper = await mountSuspended(NoAccess)
  await flushPromises()
  return wrapper.text()
}

beforeEach(async () => {
  await useNuxtApp().$i18n.setLocale('ja')
  rpc.mockReset()
})

describe('no-access page', () => {
  it('support account: says no operator has asked for support', async () => {
    rpc.mockResolvedValue({ data: true, error: null })
    const shown = await text()
    expect(rpc).toHaveBeenCalledWith('is_support_account')
    expect(shown).toContain('サポートを任されている事業者はありません')
    expect(shown).not.toContain('オーナーに追加を依頼')
  })

  it('anyone else: asks them to be added', async () => {
    rpc.mockResolvedValue({ data: false, error: null })
    const shown = await text()
    expect(shown).toContain('オーナーに追加を依頼')
  })

  it('check fails: the usual text', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'not found' } })
    expect(await text()).toContain('オーナーに追加を依頼')
  })
})
