// "Connect a phone that stays in this bus" (vehicle-app#34, server#50): a QR
// code for the vehicle app's "Phone fixed in one bus" mode. Unlike the
// operator's setup code (phoneSetup.ts) it is per vehicle and holds the
// vehicle's phone ID, which is the credential for that bus's location: only
// owners and editors see it, and "replace code" makes a new ID (the old
// phone stops). No Supabase key: a bus phone only sends positions.
//
// Payload v1: { t: 'buspilot-fixed', v: 1, positionsUrl, deviceId,
// vehicleName, operatorName }. The names are for display on the phone only.

import { checkUrl } from './phoneSetup'

export interface BusPhoneInput {
  positionsUrl: string
  deviceId: string
  vehicleName: string
  operatorName: string
}

export type BusPhoneProblem = 'positionsMissing' | 'badUrl' | 'badId'

/** A phone ID made by public.issue_vehicle_phone_id: "bpv-" and 32 hex characters. */
export function isBusPhoneId(id: string | null | undefined): boolean {
  return !!id && /^bpv-[0-9a-f]{32}$/.test(id)
}

const cut = (value: string, max: number) => [...value.trim()].slice(0, max).join('')

/**
 * The QR payload, or what stops it. `localOnly` means the position URL is
 * http on this computer: only a debug build of the app accepts the code.
 */
export function busPhonePayload(input: BusPhoneInput): { payload: string, localOnly: boolean } | { problem: BusPhoneProblem } {
  const positionsUrl = input.positionsUrl.trim()
  if (!positionsUrl) return { problem: 'positionsMissing' }
  const check = checkUrl(positionsUrl)
  if (check === 'bad') return { problem: 'badUrl' }
  if (!isBusPhoneId(input.deviceId)) return { problem: 'badId' }
  const payload = {
    t: 'buspilot-fixed',
    v: 1,
    positionsUrl,
    deviceId: input.deviceId,
    vehicleName: cut(input.vehicleName, 60),
    operatorName: cut(input.operatorName, 100),
  }
  return { payload: JSON.stringify(payload), localOnly: check === 'http' }
}

/** PostgREST error code of issue_vehicle_phone_id when the vehicle has another tracker. */
export const OTHER_TRACKER_CODE = '22023'
