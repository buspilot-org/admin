// Invite codes look like "ABCDE-FGHJK" (server: private.generate_invite_code).

/** The link encoded in the QR code. `{code}` in the template is replaced by the URL-encoded code. */
export function inviteJoinUrl(template: string, code: string): string {
  const encoded = encodeURIComponent(code)
  return template.includes('{code}') ? template.replaceAll('{code}', encoded) : `${template}${encoded}`
}

export type InviteStatus = 'active' | 'revoked' | 'expired' | 'used_up'

export function inviteStatus(
  code: { revoked_at: string | null, expires_at: string | null, max_uses: number | null, uses: number },
  now: Date = new Date(),
): InviteStatus {
  if (code.revoked_at) return 'revoked'
  if (code.expires_at && new Date(code.expires_at) <= now) return 'expired'
  if (code.max_uses !== null && code.uses >= code.max_uses) return 'used_up'
  return 'active'
}

interface RevokeRpc {
  rpc: (fn: 'revoke_invite_code', args: { p_invite_code_id: string, p_revoke_memberships: boolean }) => PromiseLike<{ data: number | null, error: unknown }>
}

/**
 * Revokes a code and, if asked, the active memberships made with it, in one
 * server transaction (`revoke_invite_code`). Resolves to the number of
 * memberships revoked.
 */
export async function revokeInviteCode(client: RevokeRpc, inviteCodeId: string, revokeMemberships: boolean): Promise<number> {
  const { data, error } = await client.rpc('revoke_invite_code', {
    p_invite_code_id: inviteCodeId,
    p_revoke_memberships: revokeMemberships,
  })
  if (error) throw error
  return data ?? 0
}

/** Codes that can be reissued: not revoked and not expired (the server refuses those). */
export function canReissueInvite(
  code: { revoked_at: string | null, expires_at: string | null, max_uses: number | null, uses: number },
  now: Date = new Date(),
): boolean {
  const status = inviteStatus(code, now)
  return status === 'active' || status === 'used_up'
}

/** The code the invite dialog reissues (a row of the invite code table). */
export interface ReissueTarget { id: string, label: string | null, expires_at: string | null, created_at: string }

interface ReissueRpc {
  rpc: (fn: 'reissue_invite_code', args: { p_invite_code_id: string }) => PromiseLike<{ data: { invite_code_id: string, code: string }[] | null, error: unknown }>
}

/**
 * Replaces a code with a new one with the same audience, label, expiry and
 * maximum uses, and revokes the old code, in one server transaction
 * (`reissue_invite_code`). Riders who joined with the old code stay. Resolves
 * to the new plain code, which is shown only this once.
 */
export async function reissueInviteCode(client: ReissueRpc, inviteCodeId: string): Promise<{ inviteCodeId: string, code: string }> {
  const { data, error } = await client.rpc('reissue_invite_code', { p_invite_code_id: inviteCodeId })
  if (error) throw error
  const row = data?.[0]
  if (!row) throw new Error('reissue_invite_code returned no code')
  return { inviteCodeId: row.invite_code_id, code: row.code }
}
