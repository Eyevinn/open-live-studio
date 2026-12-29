import { beforeEach, describe, expect, it } from 'vitest'
import type { ApiAudioElement } from '@/lib/api'
import { useAudioStore } from './audio.store'

function el(elementId: string, mixerInput: string | null, label = elementId, track: number | null = 0, trackLabel: string | null = null): ApiAudioElement {
  return { id: elementId, blockId: 'mixer', elementId, label, mixerInput, track, trackLabel }
}

// Camera 1 brings two tracks (ch1, ch2), camera 2 one (ch3) (open-live#681).
const elements = [
  el('main', null, 'MAIN', null),
  el('ch1', 'video_in_0', 'Cam 1 · Program', 0, 'Program'),
  el('ch2', 'video_in_0', 'Cam 1 · Commentary', 1, 'Commentary'),
  el('ch3', 'video_in_1', 'Cam 2'),
]

beforeEach(() => {
  useAudioStore.setState({ elements: [], productionId: null, afv: {}, muted: {}, levels: {}, pendingAfvByMixerInput: {} })
})

describe('audio store AFV for multi-track sources (studio#286)', () => {
  it('AFV_STATE for a mixerInput switches every track of that source, and only those', () => {
    useAudioStore.getState().setElements(elements, 'p1')
    useAudioStore.getState().applyAfvByMixerInput('video_in_0', true)
    const { afv } = useAudioStore.getState()
    expect(afv).toMatchObject({ ch1: true, ch2: true, ch3: false })
  })

  it('a queued AFV state applies to every track once the strips load', () => {
    useAudioStore.setState({ productionId: 'p1' })
    useAudioStore.getState().applyAfvByMixerInput('video_in_0', true)
    expect(useAudioStore.getState().pendingAfvByMixerInput).toEqual({ video_in_0: true })
    useAudioStore.getState().setElements(elements, 'p1')
    const s = useAudioStore.getState()
    expect(s.afv).toMatchObject({ ch1: true, ch2: true, ch3: false })
    expect(s.pendingAfvByMixerInput).toEqual({})
  })

  it('toggling AFV on one track flips all tracks of the source together', () => {
    useAudioStore.getState().setElements(elements, 'p1')
    useAudioStore.getState().toggleAfv('ch2')
    expect(useAudioStore.getState().afv).toMatchObject({ ch1: true, ch2: true, ch3: false })
    useAudioStore.getState().toggleAfv('ch1')
    expect(useAudioStore.getState().afv).toMatchObject({ ch1: false, ch2: false, ch3: false })
  })

  it('a single-track source toggles alone, as before', () => {
    useAudioStore.getState().setElements(elements, 'p1')
    useAudioStore.getState().toggleAfv('ch3')
    expect(useAudioStore.getState().afv).toMatchObject({ ch1: false, ch2: false, ch3: true })
  })

  it('gain stays per track: a level on one track leaves the other alone', () => {
    useAudioStore.getState().setElements(elements, 'p1')
    useAudioStore.getState().applyLevel('ch1', 0.5)
    expect(useAudioStore.getState().levels).toMatchObject({ ch1: 0.5, ch2: 1.0 })
  })

  it('a label refresh matches tracks by elementId and never relabels a sibling by mixerInput', () => {
    useAudioStore.getState().setElements(elements, 'p1')
    useAudioStore.getState().applyElementLabels([
      el('ch2', 'video_in_0', 'Cam 1 · English', 1, 'English'),
      // An unknown elementId on a multi-track input must not hit ch1 or ch2.
      el('ch9', 'video_in_0', 'Cam 1 · Stray', 5, 'Stray'),
      // A single-strip input still gets the mixerInput fallback.
      el('ch7', 'video_in_1', 'Guest Anna', null),
    ], 'p1')
    const byId = Object.fromEntries(useAudioStore.getState().elements.map((e) => [e.elementId, e]))
    expect(byId.ch1!.label).toBe('Cam 1 · Program')
    expect(byId.ch2!.label).toBe('Cam 1 · English')
    expect(byId.ch2!.trackLabel).toBe('English')
    expect(byId.ch3!.label).toBe('Guest Anna')
  })
})

describe('audio store METER_DATA with decay (OL-126b, #377)', () => {
  beforeEach(() => { useAudioStore.setState({ meters: {} }) })

  it('stores decay when it is sent', () => {
    useAudioStore.getState().applyMeter('ch1', [-20, -30], [-25, -35], [-8, -12])
    expect(useAudioStore.getState().meters['ch1']).toMatchObject({ peak: [-20, -30], rms: [-25, -35], decay: [-8, -12] })
  })

  it('without decay, keeps none (not the last one) and keeps the loudness', () => {
    useAudioStore.getState().applyMeter('main', [-20], [-25], [-8])
    useAudioStore.getState().applyLoudness('main', -23, -22, -24, [0.5])
    useAudioStore.getState().applyMeter('main', [-21], [-26])
    const m = useAudioStore.getState().meters['main']!
    expect(m.decay).toBeUndefined()
    expect(m.peak).toEqual([-21])
    expect(m.lufs_m).toBe(-23)
  })
})
