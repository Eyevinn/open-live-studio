import { describe, expect, it } from 'vitest'
import { AUDIO_VIEW_STORAGE_KEY, DEFAULT_AUDIO_VIEW_PREFS, loadAudioViewPrefs, saveAudioViewPrefs, viewFor, withView } from './audio-view'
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

describe('audio view prefs (OL-111a, OL-111c)', () => {
  it('defaults to Simple, Full in the Audio layout, Listen = PFL and nothing hidden', () => {
    expect(DEFAULT_AUDIO_VIEW_PREFS).toEqual({
      view: 'simple', audioLayoutView: 'full', listen: 'pfl', hidden: { mon: false, groups: false, channels: false },
    })
    expect(loadAudioViewPrefs(memoryStorage())).toEqual(DEFAULT_AUDIO_VIEW_PREFS)
    expect(loadAudioViewPrefs(undefined)).toEqual(DEFAULT_AUDIO_VIEW_PREFS)
  })

  it('remembers the choice in this browser', () => {
    const storage = memoryStorage()
    const prefs = { view: 'full', audioLayoutView: 'simple', listen: 'afl', hidden: { mon: true, groups: false, channels: true } } as const
    saveAudioViewPrefs(storage, prefs)
    expect(loadAudioViewPrefs(storage)).toEqual(prefs)
  })

  it('falls back field by field on bad data', () => {
    expect(loadAudioViewPrefs(memoryStorage({ [AUDIO_VIEW_STORAGE_KEY]: '{"view":"full","listen":"x","hidden":{"mon":1,"groups":true}}' })))
      .toEqual({ view: 'full', audioLayoutView: 'full', listen: 'pfl', hidden: { mon: false, groups: true, channels: false } })
    expect(loadAudioViewPrefs(memoryStorage({ [AUDIO_VIEW_STORAGE_KEY]: 'not json' }))).toEqual(DEFAULT_AUDIO_VIEW_PREFS)
    expect(loadAudioViewPrefs(memoryStorage({ [AUDIO_VIEW_STORAGE_KEY]: '[1]' }))).toEqual(DEFAULT_AUDIO_VIEW_PREFS)
  })

  it('keeps a choice saved before OL-111c (view and listen only)', () => {
    expect(loadAudioViewPrefs(memoryStorage({ [AUDIO_VIEW_STORAGE_KEY]: '{"view":"full","listen":"afl"}' })))
      .toEqual({ ...DEFAULT_AUDIO_VIEW_PREFS, view: 'full', listen: 'afl' })
  })

  it('the Audio layout starts in Full, the others in Simple, and each remembers its own choice', () => {
    const prefs = DEFAULT_AUDIO_VIEW_PREFS
    expect(viewFor(prefs, true)).toBe('full')
    expect(viewFor(prefs, false)).toBe('simple')
    const inAudio = withView(prefs, true, 'simple')
    expect(viewFor(inAudio, true)).toBe('simple')
    expect(viewFor(inAudio, false)).toBe('simple')
    const elsewhere = withView(prefs, false, 'full')
    expect(viewFor(elsewhere, false)).toBe('full')
    expect(viewFor(elsewhere, true)).toBe('full')
    expect(viewFor(withView(elsewhere, true, 'simple'), false)).toBe('full')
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
