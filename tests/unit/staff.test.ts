import { describe, expect, it } from 'vitest'
import { cleanDisplayName, displayNameProblem, inviteOutcome, isEmail, mergeStaffNames, personLabel } from '../../app/utils/drivers'

const labels = { you: 'You', driver: 'Staff', unknown: 'Unknown' }

describe('staff names', () => {
  it('prefers the current staff name over the copy in records', () => {
    const fromRecords = new Map([['u1', 'Old Name'], ['left', 'Gone Person']])
    const names = mergeStaffNames(fromRecords, [
      { user_id: 'u1', display_name: 'New Name' },
      { user_id: 'u2', display_name: '  Sato  ' },
      { user_id: 'u3', display_name: null },
    ])
    expect(names.get('u1')).toBe('New Name')
    expect(names.get('u2')).toBe('Sato')
    expect(names.has('u3')).toBe(false)
    // People who have left keep the name from their records.
    expect(names.get('left')).toBe('Gone Person')
    expect(fromRecords.get('u1')).toBe('Old Name')
  })

  it('labels people by name, else by a short id', () => {
    const names = new Map([['u1', 'Sato']])
    expect(personLabel('u1', names, 'me', labels)).toBe('Sato')
    expect(personLabel('u1', names, 'u1', labels)).toBe('Sato (You)')
    expect(personLabel('1a2b3c4d-0000', names, 'me', labels)).toBe('Staff 1a2b3c4d')
    expect(personLabel(null, names, 'me', labels)).toBe('Unknown')
  })

  it('cleans and checks names like the server', () => {
    expect(cleanDisplayName('  山田   太郎 ')).toBe('山田 太郎')
    expect(cleanDisplayName('山田　太郎')).toBe('山田 太郎')
    expect(displayNameProblem('あ'.repeat(60))).toBeNull()
    expect(displayNameProblem('あ'.repeat(61))).toBe('tooLong')
    expect(displayNameProblem(`  ${'x'.repeat(60)}  `)).toBeNull()
    expect(displayNameProblem('a\u0007b')).toBe('invalid')
    expect(displayNameProblem('a\u0085b')).toBe('invalid')
    expect(displayNameProblem('')).toBeNull()
  })
})

describe('invitations', () => {
  it('checks email addresses', () => {
    expect(isEmail('hanako@example.org')).toBe(true)
    expect(isEmail('  hanako@example.org ')).toBe(true)
    expect(isEmail('hanako@example')).toBe(false)
    expect(isEmail('hanako example.org')).toBe(false)
    expect(isEmail('')).toBe(false)
    expect(isEmail(`${'a'.repeat(250)}@x.jp`)).toBe(false)
  })

  it('maps the Edge Function answers to messages', () => {
    expect(inviteOutcome({ status: 'added' })).toBe('added')
    expect(inviteOutcome({ status: 'already_staff' })).toBe('alreadyStaff')
    expect(inviteOutcome({ error: 'not_allowed' })).toBe('notAllowed')
    expect(inviteOutcome({ error: 'rate_limited' })).toBe('rateLimited')
    expect(inviteOutcome({ error: 'not_signed_in' })).toBe('notSignedIn')
    expect(inviteOutcome({ error: 'invalid_request', field: 'email' })).toBe('invalidEmail')
    expect(inviteOutcome({ error: 'invalid_request', field: 'role' })).toBe('invalid')
    expect(inviteOutcome({ error: 'failed' })).toBe('failed')
    expect(inviteOutcome(null)).toBe('failed')
  })
})
