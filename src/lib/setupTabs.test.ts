import { describe, expect, it } from 'vitest'
import { legacyTabRedirect } from './setupTabs'

describe('legacyTabRedirect (OL-83 §8.2: the TAMS tab is gone)', () => {
  it('rewrites ?tab=tams to tab=storage', () => {
    expect(legacyTabRedirect(new URLSearchParams('tab=tams'))?.toString()).toBe('tab=storage')
  })

  it('keeps edit (and any other parameter) when rewriting', () => {
    const next = legacyTabRedirect(new URLSearchParams('tab=tams&edit=stconn-1'))
    expect(next?.get('tab')).toBe('storage')
    expect(next?.get('edit')).toBe('stconn-1')
    expect(next?.toString()).toBe('tab=storage&edit=stconn-1')
  })

  it('leaves every other tab, and no tab, alone', () => {
    expect(legacyTabRedirect(new URLSearchParams('tab=storage&edit=stconn-1'))).toBeNull()
    expect(legacyTabRedirect(new URLSearchParams('tab=outputs'))).toBeNull()
    expect(legacyTabRedirect(new URLSearchParams(''))).toBeNull()
  })

  it('does not change the params it was given', () => {
    const params = new URLSearchParams('tab=tams&edit=x')
    legacyTabRedirect(params)
    expect(params.toString()).toBe('tab=tams&edit=x')
  })
})
