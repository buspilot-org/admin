// Vehicle bookings (office#86, server#156): owners book a vehicle, see a
// clash in plain words before saving and when the database refuses one
// (23P01), cancel a booking, and choose which drivers may book; drivers see
// the calendar read only and write the log after their own trip. Needs the
// server migration 20261231100000_vehicle_booking.sql in the local database.
// Uses a vehicle of its own ("e2e …"), so it never meets other bookings;
// everything it creates is removed afterwards.
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { DRIVER_STATE, OWNER_STATE } from './global-setup'
import { api, deleteTestBookings, E2E_EMAIL, E2E_LIVE_DRIVER_EMAIL, OPERATOR_ID, select, setCanBook, userIdOf } from './local-supabase'

test.describe.configure({ mode: 'serial' })

const stamp = Date.now()
const VEHICLE = `e2e 予約バス ${stamp}`
let vehicleId = ''
let driverId = ''
let ownerId = ''

// Today in the operator's time zone (the demo school: Asia/Tokyo).
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86400000).toISOString().slice(0, 10)
const jst = (date: string, time: string) => new Date(`${date}T${time}:00+09:00`).toISOString()

test.beforeAll(async () => {
  const [row] = await api('/rest/v1/vehicle', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ operator_id: OPERATOR_ID, name: VEHICLE }),
  })
  vehicleId = row.id
  driverId = (await userIdOf(E2E_LIVE_DRIVER_EMAIL))!
  ownerId = (await userIdOf(E2E_EMAIL))!
})

test.afterAll(async () => {
  await deleteTestBookings()
  if (driverId) await setCanBook(driverId, false)
  if (vehicleId) await api(`/rest/v1/vehicle?id=eq.${vehicleId}`, { method: 'DELETE' })
})

const row = (page: Page) => page.locator(`[data-testid="bookings-week-row"][data-vehicle-id="${vehicleId}"]`)

async function openBookings(page: Page) {
  await page.goto('/bookings')
  await expect(page.getByRole('heading', { name: '車両予約', exact: true })).toBeVisible()
  await expect(row(page)).toBeVisible()
}

async function fillBooking(page: Page, from: string, to: string, purpose: string | null) {
  const dialog = page.getByTestId('booking-dialog')
  await dialog.getByTestId('booking-vehicle-select').click()
  await page.getByRole('option', { name: VEHICLE }).click()
  await dialog.getByTestId('booking-start').locator('input').fill(`${today}T${from}`)
  await dialog.getByTestId('booking-end').locator('input').fill(`${today}T${to}`)
  if (purpose !== null) await dialog.getByTestId('booking-purpose-field').locator('input').fill(purpose)
  return dialog
}

test.describe('owners', () => {
  test.use({ storageState: OWNER_STATE })

  test('book a vehicle, see clashes in plain words, cancel', async ({ page }) => {
    await openBookings(page)

    // Book 08:00–17:00 today.
    await page.getByTestId('new-booking').click()
    let dialog = await fillBooking(page, '08:00', '17:00', 'e2e 練習試合（神戸）')
    await dialog.getByTestId('booking-contact').locator('input').fill('e2e 顧問 090-0000-0000')
    await dialog.getByTestId('booking-save').click()
    await expect(dialog).toBeHidden()
    await expect(row(page).getByTestId('booking-chip')).toContainText('08:00–17:00')
    const [saved] = await select<{ id: string, created_by: string, contact: string }>('vehicle_booking', `vehicle_id=eq.${vehicleId}&select=id,created_by,contact`)
    expect(saved!.created_by).toBe(ownerId)
    expect(saved!.contact).toBe('e2e 顧問 090-0000-0000')

    // A clash is shown before saving, naming the other booking.
    await page.getByTestId('new-booking').click()
    dialog = await fillBooking(page, '10:00', '12:00', 'e2e 二重予約')
    await expect(dialog.getByTestId('booking-clash')).toContainText(`${VEHICLE} は`)
    await expect(dialog.getByTestId('booking-clash')).toContainText('08:00–17:00 に「e2e 練習試合（神戸）」で予約が入っています')
    await expect(dialog.getByTestId('booking-save')).toBeDisabled()

    // Free at 18:00, but someone blocks the vehicle meanwhile: the database
    // refuses (23P01) and the page names the block.
    await dialog.getByTestId('booking-start').locator('input').fill(`${today}T18:00`)
    await dialog.getByTestId('booking-end').locator('input').fill(`${today}T19:00`)
    await expect(dialog.getByTestId('booking-clash')).toHaveCount(0)
    await api('/rest/v1/vehicle_booking', {
      method: 'POST',
      body: JSON.stringify({ operator_id: OPERATOR_ID, vehicle_id: vehicleId, kind: 'block', purpose: 'e2e 車検', starts_at: jst(today, '18:30'), ends_at: jst(today, '20:00') }),
    })
    await dialog.getByTestId('booking-save').click()
    await expect(page.getByText(new RegExp(`${VEHICLE} は .*18:30–20:00 は「e2e 車検」のため使えません`)).first()).toBeVisible()
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')

    // Cancel the first booking: it stays, but no longer blocks the time.
    await row(page).getByTestId('booking-chip').filter({ hasText: '練習試合' }).click()
    dialog = page.getByTestId('booking-dialog')
    await dialog.getByTestId('booking-cancel').click()
    await page.getByRole('dialog').getByRole('button', { name: '予約を取り消す' }).last().click()
    // (The success notice waits behind the clash notice above.)
    await expect(row(page).getByTestId('booking-chip').filter({ hasText: '練習試合' })).toHaveCount(0)
    const [cancelled] = await select<{ cancelled_at: string | null, cancelled_by: string | null }>('vehicle_booking', `id=eq.${saved!.id}&select=cancelled_at,cancelled_by`)
    expect(cancelled!.cancelled_at).not.toBeNull()
    expect(cancelled!.cancelled_by).toBe(ownerId)
  })

  test('let a driver book vehicles', async ({ page }) => {
    await page.goto('/drivers')
    const sw = page.locator(`[data-testid="staff-row"][data-user-id="${driverId}"]`).getByTestId('staff-can-book')
    await sw.locator('input').check()
    await expect(page.getByText('予約できるようにしました')).toBeVisible()
    expect(await select('staff_role', `user_id=eq.${driverId}&operator_id=eq.${OPERATOR_ID}&select=can_book`)).toEqual([{ can_book: true }])
    await sw.locator('input').uncheck()
    await expect(page.getByText('予約できないようにしました')).toBeVisible()
    expect(await select('staff_role', `user_id=eq.${driverId}&operator_id=eq.${OPERATOR_ID}&select=can_book`)).toEqual([{ can_book: false }])
  })
})

test.describe('drivers', () => {
  test.use({ storageState: DRIVER_STATE })

  test('see the calendar read only and write the log after their trip', async ({ page }) => {
    await setCanBook(driverId, false)
    // Started yesterday, ends today before the block above: shown in today's week.
    const [booking] = await api('/rest/v1/vehicle_booking', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ operator_id: OPERATOR_ID, vehicle_id: vehicleId, purpose: 'e2e 遠征', driver_id: driverId, starts_at: jst(yesterday, '09:00'), ends_at: jst(today, '18:00') }),
    })
    await openBookings(page)
    await expect(page.getByTestId('bookings-read-only')).toBeVisible()
    await expect(page.getByTestId('new-booking')).toHaveCount(0)
    await expect(row(page).getByTestId('booking-add')).toHaveCount(0)

    await row(page).getByTestId('booking-chip').filter({ hasText: 'e2e 遠征' }).first().click()
    const dialog = page.getByTestId('booking-dialog')
    await expect(dialog.getByTestId('booking-purpose')).toHaveText('e2e 遠征')
    await expect(dialog.getByTestId('booking-save')).toHaveCount(0)
    await dialog.getByTestId('booking-log-edit').click()
    await dialog.getByTestId('booking-log-km').locator('input').fill('182.4')
    await dialog.getByTestId('booking-log-fuel').locator('input').fill('30')
    await dialog.getByTestId('booking-log-notes').locator('textarea').first().fill('左のミラーに傷')
    await dialog.getByTestId('booking-log-save').click()
    await expect(page.getByText('記録を保存しました')).toBeVisible()
    const [logged] = await select<{ log_km: number, log_fuel_litres: number, log_notes: string, logged_by: string }>('vehicle_booking', `id=eq.${booking.id}&select=log_km,log_fuel_litres,log_notes,logged_by`)
    expect(logged).toEqual({ log_km: 182.4, log_fuel_litres: 30, log_notes: '左のミラーに傷', logged_by: driverId })

    // The log shows when the booking is opened again.
    await row(page).getByTestId('booking-chip').filter({ hasText: 'e2e 遠征' }).first().click()
    await expect(page.getByTestId('booking-log')).toContainText('182.4 km')
  })
})
