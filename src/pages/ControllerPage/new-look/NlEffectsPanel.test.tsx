// @vitest-environment jsdom
/**
 * New-look effects view (OL-112, #315): tabs per effect, the EQ curve with
 * draggable and keyboard-movable points, Hide/Show curve remembered, changes
 * from another window, and (through NlAudioPanel) opening inside the panel
 * with the other faders still usable.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ProcSetMessage } from '@/lib/audio-processing'
import { ProcSetCoalescer } from '@/lib/audio-proc-sender'
import { FX_CURVE_STORAGE_KEY } from '@/lib/audio-view'
import { freqToRatio } from '@/lib/audio-curves'
import type { ApiAudioElement } from '@/lib/api'
import { useAudioProcessingStore } from '@/store/audioProcessing.store'
import { useAudioStore } from '@/store/audio.store'
import { useLookStore } from '@/store/look.store'

const getProcessing = vi.fn()
vi.mock('@/lib/api', () => ({ audioApi: { getProcessing: (...a: unknown[]) => getProcessing(...a) } }))
vi.mock('@/lib/sat', () => ({ getApiToken: () => Promise.resolve(undefined), wsAuthProtocols: () => undefined }))

const { NlEffectsPanel } = await import('./NlEffectsPanel')
const { NlAudioPanel } = await import('./NlAudioPanel')

const CHANNELS = [
  { elementId: 'main', label: 'Main' },
  { elementId: 'ch1', label: 'Cam 1' },
  { elementId: 'ch2', label: 'Cam 2' },
]

let sent: ProcSetMessage[]
let coalescer: ProcSetCoalescer

function renderFx(elementId = 'ch1', label = 'Cam 1', onSwitch = vi.fn(), onClose = vi.fn()) {
  render(<NlEffectsPanel elementId={elementId} label={label} channels={CHANNELS} coalescer={coalescer} onSwitch={onSwitch} onClose={onClose} />)
  return { onSwitch, onClose }
}

const tab = (name: string | RegExp) => screen.getByRole('tab', { name })
const flush = () => act(() => { coalescer.dispose() })

beforeEach(() => {
  localStorage.clear()
  sent = []
  let n = 0
  coalescer = new ProcSetCoalescer({
    send: (m) => sent.push(m),
    makeCmdId: () => `c${++n}`,
    onSent: (cmdId, elementId, stage, params) => useAudioProcessingStore.getState().registerPending(cmdId, elementId, stage, params),
  })
  useAudioProcessingStore.getState().reset('p1')
  getProcessing.mockReset().mockResolvedValue({ element_id: 'ch1', processing: {} })
})
afterEach(() => { cleanup(); coalescer.dispose() })

describe('NlEffectsPanel — tabs', () => {
  it('a channel has Gain, High-pass, Gate, Compressor and EQ, in that order; Main has Compressor, EQ and Limiter', () => {
    renderFx()
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Gain', 'High-pass', 'Gate', 'Compressor', 'EQ'])
    expect(getProcessing).toHaveBeenCalledWith('p1', 'ch1')
    cleanup()
    renderFx('main', 'Main')
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Compressor', 'EQ', 'Limiter'])
    fireEvent.click(tab('Limiter'))
    expect(screen.getByText(/acts before the master fader/)).toBeTruthy()
  })

  it('marks the effects that are on, and one tab shows at a time', () => {
    renderFx()
    expect(tab('Compressor').getAttribute('aria-selected')).toBe('false')
    fireEvent.click(tab('Compressor'))
    expect(tab('Compressor').getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Compressor off' }))
    expect(sent.at(-1)).toEqual({ type: 'AUDIO_PROC_SET', elementId: 'ch1', stage: 'comp', params: { enabled: true }, cmdId: 'c1' })
    expect(tab('Compressor, on')).toBeTruthy()
    expect(screen.getByLabelText('Ratio')).toBeTruthy()
    expect(screen.queryByLabelText('Cutoff')).toBeNull()
  })

  it('arrow keys move between tabs', () => {
    renderFx()
    tab('Gain').focus()
    fireEvent.keyDown(tab('Gain'), { key: 'ArrowRight' })
    expect(tab('High-pass').getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(tab('High-pass'))
    fireEvent.keyDown(tab('High-pass'), { key: 'End' })
    expect(tab('EQ').getAttribute('aria-selected')).toBe('true')
  })

  it('keeps Classic\'s limits, notes and Reset', () => {
    renderFx()
    const gain = screen.getByRole('textbox', { name: 'Gain' }) as HTMLInputElement
    fireEvent.change(gain, { target: { value: '25' } })
    fireEvent.keyDown(gain, { key: 'Enter' })
    expect(screen.getByRole('alert').textContent).toMatch(/Must be -20 to 20 dB/)
    expect(sent).toHaveLength(0)
    fireEvent.change(gain, { target: { value: '6' } })
    fireEvent.keyDown(gain, { key: 'Enter' })
    expect(sent.at(-1)?.params).toEqual({ gain: 6 })

    fireEvent.click(tab('High-pass'))
    expect(screen.getByText('High-pass on/off applies on the next activation. The cutoff is live.')).toBeTruthy()
    flush()
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
    flush()
    expect(sent.at(-1)?.params).toEqual({ enabled: false, freq: 80 })
  })

  it('the number fields have the new style: no red or Classic grey, the warning colour for a wrong value (OL-137 part 4, #406)', () => {
    useLookStore.setState({ look: 'new' })
    try {
      renderFx()
      const gain = screen.getByRole('textbox', { name: 'Gain' }) as HTMLInputElement
      fireEvent.change(gain, { target: { value: '25' } })
      fireEvent.keyDown(gain, { key: 'Enter' })
      const alert = screen.getByRole('alert')
      expect(alert.textContent).toMatch(/Must be -20 to 20 dB — not sent/)
      expect(alert.className).toMatch(/--nl-warning/)
      expect(gain.className).toMatch(/--nl-warning/)
      expect(gain.className).toMatch(/focus-visible:outline-\[var\(--nl-accent\)\]/)
      const panelClasses = Array.from(document.querySelectorAll('[class]')).map((el) => el.getAttribute('class')).join(' ')
      expect(panelClasses).not.toMatch(/(?:^|\s)[\w:-]*(?:red|zinc|teal)-\d+/)
      expect(panelClasses).not.toMatch(/--nl-on-air/)
      expect(sent).toHaveLength(0)
    } finally {
      useLookStore.setState({ look: 'classic' })
    }
  })
})

describe('NlEffectsPanel — EQ curve', () => {
  function openEq() {
    renderFx()
    fireEvent.click(tab('EQ'))
    const point = (n: number) => screen.getByRole('slider', { name: new RegExp(`^EQ point ${n},`) })
    return { point }
  }

  it('draws a point per band at the band\'s frequency and gain', () => {
    const { point } = openEq()
    expect(screen.getByRole('img', { name: 'EQ curve' })).toBeTruthy()
    expect(point(1).getAttribute('aria-valuetext')).toBe('80 Hz, 0.0 dB')
    expect(point(4).getAttribute('aria-valuetext')).toBe('8000 Hz, 0.0 dB')
  })

  it('dragging a point sends the same values as the sliders and selects its band', () => {
    const { point } = openEq()
    const box = point(2).parentElement as HTMLElement
    box.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 200, right: 1000, bottom: 200, x: 0, y: 0, toJSON: () => ({}) })
    fireEvent.pointerDown(point(2), { pointerId: 1, clientX: 0, clientY: 0 })
    // 1 kHz across, a quarter down: +9 dB on the ±18 dB axis.
    fireEvent.pointerMove(point(2), { pointerId: 1, clientX: freqToRatio(1000) * 1000, clientY: 50 })
    expect(sent.at(-1)).toMatchObject({ stage: 'eq', params: { bands: [{ band: 2, freq: 1000, gain: 9 }] } })
    expect(point(2).getAttribute('aria-valuetext')).toBe('1000 Hz, +9.0 dB')
    const band = within(screen.getByRole('group', { name: 'Band 2, Low-Mid' }))
    expect((band.getByLabelText('Freq') as HTMLInputElement).value).toBe('1000')
    expect((band.getByLabelText('Gain') as HTMLInputElement).value).toBe('9.0')
    fireEvent.pointerUp(point(2), { pointerId: 1 })
    flush()
    const count = sent.length
    fireEvent.pointerMove(point(2), { pointerId: 1, clientX: 10, clientY: 10 })
    expect(sent).toHaveLength(count) // no longer dragging
  })

  it('the points move with the keyboard', () => {
    const { point } = openEq()
    point(1).focus()
    fireEvent.keyDown(point(1), { key: 'ArrowUp' })
    expect(sent.at(-1)?.params).toEqual({ bands: [{ band: 1, freq: 80, gain: 0.5 }] })
    flush()
    fireEvent.keyDown(point(1), { key: 'ArrowRight', shiftKey: true })
    flush()
    expect(sent.at(-1)?.params).toEqual({ bands: [{ band: 1, freq: 101, gain: 0.5 }] })
    expect(within(screen.getByRole('group', { name: 'Band 1, Low' })).getByLabelText('Freq')).toBeTruthy()
  })

  it('shows changes made in another window', () => {
    const { point } = openEq()
    act(() => {
      useAudioProcessingStore.getState().applyState({ elementId: 'ch1', stage: 'eq', params: { enabled: true, bands: [{ band: 3, gain: 6 }] }, applied: true })
    })
    expect(point(3).getAttribute('aria-valuetext')).toBe('2000 Hz, +6.0 dB')
    expect(tab('EQ, on')).toBeTruthy()
  })

  it('Hide curve is remembered after a reload', () => {
    openEq()
    fireEvent.click(screen.getByRole('button', { name: 'Hide curve' }))
    expect(screen.queryByRole('img', { name: 'EQ curve' })).toBeNull()
    expect(localStorage.getItem(FX_CURVE_STORAGE_KEY)).toBe('hidden')
    // The sliders stay.
    expect(within(screen.getByRole('group', { name: 'Band 1, Low' })).getByLabelText('Width (Q) slider')).toBeTruthy()
    cleanup()
    openEq()
    expect(screen.queryByRole('img', { name: 'EQ curve' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show curve' }))
    expect(screen.getByRole('img', { name: 'EQ curve' })).toBeTruthy()
    expect(localStorage.getItem(FX_CURVE_STORAGE_KEY)).toBe('shown')
  })

  it('the other effects have a curve too', () => {
    renderFx()
    expect(screen.getByRole('img', { name: 'Gain curve' })).toBeTruthy()
    for (const [name, img] of [['High-pass', 'High-pass curve'], ['Gate', 'Gate curve'], ['Compressor', 'Compressor curve']]) {
      fireEvent.click(tab(name!))
      expect(screen.getByRole('img', { name: img })).toBeTruthy()
    }
  })

  it('switches channel without closing, and Escape closes', () => {
    const { onSwitch, onClose } = renderFx()
    fireEvent.change(screen.getByRole('combobox', { name: 'Channel' }), { target: { value: 'ch2' } })
    expect(onSwitch).toHaveBeenCalledWith('ch2')
    fireEvent.keyDown(tab('Gain'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })
})

describe('NlAudioPanel — effects inside the panel', () => {
  const el = (elementId: string, label: string, mixerInput: string | null): ApiAudioElement =>
    ({ id: elementId, blockId: 'b', elementId, label, mixerInput })
  const audioInitial = useAudioStore.getState()

  beforeEach(() => {
    useAudioStore.setState(audioInitial, true)
    useAudioStore.getState().setElements([el('main', 'MAIN', null), el('ch1', 'Cam 1', 'video_in_0'), el('ch2', 'Cam 2', 'video_in_1')], 'p1')
  })
  afterEach(() => { vi.useRealTimers(); useAudioStore.setState(audioInitial, true) })

  it('opens beside the strips; another fader still works; the channel can be switched', () => {
    vi.useFakeTimers()
    const send = vi.fn()
    render(<NlAudioPanel send={send} numGroups={2} onHide={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Full' }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Cam 1' })).getByRole('button', { name: 'Cam 1 effects' }))
    const fx = screen.getByRole('region', { name: 'Effects: Cam 1' })
    expect(screen.queryByRole('dialog')).toBeNull()
    // Inside the audio panel, not a fixed overlay.
    expect(fx.closest('section')?.querySelector('h2')?.textContent).toBe('Audio')
    expect(fx.className).not.toMatch(/fixed/)

    fireEvent.change(screen.getByLabelText('Cam 2 fader'), { target: { value: '0' } })
    act(() => { vi.advanceTimersByTime(100) })
    expect(send).toHaveBeenLastCalledWith({ type: 'AUDIO_SET', elementId: 'ch2', property: 'volume', value: 0 })

    fireEvent.change(within(fx).getByRole('combobox', { name: 'Channel' }), { target: { value: 'main' } })
    const mainFx = screen.getByRole('region', { name: 'Effects: Main' })
    // Only the effects' tabs: the panel header also has the Main/AUX tabs (OL-111b).
    expect(within(mainFx).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Compressor', 'EQ', 'Limiter'])
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('region', { name: /^Effects:/ })).toBeNull()
  })
})
