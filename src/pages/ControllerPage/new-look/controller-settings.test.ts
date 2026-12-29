// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { TRANSITION_TYPES } from '../TransitionPanel'
import {
  CONTROLLER_SETTINGS_KEY,
  DEFAULT_FAVOURITES,
  TRANSITION_GROUPS,
  TRANSITION_NAMES,
  formatDuration,
  loadControllerSettings,
  normaliseFavourites,
  parseCustomDuration,
  parseDelay,
  saveControllerSettings,
  transitionLabel,
} from './controller-settings'

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial))
  return {
    get length() { return data.size },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => { data.delete(k) },
    setItem: (k, v) => { data.set(k, v) },
  }
}

describe('transition groups', () => {
  it('offer every type Classic offers, each once', () => {
    const grouped = TRANSITION_GROUPS.flatMap((g) => g.types)
    expect([...grouped].sort()).toEqual([...TRANSITION_TYPES].sort())
    expect(new Set(grouped).size).toBe(grouped.length)
  })

  it('are fades, wipes, slides and pushes, and effects', () => {
    expect(TRANSITION_GROUPS.map((g) => g.label)).toEqual(['Fades', 'Wipes', 'Slides and pushes', 'Effects'])
  })

  it('name every type in sentence case', () => {
    for (const t of TRANSITION_TYPES) expect(TRANSITION_NAMES[t]).toMatch(/^[A-Z][a-zA-Z ]*$/)
  })
})

describe('transition button text', () => {
  it('says the type and the duration', () => {
    expect(transitionLabel('fade', 1000)).toBe('Fade 1 s')
    expect(transitionLabel('dip_to_black', 500)).toBe('Dip to black 0.5 s')
    expect(transitionLabel('clock_wipe', 1250)).toBe('Clock wipe 1.25 s')
    expect(formatDuration(100)).toBe('0.1 s')
    expect(formatDuration(10000)).toBe('10 s')
  })
})

describe('parseCustomDuration', () => {
  it('accepts whole ms from 100 to 10,000, as Classic', () => {
    expect(parseCustomDuration('100')).toBe(100)
    expect(parseCustomDuration(' 1500 ')).toBe(1500)
    expect(parseCustomDuration('10000')).toBe(10000)
    expect(parseCustomDuration('99')).toBeNull()
    expect(parseCustomDuration('10001')).toBeNull()
    expect(parseCustomDuration('1.5')).toBeNull()
    expect(parseCustomDuration('abc')).toBeNull()
    expect(parseCustomDuration('')).toBeNull()
  })
})

describe('parseDelay', () => {
  it('accepts whole ms from 0 to 60,000, what the server accepts', () => {
    expect(parseDelay('0')).toBe(0)
    expect(parseDelay('')).toBe(0)
    expect(parseDelay('40')).toBe(40)
    expect(parseDelay('60000')).toBe(60000)
    expect(parseDelay('60001')).toBeNull()
    expect(parseDelay('-5')).toBeNull()
    expect(parseDelay('12.5')).toBeNull()
  })
})

describe('controller settings', () => {
  it('default to no PGM row, Fade, Dip to black and Wipe left, and the hold on', () => {
    expect(loadControllerSettings(memoryStorage())).toEqual({ showPgmRow: false, favourites: ['fade', 'dip_to_black', 'wipe_left'], ftbHold: true })
    expect(loadControllerSettings(undefined).favourites).toEqual(DEFAULT_FAVOURITES)
  })

  it('are saved and read back', () => {
    const storage = memoryStorage()
    saveControllerSettings(storage, { showPgmRow: true, favourites: ['spin', 'fade', 'melt'], ftbHold: false })
    expect(loadControllerSettings(storage)).toEqual({ showPgmRow: true, favourites: ['spin', 'fade', 'melt'], ftbHold: false })
  })

  it('fall back to the defaults on a malformed value', () => {
    expect(loadControllerSettings(memoryStorage({ [CONTROLLER_SETTINGS_KEY]: '{not json' })).showPgmRow).toBe(false)
    expect(loadControllerSettings(memoryStorage({ [CONTROLLER_SETTINGS_KEY]: '[1]' })).ftbHold).toBe(true)
  })

  it('always keep three different, known favourites', () => {
    expect(normaliseFavourites(['spin', 'spin', 'nope'])).toEqual(['spin', 'fade', 'dip_to_black'])
    expect(normaliseFavourites('fade')).toEqual(['fade', 'dip_to_black', 'wipe_left'])
    expect(normaliseFavourites(['a', 'b', 'c', 'melt', 'spin', 'ripple', 'fade'])).toEqual(['melt', 'spin', 'ripple'])
  })
})
