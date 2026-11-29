// Alcohol check kinds (buspilot-org/server#36): office staff choose between
// the short self-declaration and the full legal record, and the hours of
// the short one. The operator's setting and its alcohol checklists are put
// back afterwards (checklists the test added are removed).
import { expect, test } from '@playwright/test'
import { api, asUser, OPERATOR_ID, select, tokenOf, VEHICLE_ID } from './local-supabase'
import { DRIVER_STATE, OWNER_STATE } from './global-setup'

test.describe.configure({ mode: 'serial' })
test.use({ storageState: OWNER_STATE })

interface Setting { alcohol_check_kind: string, alcohol_check_hours: number }
interface List { id: string, moment: string, name: unknown, active: boolean, template_kind: string }

let settingBefore: Setting
let listsBefore: List[] = []

const operatorSetting = async () =>
  (await select<Setting>('operator', `id=eq.${OPERATOR_ID}&select=alcohol_check_kind,alcohol_check_hours`))[0]!
const alcoholLists = () =>
  select<List>('checklist', `operator_id=eq.${OPERATOR_ID}&template=eq.alcohol_check&select=id,moment,name,active,template_kind&order=moment`)

test.beforeAll(async () => {
  settingBefore = await operatorSetting()
  listsBefore = await alcoholLists()
})

test.afterAll(async () => {
  // The service role may call it (onboarding); it rebuilds the questions too.
  await api('/rest/v1/rpc/create_alcohol_check_template', {
    method: 'POST',
    body: JSON.stringify({ p_operator_id: OPERATOR_ID, p_kind: settingBefore.alcohol_check_kind, p_hours: settingBefore.alcohol_check_hours }),
  })
  const added = (await alcoholLists()).filter(l => !listsBefore.some(b => b.id === l.id))
  if (added.length > 0) await api(`/rest/v1/checklist?id=in.(${added.map(l => l.id).join(',')})`, { method: 'DELETE' })
  for (const l of listsBefore) {
    await api(`/rest/v1/checklist?id=eq.${l.id}`, { method: 'PATCH', body: JSON.stringify({ name: l.name, active: l.active }) })
  }
})

test('alcohol check: choose the short self-declaration, see the legal warning, then go back to the full record', async ({ page }) => {
  await page.goto('/checklists')
  await expect(page.getByRole('heading', { name: 'チェックリスト', exact: true })).toBeVisible()
  const card = page.getByTestId('alcohol-setting')
  await expect(card).toBeVisible()

  // Start from the full record with both checklists.
  if ((await operatorSetting()).alcohol_check_kind !== 'full' || (await alcoholLists()).length < 2) {
    await card.getByTestId('alcohol-kind-full').locator('input').check()
    await card.getByTestId('save-alcohol-check').click()
    await expect.poll(async () => (await operatorSetting()).alcohol_check_kind).toBe('full')
    await expect.poll(async () => (await alcoholLists()).length).toBe(2)
    await expect(card.getByTestId('save-alcohol-check')).toBeDisabled()
    await page.reload()
  }
  await expect(card.getByTestId('alcohol-kind-full').locator('input')).toBeChecked()
  await expect(card.getByTestId('alcohol-short-warning')).toBeHidden()
  await expect(card.getByTestId('save-alcohol-check')).toBeDisabled()

  // Short: the warning in plain words, the hours, a note about the switch.
  await card.getByTestId('alcohol-kind-short').locator('input').check()
  const warning = card.getByTestId('alcohol-short-warning')
  await expect(warning).toContainText('簡易版は法律の義務を満たしません')
  await expect(warning).toContainText('乗車定員11人以上')
  await expect(warning).toContainText('法定の記録（詳細）')
  await expect(card.getByTestId('alcohol-switch-note')).toBeVisible()

  const hours = card.getByTestId('alcohol-hours').locator('input')
  await hours.fill('0')
  await expect(card.getByText('1〜48の整数を入力してください。')).toBeVisible()
  await expect(card.getByTestId('save-alcohol-check')).toBeDisabled()
  await hours.fill('8')
  await expect(card).toContainText('「8時間以内にお酒を飲んでいません」')
  await card.getByTestId('save-alcohol-check').click()
  await expect(page.getByText('アルコールチェックを保存しました')).toBeVisible()

  await expect.poll(operatorSetting).toEqual({ alcohol_check_kind: 'short', alcohol_check_hours: 8 })
  // Rows by template, not by name (a renamed list keeps its name).
  const before = page.locator('[data-testid="checklist-row"][data-template="alcohol_check:short:shift_start"]')
  await expect(before).toContainText('飲酒確認（簡易）・1年保存')
  const [startList] = (await alcoholLists()).filter(l => l.moment === 'shift_start')
  expect(startList!.template_kind).toBe('short')
  const [question] = await select<{ label: { ja: string } }>('checklist_item', `checklist_id=eq.${startList!.id}&key=eq.no_alcohol&select=label`)
  expect(question!.label.ja).toBe('8時間以内にお酒を飲んでいません')

  // The checklist editor explains the short check.
  await before.getByTestId('edit-checklist').click()
  const dialog = page.getByTestId('checklist-dialog')
  await expect(dialog.getByTestId('alcohol-info')).toContainText('簡易アルコールチェック（自己申告）')
  await dialog.getByRole('button', { name: 'キャンセル' }).click()

  // Back to the full record: no warning, the full questions again.
  await expect(page.getByText('アルコールチェックを保存しました')).toBeHidden()
  await card.getByTestId('alcohol-kind-full').locator('input').check()
  await expect(warning).toBeHidden()
  await card.getByTestId('save-alcohol-check').click()
  await expect(page.getByText('アルコールチェックを保存しました')).toBeVisible()
  await expect.poll(async () => (await operatorSetting()).alcohol_check_kind).toBe('full')
  await expect(page.locator('[data-testid="checklist-row"][data-template="alcohol_check:full:shift_start"]')).toContainText('アルコールチェック・1年保存')
  const keys = await select<{ key: string }>('checklist_item', `checklist_id=eq.${startList!.id}&select=key&order=position`)
  expect(keys.map(k => k.key)).toEqual(['checked_by', 'method', 'detector', 'reading', 'alcohol_detected', 'instructions'])
})

test('shift log: a mistaken "no" on the short check, answered again, shows both records', async ({ page }) => {
  await api('/rest/v1/rpc/create_alcohol_check_template', {
    method: 'POST',
    body: JSON.stringify({ p_operator_id: OPERATOR_ID, p_kind: 'short', p_hours: 12 }),
  })
  const [list] = (await alcoholLists()).filter(l => l.moment === 'shift_start')
  const [question] = await select<{ id: string }>('checklist_item', `checklist_id=eq.${list!.id}&key=eq.no_alcohol&select=id`)
  const driver = await tokenOf(DRIVER_STATE)
  const submit = async (answer: boolean) => {
    const res = await asUser(driver, '/rest/v1/rpc/submit_checklist', {
      method: 'POST',
      body: JSON.stringify({ p_checklist_id: list!.id, p_vehicle_id: VEHICLE_ID, p_answers: { [question!.id]: answer } }),
    })
    expect(res.ok).toBe(true)
    const body = (await res.json()) as { id: string, passed: boolean }
    created.push(body.id)
    return body
  }
  // Deleted in any case: a failed "no" left behind would block this driver
  // for 24 hours (shifts.spec.ts starts shifts with them).
  const created: string[] = []
  try {
    const no = await submit(false)
    const yes = await submit(true)
    expect(yes.passed).toBe(true)
    await page.goto('/shifts')
    await page.getByTestId('tab-checks').click()
    const failed = page.locator(`[data-testid="check-record"][data-record-id="${no.id}"]`)
    await expect(failed.getByTestId('answered-again')).toContainText('本人が答え直して合格しました')
    await expect(failed.getByTestId('confirm-record')).toHaveCount(0)
    await expect(page.locator(`[data-testid="check-record"][data-record-id="${yes.id}"]`)).toBeVisible()
    // Not among the failed checks waiting for someone.
    await expect(page.getByTestId('awaiting').locator(`[data-record-id="${no.id}"]`)).toHaveCount(0)
  }
  finally {
    if (created.length > 0) await api(`/rest/v1/checklist_record?id=in.(${created.join(',')})`, { method: 'DELETE' })
  }
})
