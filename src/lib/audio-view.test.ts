import { describe, expect, it } from 'vitest'
import { AUDIO_VIEW_STORAGE_KEY, DEFAULT_AUDIO_VIEW_PREFS, loadAudioViewPrefs, saveAudioViewPrefs } from './audio-view'
import { faderToVolume, formatVolumeDb, snapFaderPos, volumeToFader } from './audio-fader'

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

describe('audio view prefs (OL-111a)', () => {
  it('defaults to Simple with Listen = PFL', () => {
    expect(DEFAULT_AUDIO_VIEW_PREFS).toEqual({ view: 'simple', listen: 'pfl' })
    expect(loadAudioViewPrefs(memoryStorage())).toEqual(DEFAULT_AUDIO_VIEW_PREFS)
    expect(loadAudioViewPrefs(undefined)).toEqual(DEFAULT_AUDIO_VIEW_PREFS)
  })

  it('remembers the choice in this browser', () => {
    const storage = memoryStorage()
    saveAudioViewPrefs(storage, { view: 'full', listen: 'afl' })
    expect(loadAudioViewPrefs(storage)).toEqual({ view: 'full', listen: 'afl' })
  })

  it('falls back field by field on bad data', () => {
    expect(loadAudioViewPrefs(memoryStorage({ [AUDIO_VIEW_STORAGE_KEY]: '{"view":"full","listen":"x"}' }))).toEqual({ view: 'full', listen: 'pfl' })
    expect(loadAudioViewPrefs(memoryStorage({ [AUDIO_VIEW_STORAGE_KEY]: 'not json' }))).toEqual(DEFAULT_AUDIO_VIEW_PREFS)
    expect(loadAudioViewPrefs(memoryStorage({ [AUDIO_VIEW_STORAGE_KEY]: '[1]' }))).toEqual(DEFAULT_AUDIO_VIEW_PREFS)
  })
})

describe('audio fader taper (shared by both looks)', () => {
  it('maps the ends and unity as Classic does', () => {
    expect(faderToVolume(0)).toBe(0)
    expect(faderToVolume(1)).toBe(10)
    expect(faderToVolume(0.875)).toBeCloseTo(1)
    expect(volumeToFader(1)).toBeCloseTo(0.875)
    expect(volumeToFader(0.1)).toBeCloseTo(0.4375)
    expect(snapFaderPos(0.997)).toBe(1)
    expect(snapFaderPos(0.003)).toBe(0)
  })

  it('reads a level out in dB', () => {
    expect(formatVolumeDb(0)).toBe('-∞ dB')
    expect(formatVolumeDb(1)).toBe('0.0 dB')
    expect(formatVolumeDb(0.1)).toBe('-20.0 dB')
    expect(formatVolumeDb(10)).toBe('+20.0 dB')
  })
})
