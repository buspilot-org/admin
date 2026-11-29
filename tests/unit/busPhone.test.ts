import { describe, expect, it } from 'vitest'
import { busPhoneConfigProblem, busPhonePayload, isBusPhoneId } from '../../app/utils/busPhone'

const ID = 'bpv-0123456789abcdef0123456789abcdef'
const base = {
  positionsUrl: 'https://engine.buspilot.org/v1/positions',
  deviceId: ID,
  vehicleName: '2号車',
  operatorName: 'さくら幼稚園',
}

describe('bus phone QR code (vehicle-app#34)', () => {
  it('builds the v1 payload with the vehicle\'s phone ID and no Supabase key', () => {
    const r = busPhonePayload(base)
    expect(r).toEqual({ localOnly: false, payload: expect.any(String) })
    const payload = JSON.parse((r as { payload: string }).payload)
    expect(payload).toEqual({ t: 'buspilot-fixed', v: 1, ...base })
    expect(Object.keys(payload).sort()).toEqual(['deviceId', 'operatorName', 'positionsUrl', 't', 'v', 'vehicleName'])
  })

  it('trims the position URL and caps the names', () => {
    const r = busPhonePayload({ ...base, positionsUrl: ` ${base.positionsUrl} `, vehicleName: ` ${'車'.repeat(80)} `, operatorName: 'あ'.repeat(120) })
    const payload = JSON.parse((r as { payload: string }).payload)
    expect(payload.positionsUrl).toBe(base.positionsUrl)
    expect([...payload.vehicleName]).toHaveLength(30)
    expect([...payload.operatorName]).toHaveLength(50)
  })

  it('marks a local engine (debug builds of the app only)', () => {
    const r = busPhonePayload({ ...base, positionsUrl: 'http://localhost:8787/v1/positions' })
    expect('localOnly' in r && r.localOnly).toBe(true)
  })

  it('refuses what the app refuses', () => {
    expect(busPhonePayload({ ...base, positionsUrl: ' ' })).toEqual({ problem: 'positionsMissing' })
    expect(busPhonePayload({ ...base, positionsUrl: 'http://engine.example.org/v1/positions' })).toEqual({ problem: 'badUrl' })
    expect(busPhonePayload({ ...base, positionsUrl: 'not a url' })).toEqual({ problem: 'badUrl' })
    // An installed tracker's short ID is ignored by the engine on /v1/positions.
    expect(busPhonePayload({ ...base, deviceId: '358240051111110' })).toEqual({ problem: 'badId' })
  })

  it('finds config problems before any ID is made', () => {
    expect(busPhoneConfigProblem(base.positionsUrl)).toBeNull()
    expect(busPhoneConfigProblem('http://localhost:8787/v1/positions')).toBeNull()
    expect(busPhoneConfigProblem('  ')).toBe('positionsMissing')
    expect(busPhoneConfigProblem('http://engine.example.org/v1/positions')).toBe('badUrl')
  })

  it('recognises phone IDs made by issue_vehicle_phone_id only', () => {
    expect(isBusPhoneId(ID)).toBe(true)
    expect(isBusPhoneId(ID.toUpperCase())).toBe(false)
    expect(isBusPhoneId('23273424')).toBe(false)
    expect(isBusPhoneId(`${ID}0`)).toBe(false)
    expect(isBusPhoneId(null)).toBe(false)
    expect(isBusPhoneId(undefined)).toBe(false)
  })
})
