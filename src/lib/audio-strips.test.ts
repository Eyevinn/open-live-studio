import { describe, expect, it } from 'vitest'
import type { ApiAudioElement } from './api'
import { groupAudioStrips, stripSourceName, stripTrackLabel } from './audio-strips'

function el(elementId: string, mixerInput: string | null, label: string, track: number | null = 0, trackLabel: string | null = null): ApiAudioElement {
  return { id: elementId, blockId: 'mixer', elementId, label, mixerInput, track, trackLabel }
}

// Shape of GET /api/v1/productions/{id}/audio for camera 1 with audioTracks
// [0, 2] (labels "Program" and none) and a single-track camera 2 (open-live#681 §9.3).
const payload: ApiAudioElement[] = [
  el('ch1', 'video_in_0', 'Cam 1 · Program', 0, 'Program'),
  el('ch2', 'video_in_0', 'Cam 1 · A3', 2, 'A3'),
  el('ch3', 'video_in_1', 'Cam 2', 0, null),
]

describe('groupAudioStrips (studio#286)', () => {
  it('groups the strips of one mixerInput, keyed by elementId, in backend order', () => {
    const groups = groupAudioStrips(payload)
    expect(groups.map((g) => g.key)).toEqual(['video_in_0', 'video_in_1'])
    expect(groups[0]!.strips.map((s) => s.elementId)).toEqual(['ch1', 'ch2'])
    expect(groups[0]!.multiTrack).toBe(true)
    expect(groups[0]!.sourceName).toBe('Cam 1')
  })

  it('leaves a single-track source as one bare strip with its label unchanged', () => {
    const cam2 = groupAudioStrips(payload)[1]!
    expect(cam2.multiTrack).toBe(false)
    expect(cam2.strips).toEqual([payload[2]])
    expect(cam2.sourceName).toBe('Cam 2')
  })

  it('keeps one source together even when the payload interleaves its tracks', () => {
    const interleaved = [payload[0]!, payload[2]!, payload[1]!]
    const groups = groupAudioStrips(interleaved)
    expect(groups.map((g) => g.strips.map((s) => s.elementId))).toEqual([['ch1', 'ch2'], ['ch3']])
  })

  it('never merges strips without a mixerInput', () => {
    const groups = groupAudioStrips([el('a', null, 'X', null), el('b', null, 'Y', null)])
    expect(groups.map((g) => g.key)).toEqual(['element:a', 'element:b'])
    expect(groups.every((g) => !g.multiTrack)).toBe(true)
  })

  it('works with an older backend that sends no track fields', () => {
    const legacy: ApiAudioElement[] = [
      { id: 'ch1', blockId: 'm', elementId: 'ch1', label: 'Cam 1', mixerInput: 'video_in_0' },
      { id: 'ch2', blockId: 'm', elementId: 'ch2', label: 'Cam 2', mixerInput: 'video_in_1' },
    ]
    const groups = groupAudioStrips(legacy)
    expect(groups.map((g) => [g.sourceName, g.multiTrack])).toEqual([['Cam 1', false], ['Cam 2', false]])
  })
})

describe('strip labels', () => {
  it('stripSourceName drops only the exact " · <trackLabel>" suffix', () => {
    expect(stripSourceName(payload[0]!)).toBe('Cam 1')
    expect(stripSourceName({ label: 'Cam · 1', trackLabel: null })).toBe('Cam · 1')
    expect(stripSourceName({ label: 'Cam 1 · Eng', trackLabel: 'Commentary' })).toBe('Cam 1 · Eng')
  })

  it('stripTrackLabel shows the track label, else A<track + 1>, else the full label', () => {
    expect(stripTrackLabel(payload[0]!)).toBe('Program')
    expect(stripTrackLabel({ label: 'Cam 1 · A3', track: 2, trackLabel: '' })).toBe('A3')
    expect(stripTrackLabel({ label: 'Cam 2', track: null, trackLabel: null })).toBe('Cam 2')
  })
})
