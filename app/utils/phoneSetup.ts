// "Connect a phone": the setup QR code the vehicle app scans (payload v1,
// defined by vehicle-app#15 on office#19). It is per operator, holds no
// secrets (publishable key only) and can be printed and pinned in the depot.
// Staff sign in on the phone afterwards; the app makes the phone's own
// tracking ID.

export type PhoneKind = 'personal' | 'shelf'

export interface PhoneSetupInput {
  supabaseUrl: string
  supabaseKey: string
  traccarUrl: string
  operatorId: string
  operatorName: string
  phone: PhoneKind
}

export type PhoneSetupProblem = 'traccarMissing' | 'badUrl' | 'secretKey'

const isLocal = (url: URL) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)

function checkUrl(value: string): 'ok' | 'http' | 'bad' {
  try {
    const url = new URL(value)
    if (url.protocol === 'https:') return 'ok'
    // The app accepts http only in debug builds, for a local stack.
    if (url.protocol === 'http:' && isLocal(url)) return 'http'
    return 'bad'
  }
  catch {
    return 'bad'
  }
}

/** True for keys the app refuses: secret keys and service-role JWTs. */
export function isSecretKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true
  const parts = key.split('.')
  if (parts.length !== 3) return false
  try {
    const json = atob(parts[1]!.replace(/-/g, '+').replace(/_/g, '/'))
    return (JSON.parse(json) as { role?: unknown }).role === 'service_role'
  }
  catch {
    return false
  }
}

/**
 * The QR payload, or what stops it. `localOnly` means the URLs are http on
 * this computer: only a debug build of the app accepts the code.
 */
export function phoneSetupPayload(input: PhoneSetupInput): { payload: string, localOnly: boolean } | { problem: PhoneSetupProblem } {
  if (!input.traccarUrl.trim()) return { problem: 'traccarMissing' }
  if (isSecretKey(input.supabaseKey)) return { problem: 'secretKey' }
  const checks = [checkUrl(input.supabaseUrl), checkUrl(input.traccarUrl.trim())]
  if (checks.includes('bad') || !input.supabaseKey) return { problem: 'badUrl' }
  const payload = {
    t: 'buspilot-setup',
    v: 1,
    supabaseUrl: input.supabaseUrl,
    supabaseKey: input.supabaseKey,
    traccarUrl: input.traccarUrl.trim(),
    operatorId: input.operatorId,
    operatorName: [...input.operatorName.trim()].slice(0, 100).join(''),
    phone: input.phone,
  }
  return { payload: JSON.stringify(payload), localOnly: checks.includes('http') }
}
