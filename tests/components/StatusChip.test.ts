import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import StatusChip from '~/components/StatusChip.vue'

describe('StatusChip (brand status colours)', () => {
  it.each([
    ['onTime', 'on-time'],
    ['delayed', 'delayed'],
    ['arriving', 'arriving'],
    ['unknown', 'unknown'],
    ['active', 'primary'],
    ['planned', 'primary'],
    ['completed', 'unknown'],
    ['cancelled', 'error'],
  ] as const)('%s uses the %s tint', async (status, tone) => {
    const wrapper = await mountSuspended(StatusChip, { props: { status }, slots: { default: () => 'label' } })
    const chip = wrapper.find('[data-testid="status-chip"]')
    expect(chip.classes()).toContain(`status-chip--${tone}`)
    expect(chip.text()).toBe('label')
  })

  it('takes a tone directly', async () => {
    const wrapper = await mountSuspended(StatusChip, { props: { tone: 'unknown' } })
    expect(wrapper.find('[data-testid="status-chip"]').classes()).toContain('status-chip--unknown')
  })
})
