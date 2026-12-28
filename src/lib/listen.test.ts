import { describe, expect, it } from 'vitest'
import {
  listenAudio,
  listenChoiceFromValue,
  listenChoiceToValue,
  listenOptions,
  listenTrackLabel,
  listenVideoMuted,
} from './listen'

describe('listen (OL-110)', () => {
  it('names the tracks in bus order: Program, Monitor, then each AUX', () => {
    expect([0, 1, 2, 3, 9].map(listenTrackLabel)).toEqual(['Program', 'Monitor', 'AUX 1', 'AUX 2', 'AUX 8'])
  })

  it('offers Off first and one choice per track', () => {
    expect(listenOptions(4, 'off')).toEqual([
      { value: 'off', label: 'Off' },
      { value: '0', label: 'Program' },
      { value: '1', label: 'Monitor' },
      { value: '2', label: 'AUX 1' },
      { value: '3', label: 'AUX 2' },
    ])
  })

  it('offers Program before the stream has connected', () => {
    expect(listenOptions(0, 'off').map((o) => o.label)).toEqual(['Off', 'Program'])
  })

  it('keeps the current choice listed when a reconnect brings fewer tracks', () => {
    expect(listenOptions(1, 3).map((o) => o.label)).toEqual(['Off', 'Program', 'Monitor', 'AUX 1', 'AUX 2'])
  })

  it('round-trips select values', () => {
    for (const c of ['off', 0, 1, 7] as const) expect(listenChoiceFromValue(listenChoiceToValue(c))).toBe(c)
    expect(listenChoiceFromValue('nonsense')).toBe('off')
    expect(listenChoiceFromValue('-1')).toBe('off')
  })

  it('is off by default and maps a choice to audioOn plus the track', () => {
    expect(listenAudio('off')).toEqual({ audioOn: false, audioTrack: 0 })
    expect(listenAudio(1)).toEqual({ audioOn: true, audioTrack: 1 })
    expect(listenAudio(3)).toEqual({ audioOn: true, audioTrack: 3 })
  })

  it('keeps the video element muted unless it alone plays the chosen single track', () => {
    expect(listenVideoMuted('off', 1)).toBe(true)
    expect(listenVideoMuted(0, 4)).toBe(true) // AudioContext plays the chosen track
    expect(listenVideoMuted(2, 4)).toBe(true)
    expect(listenVideoMuted(0, 1)).toBe(false) // the one track is the program
    expect(listenVideoMuted(0, 0)).toBe(false)
    expect(listenVideoMuted(1, 1)).toBe(true) // stale choice: do not play the wrong sound
  })
})
