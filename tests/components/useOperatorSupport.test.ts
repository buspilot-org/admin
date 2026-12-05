import { describe, expect, it, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

const A = 'd0000000-0000-4000-8000-00000000000a'
const B = 'd0000000-0000-4000-8000-00000000000b'
const op = (id: string, slug: string) => ({ id, slug, name: { ja: slug }, timezone: 'Asia/Tokyo', languages: ['ja'], branding: {}, default_visibility: 'invited_eta', updated_at: '2026-11-26T00:00:00+00:00' })

let staffRows: unknown[] = []
let grants: { data: unknown, error: unknown } = { data: [], error: null }
const operatorRows = [op(A, 'alpha'), op(B, 'beta')]
mockNuxtImport('useSupabaseClient', () => () => ({
  from: (table: string) => ({
    select: () => ({
      eq: () => Promise.resolve({ data: table === 'staff_role' ? staffRows : [], error: null }),
      in: (_c: string, ids: string[]) => Promise.resolve({ data: operatorRows.filter(o => ids.includes(o.id)), error: null }),
    }),
  }),
  rpc: vi.fn(() => Promise.resolve(grants)),
}))

function fresh() {
  useState('operator-memberships').value = null
  useState('operator-current').value = null
  useState('operator-loaded-for').value = null
  return useOperator()
}

describe('useOperator with Buspilot support (office#96)', () => {
  it('adds granted operators as editor with the end of the grant', async () => {
    staffRows = []
    grants = { data: [{ operator_id: B, valid_until: '2026-12-12T09:00:00Z' }], error: null }
    const o = fresh()
    await o.load('support-user')
    expect(o.memberships.value?.map(m => [m.operator.slug, m.role, m.supportUntil])).toEqual([['beta', 'editor', '2026-12-12T09:00:00Z']])
    expect(o.supportUntil.value).toBe('2026-12-12T09:00:00Z')
    expect(o.isOwner.value).toBe(false)
  })

  it('keeps a real staff role over a grant, and ignores an older server', async () => {
    staffRows = [{ role: 'owner', can_book: false, operator: op(A, 'alpha') }]
    grants = { data: [{ operator_id: A, valid_until: '2026-12-12T09:00:00Z' }], error: null }
    let o = fresh()
    await o.load('u')
    expect(o.memberships.value?.map(m => [m.role, m.supportUntil])).toEqual([['owner', undefined]])
    grants = { data: null, error: { code: 'PGRST202', message: 'function not found' } }
    o = fresh()
    await o.load('u')
    expect(o.memberships.value).toHaveLength(1)
  })

  it('drops an ended grant on refresh and moves the selection', async () => {
    staffRows = [{ role: 'editor', can_book: false, operator: op(A, 'alpha') }]
    grants = { data: [{ operator_id: B, valid_until: '2026-12-12T09:00:00Z' }], error: null }
    const o = fresh()
    await o.load('u')
    o.select(B)
    expect(o.currentId.value).toBe(B)
    grants = { data: [], error: null }
    await o.refreshSupport()
    expect(o.memberships.value?.map(m => m.operator.id)).toEqual([A])
    expect(o.currentId.value).toBe(A)
  })
})
