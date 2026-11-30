import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import PublicQrCard from '~/components/PublicQrCard.vue'
import { fakeSupabase } from './fakeSupabase'

const ROUTE = 'r1'
const stops = [{ id: 's1', name: { ja: '三宮', en: 'Sannomiya' } }, { id: 's2', name: { ja: '北野坂' } }]
const today = new Date().toISOString().slice(0, 10)

const tables: Record<string, unknown> = {
  public_code: [
    { code: 'r5hn21b', kind: 'route', route_id: ROUTE, stop_id: null, operator_id: 'op1', created_at: '2026-11-30T00:00:00Z', revoked_at: null },
    { code: '5f11dww', kind: 'stop', route_id: null, stop_id: 's1', operator_id: 'op1', created_at: '2026-11-30T00:00:00Z', revoked_at: null },
  ],
  print_sheet: [
    { id: 'sheet1', code: '5f11dww', label: 'Lobby, 1F', route_id: null, stop_id: 's1', operator_id: 'op1', created_by: null, created_at: '2026-11-30T01:00:00Z' },
    { id: 'sheet2', code: 'old0000', label: null, route_id: ROUTE, stop_id: null, operator_id: 'op1', created_by: null, created_at: '2026-11-20T01:00:00Z' },
  ],
  print_sheet_scan: [
    { sheet_id: 'sheet1', day: today, scans: 4 },
    { sheet_id: 'sheet1', day: '2026-01-01', scans: 6 },
  ],
}
let fake = fakeSupabase(t => tables[t] ?? [])
mockNuxtImport('useSupabaseClient', () => () => fake.client)

if (!('visualViewport' in globalThis)) {
  Object.defineProperty(globalThis, 'visualViewport', {
    value: { width: 1024, height: 768, offsetLeft: 0, offsetTop: 0, scale: 1, addEventListener() {}, removeEventListener() {} },
    configurable: true,
  })
}

function operatorState() {
  useState<string | null>('operator-current').value = 'op1'
  useState('operator-memberships').value = [{ role: 'editor', operator: { id: 'op1', slug: 'demo', name: { ja: 'デモ' }, timezone: 'UTC', languages: ['ja', 'en'], branding: {}, default_visibility: 'invited_eta', updated_at: '2026-11-26T00:00:00+00:00' } }]
}

afterEach(() => {
  document.body.innerHTML = ''
  fake = fakeSupabase(t => tables[t] ?? [])
})

describe('PublicQrCard (office#40)', () => {
  it('offers no printing on a private route and says why in one sentence', async () => {
    operatorState()
    const w = await mountSuspended(PublicQrCard, { props: { routeId: ROUTE, routeName: { ja: '朝便A' }, stops, visibility: 'invited_eta', active: true } })
    await flushPromises()
    expect(w.find('[data-testid="print-route"]').exists()).toBe(false)
    expect(w.find('[data-testid="print-stop"]').exists()).toBe(false)
    expect(w.find('[data-testid="public-qr-private"]').text()).toBe('This route is only for invited riders, so it has no QR code for public places. Give riders an invite code instead.')
    expect(w.find('[data-testid="public-codes"]').exists()).toBe(false)
  })

  it('lists printed sheets with scan totals and which still work, and the current codes', async () => {
    operatorState()
    const w = await mountSuspended(PublicQrCard, { props: { routeId: ROUTE, routeName: { ja: '朝便A' }, stops, visibility: 'public', active: true } })
    await flushPromises()
    expect(w.find('[data-testid="print-route"]').exists()).toBe(true)
    // Sheets and codes of the route and its stops.
    const or = fake.calls.filter(c => c.op === 'or').map(c => c.args[0])
    expect(or).toContain(`route_id.eq.${ROUTE},stop_id.in.(s1,s2)`)

    const s1 = w.find('[data-testid="sheet-sheet1"]')
    expect(s1.text()).toContain('Lobby, 1F')
    expect(s1.text()).toContain('Stop: Sannomiya')
    expect(s1.find('[data-testid="sheet-total"]').text()).toBe('10')
    expect(s1.find('[data-testid="sheet-state"]').text()).toBe('Works')
    // Printed with a code that was changed since.
    const s2 = w.find('[data-testid="sheet-sheet2"]')
    expect(s2.text()).toContain('(no place given)')
    expect(s2.find('[data-testid="sheet-state"]').text()).toBe('No longer works (code changed)')

    const codes = w.find('[data-testid="public-codes"]').text()
    expect(codes).toContain('buspilot.org/r/r5hn21b')
    expect(codes).toContain('buspilot.org/s/5f11dww · 1 sheets')
  })

  it('says a turned-off route cannot have codes', async () => {
    operatorState()
    const w = await mountSuspended(PublicQrCard, { props: { routeId: ROUTE, routeName: { ja: '朝便A' }, stops, visibility: 'public', active: false } })
    await flushPromises()
    expect(w.find('[data-testid="print-route"]').exists()).toBe(false)
    expect(w.find('[data-testid="public-qr-private"]').text()).toContain('turned off')
    // Sheets printed while it was public stay listed, as not shown.
    expect(w.find('[data-testid="sheet-sheet1"] [data-testid="sheet-state"]').text()).toBe('Not shown (route not public)')
  })
})
