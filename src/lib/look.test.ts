import { describe, expect, it } from 'vitest'
import {
  applyLook,
  DEFAULT_LOOK,
  initLook,
  LOOK_ATTRIBUTE,
  LOOK_STORAGE_KEY,
  LOOK_TOGGLE_VISIBLE,
  lookFromSearch,
  parseLook,
  readStoredLook,
  resolveLook,
  writeStoredLook,
} from './look'

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v) },
  }
}

const throwingStorage = {
  getItem: (): string | null => { throw new Error('blocked') },
  setItem: (): void => { throw new Error('blocked') },
}

function fakeRoot() {
  const attrs = new Map<string, string>()
  return {
    attrs,
    setAttribute: (k: string, v: string) => { attrs.set(k, v) },
    removeAttribute: (k: string) => { attrs.delete(k) },
  }
}

describe('parseLook / lookFromSearch', () => {
  it('accepts only the two looks', () => {
    expect(parseLook('new')).toBe('new')
    expect(parseLook('classic')).toBe('classic')
    expect(parseLook('NEW')).toBeNull()
    expect(parseLook('')).toBeNull()
    expect(parseLook(null)).toBeNull()
  })

  it('reads ?look= from a query string', () => {
    expect(lookFromSearch('?look=new')).toBe('new')
    expect(lookFromSearch('?production=abc&look=classic')).toBe('classic')
    expect(lookFromSearch('?look=dark')).toBeNull()
    expect(lookFromSearch('')).toBeNull()
  })
})

describe('resolveLook', () => {
  it('is Classic with no saved choice and no URL parameter', () => {
    expect(DEFAULT_LOOK).toBe('classic')
    expect(resolveLook('', memoryStorage())).toBe('classic')
    expect(resolveLook('', undefined)).toBe('classic')
  })

  it('uses the saved choice', () => {
    expect(resolveLook('', memoryStorage({ [LOOK_STORAGE_KEY]: 'new' }))).toBe('new')
  })

  it('lets the URL beat the saved choice', () => {
    expect(resolveLook('?look=classic', memoryStorage({ [LOOK_STORAGE_KEY]: 'new' }))).toBe('classic')
    expect(resolveLook('?look=new', memoryStorage({ [LOOK_STORAGE_KEY]: 'classic' }))).toBe('new')
  })

  it('ignores an unknown saved value', () => {
    expect(resolveLook('', memoryStorage({ [LOOK_STORAGE_KEY]: 'purple' }))).toBe('classic')
  })

  it('falls back to Classic when storage throws', () => {
    expect(readStoredLook(throwingStorage)).toBeNull()
    expect(resolveLook('', throwingStorage)).toBe('classic')
    expect(() => writeStoredLook(throwingStorage, 'new')).not.toThrow()
  })
})

describe('applyLook', () => {
  it('sets data-look="new" only for the new look and removes it for Classic', () => {
    const root = fakeRoot()
    applyLook(root, 'new')
    expect(root.attrs.get(LOOK_ATTRIBUTE)).toBe('new')
    applyLook(root, 'classic')
    expect(root.attrs.has(LOOK_ATTRIBUTE)).toBe(false)
  })
})

describe('initLook', () => {
  it('leaves the document untouched and saves nothing by default', () => {
    const storage = memoryStorage()
    const root = fakeRoot()
    expect(initLook({ search: '', storage, root })).toBe('classic')
    expect(root.attrs.size).toBe(0)
    expect(storage.data.size).toBe(0)
  })

  it('turns the new look on with ?look=new and keeps it after a reload', () => {
    const storage = memoryStorage()
    expect(initLook({ search: '?look=new', storage, root: fakeRoot() })).toBe('new')
    expect(storage.data.get(LOOK_STORAGE_KEY)).toBe('new')

    // Reload without the parameter.
    const root = fakeRoot()
    expect(initLook({ search: '', storage, root })).toBe('new')
    expect(root.attrs.get(LOOK_ATTRIBUTE)).toBe('new')
  })

  it('brings Classic back with ?look=classic and keeps it after a reload', () => {
    const storage = memoryStorage({ [LOOK_STORAGE_KEY]: 'new' })
    expect(initLook({ search: '?look=classic', storage, root: fakeRoot() })).toBe('classic')
    const root = fakeRoot()
    expect(initLook({ search: '', storage, root })).toBe('classic')
    expect(root.attrs.has(LOOK_ATTRIBUTE)).toBe(false)
  })

  it('gives two browsers on the same production their own look', () => {
    const a = memoryStorage()
    const b = memoryStorage()
    expect(initLook({ search: '?production=p1&look=new', storage: a, root: fakeRoot() })).toBe('new')
    expect(initLook({ search: '?production=p1', storage: b, root: fakeRoot() })).toBe('classic')
  })
})

describe('the look button', () => {
  it('is shown since OL-118b (#372), with Classic still the default', () => {
    expect(LOOK_TOGGLE_VISIBLE).toBe(true)
    expect(DEFAULT_LOOK).toBe('classic')
    const storage = memoryStorage()
    const root = fakeRoot()
    expect(initLook({ search: '', storage, root })).toBe('classic')
    expect(root.attrs.has(LOOK_ATTRIBUTE)).toBe(false)
  })
})
