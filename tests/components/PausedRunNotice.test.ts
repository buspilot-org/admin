import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import PausedRunNotice from '~/components/PausedRunNotice.vue'

const row = (name: string, paused: number, whilePaused: number, active = true) => ({
  vehicle_id: `id-${name}`, vehicle_name: name, active,
  paused_days: paused, days_run: whilePaused, days_run_while_paused: whilePaused, counts: whilePaused > 3,
})

describe('PausedRunNotice', () => {
  it('shows a calm notice per paused vehicle near or past its free days', async () => {
    const w = await mountSuspended(PausedRunNotice, { props: { rows: [row('Bus 1', 31, 3), row('Bus 2', 31, 5), row('Bus 3', 31, 1)], month: '2026-12-05' } })
    expect(w.find('[data-testid="paused-run-near"]').text()).toContain('“Bus 1” is paused and has run on 3 days')
    const over = w.find('[data-testid="paused-run-over"]').text()
    expect(over).toContain('“Bus 2”')
    expect(over).toContain('counts for this month')
    expect(over).toContain('next month it can again run on up to 3 days')
    // Not an owner here: says who can end it.
    expect(over).toContain('an owner can end the pause')
    expect(w.text()).not.toContain('Bus 3')
    expect(w.find('a').exists()).toBe(false)
  })

  it('gives no advice about regular use for a retired vehicle', async () => {
    const w = await mountSuspended(PausedRunNotice, { props: { rows: [row('Old bus', 31, 5, false)], month: '2026-12-05' } })
    const over = w.find('[data-testid="paused-run-over"]').text()
    expect(over).toContain('counts for this month')
    expect(over).not.toContain('regular use')
  })

  it('links to the vehicles page when asked', async () => {
    const w = await mountSuspended(PausedRunNotice, { props: { rows: [row('Bus 2', 31, 5)], month: '2026-12-05', link: true } })
    expect(w.find('a').attributes('href')).toBe('/vehicles')
  })

  it('shows nothing when no vehicle is near its free days', async () => {
    const w = await mountSuspended(PausedRunNotice, { props: { rows: [row('Bus 1', 31, 2), row('Bus 2', 10, 8)], month: '2026-12-05' } })
    expect(w.find('[data-testid="paused-run-notices"]').exists()).toBe(false)
  })
})
