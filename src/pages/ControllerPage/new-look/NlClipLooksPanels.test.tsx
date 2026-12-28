// @vitest-environment jsdom
/**
 * New-look Clips and Looks panels (OL-113, #316): every Classic function,
 * through the same controller commands, with labelled controls.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useProductionStore } from '@/store/production.store'
import { NlClipPanel } from './NlClipPanel'
import { NlLooksPanel } from './NlLooksPanel'

const initial = useProductionStore.getState()

beforeEach(() => {
  useProductionStore.setState({ clipStates: {}, pgmInput: null, pvwInput: null, inputEffects: {}, masterEffect: { type: 'none' }, fxAvailable: true })
})

afterEach(() => {
  cleanup()
  useProductionStore.setState(initial, true)
  vi.useRealTimers()
})

const library = [{ id: 'c1', name: 'Intro' }, { id: 'c2', name: 'Outro' }]
const clips = [{ mixerInput: 'video_in_3', name: 'Clip 1' }]

describe('NlClipPanel', () => {
  it('chooses, cues, plays, pauses, stops and positions a clip with the same commands as Classic', () => {
    const send = vi.fn()
    render(<NlClipPanel clips={clips} library={library} send={send} onHide={() => {}} />)

    expect(screen.getByRole('button', { name: 'Play' })).toHaveProperty('disabled', true)
    expect(screen.getByRole('button', { name: 'Cue' })).toHaveProperty('disabled', true)

    fireEvent.change(screen.getByLabelText('Clip for Clip 1'), { target: { value: 'c2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cue' }))
    expect(send).toHaveBeenLastCalledWith({ type: 'CLIP_CUE', mixerInput: 'video_in_3', clipId: 'c2' })

    act(() => { useProductionStore.getState().applyClipState({ mixerInput: 'video_in_3', state: 'cued', clipId: 'c2', positionMs: 0, durationMs: 60_000 }) })
    expect(screen.getByText('Cued')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    expect(send).toHaveBeenLastCalledWith({ type: 'CLIP_PLAY', mixerInput: 'video_in_3' })

    act(() => { useProductionStore.getState().applyClipState({ mixerInput: 'video_in_3', state: 'playing', clipId: 'c2', positionMs: 5_000, durationMs: 60_000 }) })
    expect(screen.getByLabelText('Clip for Clip 1')).toHaveProperty('disabled', true)
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
    expect(send).toHaveBeenLastCalledWith({ type: 'CLIP_PAUSE', mixerInput: 'video_in_3' })
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    expect(send).toHaveBeenLastCalledWith({ type: 'CLIP_STOP', mixerInput: 'video_in_3' })

    const position = screen.getByLabelText('Position of Outro')
    fireEvent.change(position, { target: { value: '30000' } })
    fireEvent.pointerUp(position)
    expect(send).toHaveBeenLastCalledWith({ type: 'CLIP_SEEK', mixerInput: 'video_in_3', positionMs: 30_000 })
    expect(screen.getByText('0:05 / 1:00')).toBeTruthy()
  })

  it('marks a clip on air in red text and in preview in green text, not by colour alone', () => {
    useProductionStore.setState({ pgmInput: 'video_in_3' })
    const { rerender } = render(<NlClipPanel clips={clips} library={library} send={() => {}} onHide={() => {}} />)
    expect(screen.getByText('On air').getAttribute('data-state')).toBe('onAir')
    act(() => { useProductionStore.setState({ pgmInput: null, pvwInput: 'video_in_3' }) })
    rerender(<NlClipPanel clips={clips} library={library} send={() => {}} onHide={() => {}} />)
    expect(screen.getByText('Preview').getAttribute('data-state')).toBe('next')
  })

  it('adds a new clip from the panel, and hides', () => {
    const onHide = vi.fn()
    render(<NlClipPanel clips={[]} library={[]} send={() => {}} onHide={onHide} />)
    expect(screen.getByText('No clip slots')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'New clip' }))
    // NewClipDialog (shared with Classic) is open.
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Hide the Clips panel' }))
    expect(onHide).toHaveBeenCalled()
  })

  it('stacks slots in a narrow panel and uses columns in a wide one', () => {
    const { container } = render(<NlClipPanel clips={clips} library={library} send={() => {}} onHide={() => {}} />)
    expect(container.querySelector('section')?.className).toContain('@container')
    expect(container.querySelector('.grid')?.className).toMatch(/grid-cols-1 .*@\[520px\]:grid-cols-2/)
  })
})

describe('NlLooksPanel', () => {
  const sources = [{ mixerInput: 'video_in_0', name: 'Cam 1' }]

  it('sets an effect and its settings with SET_EFFECT, per source and for the program', () => {
    vi.useFakeTimers()
    const send = vi.fn()
    render(<NlLooksPanel sources={sources} send={send} onHide={() => {}} />)

    fireEvent.change(screen.getByLabelText('Effect for Cam 1'), { target: { value: 'blur' } })
    expect(send).toHaveBeenLastCalledWith({ type: 'SET_EFFECT', target: { input: 0 }, effect: { type: 'blur', radius: 6 } })

    act(() => { useProductionStore.setState({ inputEffects: { 0: { type: 'blur', radius: 6 } } }) })
    const radius = screen.getByLabelText('Radius')
    fireEvent.change(radius, { target: { value: '12' } })
    expect(send).toHaveBeenLastCalledWith({ type: 'SET_EFFECT', target: { input: 0 }, effect: { type: 'blur', radius: 12 } })

    fireEvent.click(screen.getByRole('button', { name: 'Hide settings for Cam 1' }))
    expect(screen.queryByLabelText('Radius')).toBeNull()

    fireEvent.change(screen.getByLabelText('Effect for Program (master)'), { target: { value: 'chroma_key' } })
    expect(send).toHaveBeenLastCalledWith({ type: 'SET_EFFECT', target: 'master', effect: expect.objectContaining({ type: 'chroma_key' }) })
  })

  it('offers every Classic effect and every setting, with labels', () => {
    useProductionStore.setState({ inputEffects: { 0: { type: 'color_correct', brightness: 0, contrast: 1, saturation: 1, hue: 0, gamma: 1, temperature: 0, tint: 0 } } })
    render(<NlLooksPanel sources={sources} send={() => {}} onHide={() => {}} />)
    const select = screen.getByLabelText('Effect for Cam 1') as HTMLSelectElement
    expect(select.options).toHaveLength(16)
    fireEvent.click(screen.getByRole('button', { name: 'Show settings for Cam 1' }))
    const card = screen.getByRole('group', { name: 'Look for Cam 1' })
    for (const label of ['Brightness', 'Contrast', 'Saturation', 'Hue', 'Gamma', 'Temperature', 'Tint']) {
      expect(within(card).getByLabelText(label)).toBeTruthy()
    }
  })

  it('says when there is no GPU node', () => {
    useProductionStore.setState({ fxAvailable: false })
    render(<NlLooksPanel sources={sources} send={() => {}} onHide={() => {}} />)
    expect(screen.getByText(/need a GPU node/)).toBeTruthy()
  })
})
