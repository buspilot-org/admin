import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import StopDialog from '~/components/StopDialog.vue'
import PatternStopsDialog from '~/components/PatternStopsDialog.vue'
import PatternDelete from '~/components/PatternDelete.vue'
import type { StopItem } from '~/utils/stopList'
import { fakeSupabase } from './fakeSupabase'

// office#50: a stop placed next to an existing one names it; saving a
// pattern keeps the rows that stay (renumbered, not deleted and re-added).

let fake = fakeSupabase()
mockNuxtImport('useSupabaseClient', () => () => fake.client)
mockNuxtImport('useSupabaseUser', () => () => ref({ sub: 'me' }))

if (!('visualViewport' in globalThis)) {
  Object.defineProperty(globalThis, 'visualViewport', {
    value: { width: 1024, height: 768, offsetLeft: 0, offsetTop: 0, scale: 1, addEventListener() {}, removeEventListener() {} },
    configurable: true,
  })
}

function operatorState() {
  useState<string | null>('operator-current').value = 'op1'
  useState('operator-memberships').value = [{ role: 'owner', operator: { id: 'op1', slug: 'demo', name: { ja: 'デモ' }, timezone: 'Asia/Tokyo', languages: ['ja', 'en'], branding: {}, default_visibility: 'invited_eta', updated_at: '2026-11-26T00:00:00+00:00' } }]
}

const body = () => document.body
const byTestId = (id: string) => [...body().querySelectorAll(`[data-testid="${id}"]`)]
// MapLibre needs WebGL; the map is not what these tests check.
const global = { stubs: { StopMap: true } }

afterEach(() => {
  document.body.innerHTML = ''
  fake = fakeSupabase()
})

const school: StopItem = { id: 's1', name: { ja: '学校', en: 'School' }, notes: null, gtfs_id: null, coordinates: [135.188, 34.702], routes: [] }
const gate: StopItem = { id: 's2', name: { ja: '校門' }, notes: null, gtfs_id: null, coordinates: [135.1882, 34.7021], routes: [{ id: 'r1', name: { ja: '朝便A' }, short_name: 'A', color: null, text_color: null, visibility: null, active: true }] }
const far: StopItem = { id: 's3', name: { ja: '元町' }, notes: null, gtfs_id: null, coordinates: [135.1866, 34.6897], routes: [] }

describe('StopDialog', () => {
  it('names an existing stop close by and offers it in the route editor', async () => {
    operatorState()
    const wrapper = await mountSuspended(StopDialog, {
      props: { 'modelValue': true, 'stop': gate, 'stops': [school, gate, far], 'offerExisting': true },
      global,
    })
    await flushPromises()
    const warning = byTestId('nearby-warning')[0]!
    expect(warning.textContent).toContain('School')
    expect(warning.textContent).toContain('20 m')
    expect(warning.textContent).not.toContain('元町')
    // Editing a stop that routes use says the change applies to them.
    expect(body().textContent).toContain('Changes apply to every route that stops here: 朝便A')
    const use = [...warning.querySelectorAll('button')].find(b => b.textContent?.includes('Use this stop'))!
    use.click()
    await flushPromises()
    expect(wrapper.emitted('use')).toEqual([['s1']])
  })

  it('saves the name, the note and the position (longitude first)', async () => {
    operatorState()
    const wrapper = await mountSuspended(StopDialog, { props: { modelValue: true, stop: far, stops: [school, gate, far] }, global })
    await flushPromises()
    expect(byTestId('nearby-warning')).toHaveLength(0);
    (byTestId('stop-save')[0] as HTMLButtonElement).click()
    await flushPromises()
    const update = fake.calls.find(c => c.table === 'stop' && c.op === 'update')!
    expect(update.args[0]).toEqual({ name: { ja: '元町' }, notes: null, location: 'SRID=4326;POINT(135.1866 34.6897)' })
    expect(fake.calls).toContainEqual({ table: 'stop', op: 'eq', args: ['id', 's3'] })
    expect(wrapper.emitted('saved')).toHaveLength(1)
  })
})

describe('PatternStopsDialog', () => {
  const pattern = {
    id: 'p1',
    name: 'Morning loop',
    pattern_stop: [
      { stop_sequence: 1, stop_id: 's1', arrival_offset: 0, departure_offset: 0, dist_along_shape: null },
      { stop_sequence: 2, stop_id: 's2', arrival_offset: 120, departure_offset: 180, dist_along_shape: null },
      { stop_sequence: 3, stop_id: 's3', arrival_offset: 600, departure_offset: 600, dist_along_shape: null },
    ],
  }
  const stopRows = [school, gate, far].map(s => ({ id: s.id, name: s.name, notes: null, gtfs_id: null, pattern_stop: [] }))

  it('takes a stop off: deletes that row, renumbers the next one, keeps times', async () => {
    operatorState()
    fake = fakeSupabase(table => (table === 'stop' ? stopRows : table === 'pattern_stop' ? [] : []))
    const wrapper = await mountSuspended(PatternStopsDialog, {
      props: { modelValue: true, routeId: 'r1', pattern, defaultName: 'Pattern 2' },
      global,
    })
    await flushPromises()
    const rows = byTestId('pattern-edit-stops')[0]!.querySelectorAll('tbody tr')
    expect(rows).toHaveLength(3)
    expect(rows[1]!.textContent).toContain('校門')
    const remove = [...rows[1]!.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === 'Remove from this pattern')!
    remove.click()
    await flushPromises();
    (byTestId('pattern-save')[0] as HTMLButtonElement).click()
    await flushPromises()

    const ps = fake.calls.filter(c => c.table === 'pattern_stop')
    expect(ps.find(c => c.op === 'in')!.args).toEqual(['stop_sequence', [2]])
    const updates = ps.filter(c => c.op === 'update').map(c => c.args[0])
    // 3 → parked above every number in use → 2: the row (and what hangs on it) stays.
    expect(updates).toEqual([{ stop_sequence: 4 }, { stop_sequence: 2 }])
    const upsert = ps.find(c => c.op === 'upsert')!
    expect(upsert.args[0]).toEqual([
      { stop_sequence: 1, stop_id: 's1', arrival_offset: 0, departure_offset: 0, dist_along_shape: null, operator_id: 'op1', pattern_id: 'p1' },
      { stop_sequence: 2, stop_id: 's3', arrival_offset: 600, departure_offset: 600, dist_along_shape: null, operator_id: 'op1', pattern_id: 'p1' },
    ])
    expect(fake.calls.some(c => c.table === 'trip_pattern')).toBe(false)
    expect(wrapper.emitted('saved')).toEqual([['p1']])
  })

  it('does not save one stop alone', async () => {
    operatorState()
    fake = fakeSupabase(table => (table === 'stop' ? stopRows : []))
    await mountSuspended(PatternStopsDialog, {
      props: { modelValue: true, routeId: 'r1', pattern: { ...pattern, pattern_stop: pattern.pattern_stop.slice(0, 1) }, defaultName: 'Pattern 2' },
      global,
    })
    await flushPromises()
    expect(byTestId('pattern-problems')[0]!.textContent).toContain('Choose at least two stops.')
    expect((byTestId('pattern-save')[0] as HTMLButtonElement).disabled).toBe(true)
  })

  it('waits while a trip of the pattern runs before renumbering', async () => {
    operatorState()
    fake = fakeSupabase(table => (table === 'stop' ? stopRows : table === 'trip_instance' ? { __count: 1 } : []))
    const wrapper = await mountSuspended(PatternStopsDialog, {
      props: { modelValue: true, routeId: 'r1', pattern, defaultName: 'Pattern 2' },
      global,
    })
    await flushPromises()
    const rows = byTestId('pattern-edit-stops')[0]!.querySelectorAll('tbody tr');
    [...rows[1]!.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === 'Remove from this pattern')!.click()
    await flushPromises();
    (byTestId('pattern-save')[0] as HTMLButtonElement).click()
    await flushPromises()
    expect(fake.calls.some(c => c.table === 'pattern_stop')).toBe(false)
    expect(wrapper.emitted('saved')).toBeUndefined()
    expect(byTestId('pattern-dialog')).toHaveLength(1)
  })

  it('a new pattern: made first, then its stops; a failure keeps the list and drops the empty pattern', async () => {
    operatorState()
    const ok = (table: string) => (table === 'stop' ? stopRows : table === 'trip_pattern' ? { id: 'new' } : [])
    fake = fakeSupabase(ok, { pattern_stop: { message: 'network' } })
    const wrapper = await mountSuspended(PatternStopsDialog, {
      props: { modelValue: true, routeId: 'r1', pattern: null, defaultName: 'Pattern 2' },
      global,
    })
    await flushPromises()
    for (const name of ['School', '元町']) {
      const item = [...byTestId('nearest-stops')[0]!.querySelectorAll('.v-list-item')].find(i => i.textContent?.includes(name)) as HTMLElement
      item.click()
      await flushPromises()
    }
    expect(byTestId('pattern-edit-stops')[0]!.querySelectorAll('tbody tr')).toHaveLength(2);
    (byTestId('pattern-save')[0] as HTMLButtonElement).click()
    await flushPromises()
    const tp = fake.calls.filter(c => c.table === 'trip_pattern')
    expect(tp.find(c => c.op === 'insert')!.args[0]).toEqual({ operator_id: 'op1', route_id: 'r1', name: 'Pattern 2' })
    // The upsert (one statement) failed: the empty pattern goes, the dialog
    // and its list stay for another try.
    expect(tp.some(c => c.op === 'delete')).toBe(true)
    expect(fake.calls).toContainEqual({ table: 'trip_pattern', op: 'eq', args: ['id', 'new'] })
    expect(wrapper.emitted('saved')).toBeUndefined()
    expect(byTestId('pattern-edit-stops')[0]!.querySelectorAll('tbody tr')).toHaveLength(2)
  })
})

describe('PatternDelete', () => {
  const pattern = { id: 'p1', name: 'Morning loop' }
  type Use = { trip?: number, trip_instance?: number, route_recording?: number }
  const data = (u: Use, deleted: unknown[] = [{ id: 'p1' }]) => (table: string) =>
    table in u ? { __count: u[table as keyof Use] } : table === 'trip_pattern' ? deleted : { __count: 0 }
  const lastNotice = () => useState<{ text: string }[]>('notices').value.at(-1)?.text
  const mount = () => mountSuspended(PatternDelete, { props: { pattern }, attachTo: document.body })
  const press = async (id: string) => {
    (byTestId(id)[0] as HTMLButtonElement).click()
    await flushPromises()
  }
  const confirmDelete = async () => {
    [...body().querySelectorAll('button')].find(b => b.textContent?.trim() === 'Delete')!.click()
    await flushPromises()
  }

  it('deletes a pattern that nothing uses, after asking', async () => {
    operatorState()
    fake = fakeSupabase(data({}))
    const wrapper = await mount()
    await press('pattern-delete')
    expect(body().textContent).toContain('Delete the pattern "Morning loop"?')
    expect(body().textContent).toContain('The stops themselves stay.')
    await confirmDelete()
    // Every run that names the pattern counts, not only extra trips.
    const runFilters = fake.calls.filter(c => c.table === 'trip_instance' && c.op === 'eq').map(c => c.args)
    expect(runFilters.length).toBeGreaterThan(0)
    expect(runFilters.every(a => a[0] === 'pattern_id' && a[1] === 'p1')).toBe(true)
    expect(fake.calls).toContainEqual({ table: 'route_recording', op: 'eq', args: ['status', 'converted'] })
    expect(fake.calls.find(c => c.table === 'trip_pattern' && c.op === 'delete')).toBeDefined()
    expect(fake.calls).toContainEqual({ table: 'trip_pattern', op: 'eq', args: ['id', 'p1'] })
    expect(wrapper.emitted('deleted')).toHaveLength(1)
    expect(lastNotice()).toBe('Deleted')
  })

  it('refuses while timetable trips use it, and links to that pattern on the schedule', async () => {
    operatorState()
    fake = fakeSupabase(data({ trip: 3, trip_instance: 40 }))
    const wrapper = await mount()
    await press('pattern-delete')
    const box = byTestId('pattern-in-use')[0]!
    expect(box.textContent).toContain('3 timetable trips use this pattern')
    // Their runs are part of them: not named separately.
    expect(box.textContent).not.toContain('runs')
    expect(box.textContent).toContain('Open the schedule')
    expect(fake.calls.some(c => c.table === 'trip_pattern')).toBe(false)
    expect(wrapper.emitted('deleted')).toBeUndefined()
  })

  it('keeps a pattern with recorded runs or made from a recording', async () => {
    operatorState()
    fake = fakeSupabase(data({ trip_instance: 1, route_recording: 1 }))
    await mount()
    await press('pattern-delete')
    const box = byTestId('pattern-in-use')[0]!
    expect(box.textContent).toContain('1 run (such as an extra trip) is recorded on this pattern')
    expect(box.textContent).toContain('made from a recorded drive')
    expect(box.textContent).not.toContain('Open the schedule')
    expect(fake.calls.some(c => c.table === 'trip_pattern')).toBe(false)
  })

  it('asks again on confirm: a trip added meanwhile blocks the delete', async () => {
    operatorState()
    let trips = 0
    fake = fakeSupabase(table => (table === 'trip' ? { __count: trips } : table === 'trip_pattern' ? [{ id: 'p1' }] : { __count: 0 }))
    const wrapper = await mount()
    await press('pattern-delete')
    trips = 1
    await confirmDelete()
    expect(byTestId('pattern-in-use')[0]!.textContent).toContain('1 timetable trip uses this pattern')
    expect(fake.calls.some(c => c.table === 'trip_pattern')).toBe(false)
    expect(wrapper.emitted('deleted')).toBeUndefined()
  })

  it('says so when the check fails, and when the pattern was already gone', async () => {
    operatorState()
    fake = fakeSupabase(data({}), { trip: { message: 'offline' } })
    await mount()
    await press('pattern-delete')
    expect(lastNotice()).toContain('offline')
    expect(byTestId('pattern-in-use')).toHaveLength(0)
    document.body.innerHTML = ''

    fake = fakeSupabase(data({}, []))
    const wrapper = await mount()
    await press('pattern-delete')
    await confirmDelete()
    expect(lastNotice()).toBe('This pattern had already been deleted.')
    expect(wrapper.emitted('deleted')).toHaveLength(1)
  })
})
