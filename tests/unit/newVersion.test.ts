// office#80: the check for a newer deployed build.
import { describe, expect, it } from 'vitest'
import { latestBuildUrl, newerBuildId } from '../../app/utils/newVersion'

describe('latestBuildUrl', () => {
  it('points at Nuxt\'s builds/latest.json with a cache-busting query', () => {
    expect(latestBuildUrl('/', '/_nuxt/', 42)).toBe('/_nuxt/builds/latest.json?42')
    expect(latestBuildUrl('/office/', '_nuxt', 7)).toBe('/office/_nuxt/builds/latest.json?7')
  })
})

describe('newerBuildId', () => {
  it('returns the latest id when another build is deployed', () => {
    expect(newerBuildId({ id: 'b', timestamp: 1 }, 'a')).toBe('b')
  })

  it('returns null for the running build and for anything that is not a build', () => {
    expect(newerBuildId({ id: 'a', timestamp: 1 }, 'a')).toBeNull()
    // The single-page fallback answers a missing file with index.html.
    expect(newerBuildId('<!DOCTYPE html>', 'a')).toBeNull()
    expect(newerBuildId(null, 'a')).toBeNull()
    expect(newerBuildId({ id: '' }, 'a')).toBeNull()
    expect(newerBuildId({ id: 3 }, 'a')).toBeNull()
  })
})
