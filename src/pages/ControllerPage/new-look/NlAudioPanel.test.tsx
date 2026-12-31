// @vitest-environment jsdom
/**
 * New-look audio panel (OL-111a, #337): the shared channel strip, Simple and
 * Full, the "heard in the program" red dot, "Group N off/low", and the Listen
 * setting — through the same store and commands as Classic.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { useAudioStore } from '@/store/audio.store'
import { useProductionStore } from '@/store/production.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { AUDIO_VIEW_STORAGE_KEY } from '@/lib/audio-view'
import { useControllerWs } from '@/hooks/useControllerWs'
import type { ApiAudioElement } from '@/lib/api'
import { FADER_CAP_LEFT_PX, FADER_CAP_WIDTH_PX, FADER_COLUMN_WIDTH_PX, FADER_TICKS, FADER_WIDTH_PX, faderMarkTop } from '@/lib/audio-fader'
import { MAIN_LOUDNESS_WIDTH, STRIP_MIN_WIDTH } from '@/lib/audio-strip-layout'
import { NlAudioPanel } from './NlAudioPanel'
import { AudioPanel } from '../AudioPanel'

vi.mock('@/lib/sat', () => ({
  getApiToken: () => Promise.resolve(undefined),
  wsAuthProtocols: () => undefined,
}))

const PID = 'prod-1'
const el = (elementId: string, label: string, mixerInput: string | null, extra: Partial<ApiAudioElement> = {}): ApiAudioElement =>
  ({ id: elementId, blockId: 'b', elementId, label, mixerInput, ...extra })

const ELEMENTS: ApiAudioElement[] = [
  el('main', 'MAIN', null),
  el('ch1', 'Cam 1', 'video_in_0'),
  el('ch2', 'Cam 2', 'video_in_1'),
]

const audioInitial = useAudioStore.getState()
const productionInitial = useProductionStore.getState()

beforeEach(() => {
  localStorage.clear()
  useAudioStore.setState(audioInitial, true)
  useAudioStore.getState().setElements(ELEMENTS, PID)
  useProductionStore.setState({ pgmInput: null, pvwInput: null })
})

afterEach(() => {
  cleanup()
  useAudioStore.setState(audioInitial, true)
  useProductionStore.setState(productionInitial, true)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const strip = (name: string) => screen.getByRole('group', { name })
const heard = (name: string) => strip(name).getAttribute('data-heard') === 'true'

function renderPanel(props: Partial<Parameters<typeof NlAudioPanel>[0]> = {}) {
  const send = vi.fn()
  render(<NlAudioPanel send={send} numGroups={2} onHide={() => {}} {...props} />)
  return send
}

describe('NlAudioPanel — strips and views', () => {
  it('starts in Simple: Listen, On and AFV on a channel, and a meter, fader and peak on every strip', () => {
    renderPanel()
    expect(screen.getByRole('button', { name: 'Simple' }).getAttribute('aria-pressed')).toBe('true')
    const cam = within(strip('Cam 1'))
    expect(cam.getByRole('button', { name: 'Listen' })).toBeTruthy()
    expect(cam.getByRole('button', { name: 'On' }).getAttribute('aria-pressed')).toBe('true')
    expect(cam.getByRole('button', { name: 'AFV' })).toBeTruthy()
    expect(cam.queryByRole('button', { name: 'PFL' })).toBeNull()
    expect(cam.getByLabelText('Cam 1 fader').getAttribute('aria-valuetext')).toBe('0.0 dB')
    expect(cam.getByTitle('Peak level in dB').textContent).toBe('−∞')
    for (const name of ['Main', 'MON', 'Group 1', 'Group 2']) expect(within(strip(name)).getByRole('slider')).toBeTruthy()
  })

  it('Full shows PFL, AFL, effects, groups, On and AFV, and the choice is remembered', () => {
    renderPanel()
    fireEvent.click(screen.getByRole('button', { name: 'Full' }))
    const cam = within(strip('Cam 1'))
    for (const name of ['PFL', 'AFL', 'Cam 1 effects', 'Group 1', 'Group 2', 'On', 'AFV']) {
      expect(cam.getByRole('button', { name })).toBeTruthy()
    }
    expect(cam.queryByRole('button', { name: 'Listen' })).toBeNull()
    expect(JSON.parse(localStorage.getItem(AUDIO_VIEW_STORAGE_KEY)!)).toMatchObject({ view: 'full' })
    cleanup()
    renderPanel()
    expect(screen.getByRole('button', { name: 'Full' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('with more than two groups, one button opens the choice', () => {
    const send = renderPanel({ numGroups: 4 })
    fireEvent.click(screen.getByRole('button', { name: 'Full' }))
    const cam = within(strip('Cam 1'))
    expect(cam.queryByRole('button', { name: 'Group 1' })).toBeNull()
    fireEvent.click(cam.getByRole('button', { name: 'Cam 1 groups' }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Groups for Cam 1' })).getByRole('button', { name: 'Group 3' }))
    expect(send).toHaveBeenLastCalledWith({ type: 'GRP_SEND_SET', elementId: 'ch1', grpBus: 3, level: 1, enabled: true })
    expect(cam.getByRole('button', { name: 'Cam 1 groups: 3' }).textContent).toBe('G3')
  })

  it('in Simple, a click on the name opens its effects and its groups', () => {
    const send = renderPanel()
    fireEvent.click(screen.getByRole('button', { name: 'Cam 1: effects and groups' }))
    // OL-112: the effects open inside the panel, not as a dialog over the screen.
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('region', { name: 'Effects: Cam 1' })).toBeTruthy()
    const details = within(screen.getByRole('region', { name: 'Cam 1: effects and groups' }))
    fireEvent.click(details.getByRole('button', { name: 'Group 1' }))
    expect(send).toHaveBeenLastCalledWith({ type: 'GRP_SEND_SET', elementId: 'ch1', grpBus: 1, level: 1, enabled: true })
    fireEvent.click(details.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('region', { name: 'Effects: Cam 1' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Cam 1: effects and groups' })).toBeNull()
  })

  it('keeps the tracks of one source together under its name', () => {
    useAudioStore.getState().setElements([
      ...ELEMENTS,
      el('ch3', 'Venue · Mics', 'video_in_2', { track: 0, trackLabel: 'Mics' }),
      el('ch4', 'Venue · Band', 'video_in_2', { track: 1, trackLabel: 'Band' }),
    ], PID)
    renderPanel()
    const venue = within(screen.getByRole('group', { name: 'Venue audio tracks' }))
    expect(venue.getByRole('group', { name: 'Venue · Mics' })).toBeTruthy()
    expect(venue.getByRole('group', { name: 'Venue · Band' })).toBeTruthy()
    expect(venue.getByText('Mics')).toBeTruthy()
  })
})

describe('NlAudioPanel — commands (same as Classic)', () => {
  it('On, AFV and the fader send the same messages as Classic', () => {
    vi.useFakeTimers()
    const send = renderPanel()
    const cam = within(strip('Cam 1'))
    fireEvent.click(cam.getByRole('button', { name: 'On' }))
    expect(send).toHaveBeenLastCalledWith({ type: 'AUDIO_SET', elementId: 'ch1', property: 'mute', value: true })
    fireEvent.click(cam.getByRole('button', { name: 'AFV' }))
    expect(send).toHaveBeenLastCalledWith({ type: 'AFV_SET', mixerInput: 'video_in_0', enabled: true })
    fireEvent.change(cam.getByLabelText('Cam 1 fader'), { target: { value: '0' } })
    act(() => { vi.advanceTimersByTime(100) })
    expect(send).toHaveBeenLastCalledWith({ type: 'AUDIO_SET', elementId: 'ch1', property: 'volume', value: 0 })
    expect(cam.getByLabelText('Cam 1 fader').getAttribute('aria-valuetext')).toBe('-∞ dB')
  })

  it('group and Main On send GRP_MASTER_SET and AUDIO_SET for main', () => {
    const send = renderPanel()
    fireEvent.click(within(strip('Group 1')).getByRole('button', { name: 'On' }))
    expect(send).toHaveBeenLastCalledWith({ type: 'GRP_MASTER_SET', grpBus: 1, volume: 1, muted: true })
    fireEvent.click(within(strip('Main')).getByRole('button', { name: 'On' }))
    expect(send).toHaveBeenLastCalledWith({ type: 'AUDIO_SET', elementId: 'main', property: 'mute', value: true })
  })

  it('Listen in Simple sends the same command as PFL in Full (the default)', () => {
    const send = renderPanel()
    fireEvent.click(within(strip('Cam 1')).getByRole('button', { name: 'Listen' }))
    const listenCall = send.mock.lastCall
    expect(listenCall).toEqual([{ type: 'PFL_SET', elementId: 'ch1', enabled: true, volume: 1 }])
    expect(within(strip('Cam 1')).getByRole('button', { name: 'Listen' }).getAttribute('aria-pressed')).toBe('true')
    // Stop listening, then do the same from Full.
    fireEvent.click(within(strip('Cam 1')).getByRole('button', { name: 'Listen' }))
    expect(send).toHaveBeenLastCalledWith({ type: 'PFL_SET', elementId: 'ch1', enabled: false, volume: 1 })
    fireEvent.click(screen.getByRole('button', { name: 'Full' }))
    fireEvent.click(within(strip('Cam 1')).getByRole('button', { name: 'PFL' }))
    expect(send.mock.lastCall).toEqual(listenCall)
  })

  it('Listen sends AFL when the setting says after the fader', () => {
    const send = renderPanel()
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Listen in Simple' })).getByRole('button', { name: 'After fader' }))
    expect(JSON.parse(localStorage.getItem(AUDIO_VIEW_STORAGE_KEY)!)).toMatchObject({ listen: 'afl' })
    fireEvent.click(within(strip('Cam 1')).getByRole('button', { name: 'Listen' }))
    expect(send).toHaveBeenLastCalledWith({ type: 'AFL_SET', elementId: 'ch1', enabled: true })
  })

  it('AFV fade times are set in Settings and sent as Classic sends them', () => {
    useProductionStore.setState({ afvRampUpMs: 300, afvRampDownMs: 50 })
    const send = renderPanel()
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    const fades = within(screen.getByRole('group', { name: 'Audio follows video' }))
    const fadeIn = fades.getByLabelText('Fade in (ms)') as HTMLInputElement
    const fadeOut = fades.getByLabelText('Fade out (ms)') as HTMLInputElement
    expect(fadeIn.value).toBe('300')
    expect(fadeOut.value).toBe('50')
    fireEvent.focus(fadeIn)
    fireEvent.change(fadeIn, { target: { value: '1200' } })
    fireEvent.blur(fadeIn)
    expect(send).toHaveBeenLastCalledWith({ type: 'AFV_RAMP_SET', rampUpMs: 1200, rampDownMs: 50 })
    // Out of range is clamped to 0–5000 ms, as in Classic.
    fireEvent.focus(fadeOut)
    fireEvent.change(fadeOut, { target: { value: '9000' } })
    fireEvent.blur(fadeOut)
    expect(send).toHaveBeenLastCalledWith({ type: 'AFV_RAMP_SET', rampUpMs: 1200, rampDownMs: 5000 })
    expect(fadeOut.value).toBe('5000')
    // The server's answer (AFV_RAMP_STATE) shows here too.
    act(() => { useProductionStore.getState().applyAfvRamp(400, 100) })
    expect(fadeIn.value).toBe('400')
    expect(fadeOut.value).toBe('100')
  })
})

describe('NlAudioPanel — heard in the program', () => {
  it('follows On, AFV with the source on or off air, the fader, the group and Main', () => {
    renderPanel()
    expect(heard('Cam 1')).toBe(true)
    expect(within(strip('Cam 1')).getByRole('img', { name: 'Heard in the program' })).toBeTruthy()

    act(() => { useAudioStore.getState().applyMuted('ch1', true) })
    expect(heard('Cam 1')).toBe(false)
    expect(within(strip('Cam 1')).queryByRole('img', { name: 'Heard in the program' })).toBeNull()

    act(() => { useAudioStore.getState().applyAfvByMixerInput('video_in_0', true) })
    expect(heard('Cam 1')).toBe(false)
    act(() => { useProductionStore.setState({ pgmInput: 'video_in_0' }) })
    expect(heard('Cam 1')).toBe(true)

    act(() => { useAudioStore.getState().applyLevel('ch1', 0) })
    expect(heard('Cam 1')).toBe(false)
    act(() => { useAudioStore.getState().applyLevel('ch1', 1) })

    act(() => { useAudioStore.getState().applyMuted('main', true) })
    expect(heard('Cam 1')).toBe(false)
    act(() => { useAudioStore.getState().applyMuted('main', false) })
    expect(heard('Cam 1')).toBe(true)
  })

  it('"Group 1 off" and "Group 1 low" in Simple, in yellow, when the group keeps the channel silent or weak', () => {
    useAudioStore.getState().applyGrpSend('ch1', 1, 1, true)
    renderPanel()
    expect(heard('Cam 1')).toBe(true)
    expect(within(strip('Cam 1')).queryByText(/Group 1/)).toBeNull()

    act(() => { useAudioStore.getState().applyGrpMaster(1, 1, true) })
    expect(heard('Cam 1')).toBe(false)
    expect(within(strip('Cam 1')).getByText('Group 1 off')).toBeTruthy()
    expect(within(strip('Cam 2')).queryByText('Group 1 off')).toBeNull()

    act(() => { useAudioStore.getState().applyGrpMaster(1, 0.05, false) })
    expect(heard('Cam 1')).toBe(true)
    expect(within(strip('Cam 1')).getByText('Group 1 low')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Full' }))
    expect(within(strip('Cam 1')).queryByText('Group 1 low')).toBeNull()
  })

  it('follows changes made from Companion: a controller WebSocket state update moves the red dot', async () => {
    class FakeWebSocket {
      static readonly OPEN = 1
      static instances: FakeWebSocket[] = []
      readyState = 0
      onopen: (() => void) | null = null
      onmessage: ((event: { data: string }) => void) | null = null
      onclose: (() => void) | null = null
      onerror: (() => void) | null = null
      constructor(public url: string) { FakeWebSocket.instances.push(this) }
      send(): void {}
      close(): void { this.readyState = 3 }
      open(): void { this.readyState = 1; this.onopen?.() }
      receive(frame: Record<string, unknown>): void { this.onmessage?.({ data: JSON.stringify(frame) }) }
    }
    vi.stubGlobal('WebSocket', FakeWebSocket)
    sessionStorage.clear()
    useProductionsStore.setState({
      productions: [{ id: PID, name: 'Show', status: 'active', sources: [], graphicAssignments: [], outputAssignments: [] } as Production],
    })
    renderHook(() => useControllerWs(PID))
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
    const ws = FakeWebSocket.instances[0]!
    act(() => ws.open())

    useAudioStore.getState().applyGrpSend('ch2', 1, 1, true)
    renderPanel()
    expect(heard('Cam 1')).toBe(true)
    expect(heard('Cam 2')).toBe(true)

    // Companion mutes Cam 1 and turns Group 1 off: the server broadcasts the state.
    act(() => ws.receive({ type: 'AUDIO_STATE', elementId: 'ch1', property: 'mute', value: true }))
    act(() => ws.receive({ type: 'GRP_MASTER_STATE', grpBus: 1, volume: 1, muted: true }))
    expect(heard('Cam 1')).toBe(false)
    expect(heard('Cam 2')).toBe(false)
    expect(within(strip('Cam 2')).getByText('Group 1 off')).toBeTruthy()

    // Companion puts Cam 1 on AFV and cuts to it.
    act(() => ws.receive({ type: 'AFV_STATE', mixerInput: 'video_in_0', enabled: true }))
    expect(heard('Cam 1')).toBe(false)
    act(() => useProductionStore.setState({ pgmInput: 'video_in_0' }))
    expect(heard('Cam 1')).toBe(true)
  })
})

describe('NlAudioPanel — AUX tabs (OL-111b)', () => {
  const tab = (name: string) => screen.getByRole('tab', { name })

  it('has a tab for Main and one per AUX; Main is open first', () => {
    renderPanel({ numAuxBuses: 3 })
    expect(within(screen.getByRole('tablist', { name: 'Audio mix' })).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Main', 'AUX 1', 'AUX 2', 'AUX 3'])
    expect(tab('Main').getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(tab('Main').id)
  })

  it('wraps the tabs rather than grow wider than the panel header when there are many AUX buses (OL-139)', () => {
    renderPanel({ numAuxBuses: 6 })
    const tablist = screen.getByRole('tablist', { name: 'Audio mix' })
    expect(within(tablist).getAllByRole('tab')).toHaveLength(7)
    expect(tablist.className).toContain('flex-wrap')
    expect(tablist.className).toContain('min-w-0')
  })

  it('an AUX tab has the AUX master and a send level and On per channel, sending what Classic sends', () => {
    vi.useFakeTimers()
    const send = renderPanel({ auxBusPre: { 1: true, 2: false } })
    fireEvent.click(tab('AUX 1'))
    expect(tab('AUX 1').getAttribute('aria-selected')).toBe('true')
    // Only the AUX and the channels: no Main, MON or group strips in an AUX mix.
    expect(screen.queryByRole('group', { name: 'Main' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'MON' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Group 1' })).toBeNull()

    const cam = within(strip('Cam 1'))
    expect(cam.getByLabelText('Cam 1 send to AUX 1').getAttribute('aria-valuetext')).toBe('-∞ dB')
    expect(cam.getByRole('button', { name: 'Cam 1 in AUX 1' }).getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(cam.getByRole('button', { name: 'Cam 1 in AUX 1' }))
    expect(send).toHaveBeenLastCalledWith({ type: 'AUX_SEND_SET', elementId: 'ch1', auxBus: 1, level: 0, enabled: true, pre: true })
    expect(cam.getByRole('button', { name: 'Cam 1 in AUX 1' }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.change(cam.getByLabelText('Cam 1 send to AUX 1'), { target: { value: '0.875' } })
    act(() => { vi.advanceTimersByTime(100) })
    expect(send).toHaveBeenLastCalledWith({ type: 'AUX_SEND_SET', elementId: 'ch1', auxBus: 1, level: 1, enabled: true, pre: true })

    const aux = within(strip('AUX 1'))
    expect(aux.getByText('Before fader')).toBeTruthy()
    fireEvent.click(aux.getByRole('button', { name: 'AUX 1 on' }))
    expect(send).toHaveBeenLastCalledWith({ type: 'AUX_MASTER_SET', auxBus: 1, volume: 1, muted: true })
    fireEvent.change(aux.getByLabelText('AUX 1 fader'), { target: { value: '0' } })
    act(() => { vi.advanceTimersByTime(100) })
    expect(send).toHaveBeenLastCalledWith({ type: 'AUX_MASTER_SET', auxBus: 1, volume: 0, muted: true })

    fireEvent.click(tab('AUX 2'))
    expect(within(strip('AUX 2')).getByText('After fader')).toBeTruthy()
    fireEvent.click(within(strip('Cam 2')).getByRole('button', { name: 'Cam 2 in AUX 2' }))
    expect(send).toHaveBeenLastCalledWith({ type: 'AUX_SEND_SET', elementId: 'ch2', auxBus: 2, level: 0, enabled: true, pre: true })
  })

  it('AUX sends and masters follow the shared state (another operator or Companion)', () => {
    renderPanel()
    fireEvent.click(tab('AUX 1'))
    act(() => {
      useAudioStore.getState().applyAuxSend('ch1', 1, 1, true)
      useAudioStore.getState().applyAuxMaster(1, 1, true)
    })
    expect(within(strip('Cam 1')).getByRole('button', { name: 'Cam 1 in AUX 1' }).getAttribute('aria-pressed')).toBe('true')
    expect(within(strip('Cam 1')).getByLabelText('Cam 1 send to AUX 1').getAttribute('aria-valuetext')).toBe('0.0 dB')
    expect(within(strip('AUX 1')).getByRole('button', { name: 'AUX 1 on' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('tabs work with the arrow keys', () => {
    renderPanel()
    tab('Main').focus()
    fireEvent.keyDown(tab('Main'), { key: 'ArrowRight' })
    expect(tab('AUX 1').getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(tab('AUX 1'))
    fireEvent.keyDown(tab('AUX 1'), { key: 'End' })
    expect(tab('AUX 2').getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(tab('AUX 2'), { key: 'ArrowRight' })
    expect(tab('Main').getAttribute('aria-selected')).toBe('true')
    expect(tab('AUX 1').getAttribute('tabindex')).toBe('-1')
  })

  it('keeps the tracks of one source together in an AUX tab too', () => {
    useAudioStore.getState().setElements([
      ...ELEMENTS,
      el('ch3', 'Venue · Mics', 'video_in_2', { track: 0, trackLabel: 'Mics' }),
      el('ch4', 'Venue · Band', 'video_in_2', { track: 1, trackLabel: 'Band' }),
    ], PID)
    renderPanel()
    fireEvent.click(tab('AUX 1'))
    const venue = within(screen.getByRole('group', { name: 'Venue audio tracks' }))
    expect(venue.getByLabelText('Venue · Band send to AUX 1')).toBeTruthy()
  })

  it('without AUX buses there are no tabs', () => {
    renderPanel({ numAuxBuses: 0 })
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(strip('Main')).toBeTruthy()
  })
})

describe('NlAudioPanel — what MON plays (OL-111b)', () => {
  const monText = () => within(strip('MON')).getByTitle('What you hear on MON').textContent

  it('says "= Main", the channel name, or "2 channels"', () => {
    renderPanel()
    expect(monText()).toBe('= Main')
    act(() => { useAudioStore.getState().applyPfl('ch1', true) })
    expect(monText()).toBe('Cam 1')
    act(() => { useAudioStore.getState().applyAfl('ch2', true) })
    expect(monText()).toBe('2 channels')
    act(() => {
      useAudioStore.getState().applyPfl('ch1', false)
      useAudioStore.getState().applyAfl('ch2', false)
    })
    expect(monText()).toBe('= Main')
  })

  it('follows Listen in Simple, and shows in Full too', () => {
    renderPanel()
    fireEvent.click(within(strip('Cam 2')).getByRole('button', { name: 'Listen' }))
    expect(monText()).toBe('Cam 2')
    fireEvent.click(screen.getByRole('button', { name: 'Full' }))
    expect(monText()).toBe('Cam 2')
    expect(within(strip('MON')).getByRole('status', { name: 'MON plays: Cam 2' })).toBeTruthy()
  })
})

describe('NlAudioPanel — loudness on Main (OL-111b)', () => {
  const loudness = () => within(strip('Main')).getByRole('button', { name: /Average loudness/ })

  it('with loudness off for the production, nothing about loudness is shown', () => {
    act(() => { useAudioStore.getState().applyLoudness('main', -22, -23, -23.4, [0.5, 0.5]) })
    renderPanel({ loudnessOn: false })
    expect(screen.queryByText(/LUFS/)).toBeNull()
    expect(screen.queryByRole('button', { name: /loudness/i })).toBeNull()
    expect(screen.queryByRole('img', { name: /Loudness right now/ })).toBeNull()
  })

  it('shows the average as a number, a bar for right now, and details with the last 3 s, the highest true peak and Start again', () => {
    const send = renderPanel({ loudnessOn: true })
    expect(loudness().textContent).toBe('---LUFS')
    act(() => { useAudioStore.getState().applyLoudness('main', -21.04, -22.5, -23.44, [0.5, 0.25]) })
    expect(loudness().textContent).toBe('-23.4LUFS')
    expect(loudness().getAttribute('aria-label')).toMatch(/On target/)
    expect(within(strip('Main')).getByRole('img', { name: /Loudness right now: -21.0 LUFS/ })).toBeTruthy()

    fireEvent.click(loudness())
    expect(loudness().getAttribute('aria-expanded')).toBe('true')
    const details = within(screen.getByRole('region', { name: 'Loudness of the program' }))
    expect(details.getByText('-23.4')).toBeTruthy()
    expect(details.getByText('On target')).toBeTruthy()
    expect(details.getByText('-21.0 LUFS')).toBeTruthy()
    expect(details.getByText('-22.5 LUFS')).toBeTruthy()
    expect(details.getByText('-6.0 dBTP')).toBeTruthy()
    expect(details.queryByText(/above -1 dBTP/)).toBeNull()

    fireEvent.click(details.getByRole('button', { name: 'Start again' }))
    expect(send).toHaveBeenLastCalledWith({ type: 'LOUDNESS_RESET' })

    fireEvent.click(details.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('region', { name: 'Loudness of the program' })).toBeNull()
  })

  it('has the same limits and peak warning as Classic', () => {
    renderPanel({ loudnessOn: true })
    act(() => { useAudioStore.getState().applyLoudness('main', -18, -18, -19.5, [0.5]) })
    expect(loudness().getAttribute('aria-label')).toMatch(/Too loud/)
    act(() => { useAudioStore.getState().applyLoudness('main', -30, -30, -30, [0.5]) })
    expect(loudness().getAttribute('aria-label')).toMatch(/Too quiet/)
    expect(loudness().getAttribute('data-peak-over')).toBe('false')
    // Above −1 dBTP (linear 0.891), as Classic's red border.
    act(() => { useAudioStore.getState().applyLoudness('main', -30, -30, -30, [0.5, 0.95]) })
    expect(loudness().getAttribute('data-peak-over')).toBe('true')
    expect(loudness().getAttribute('aria-label')).toMatch(/Peak above -1 dBTP/)
    fireEvent.click(loudness())
    expect(within(screen.getByRole('region', { name: 'Loudness of the program' })).getByText(/The peak has been above -1 dBTP/)).toBeTruthy()
  })

  it('the details sit beside the strips, not above them, so every On button stays in view (OL-139)', () => {
    renderPanel({ loudnessOn: true })
    fireEvent.click(loudness())
    const details = screen.getByRole('region', { name: 'Loudness of the program' })
    const strips = document.querySelector('[data-audio-strips]')
    if (!strips) throw new Error('no strip row')
    // Not stacked above the strip row (where it took the faders' height) ...
    expect(details.compareDocumentPosition(strips) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(0)
    // ... but in a capped side column in the same row, scrolling on its own.
    const side = details.closest('[data-audio-side]')
    if (!side?.parentElement) throw new Error('no side column')
    expect(side.parentElement.contains(strips)).toBe(true)
    expect(side.className).toMatch(/shrink-0/)
    expect(side.className).toMatch(/w-\[min\(320px,calc\(100%-84px\)\)\]/)
    expect(details.className).toMatch(/overflow-y-auto/)
    expect(strips.parentElement?.className).toMatch(/flex-1/)
    // Every On button is still there and works.
    for (const name of ['Cam 1', 'Cam 2']) {
      const on = within(strip(name)).getByRole('button', { name: 'On' })
      expect(on.getAttribute('aria-pressed')).toBe('true')
      fireEvent.click(on)
      expect(within(strip(name)).getByRole('button', { name: 'On' }).getAttribute('aria-pressed')).toBe('false')
    }
  })

  it('with the effects open as well, the details and effects share the side column (OL-139)', () => {
    renderPanel({ loudnessOn: true })
    fireEvent.click(screen.getByRole('button', { name: 'Full' }))
    fireEvent.click(loudness())
    fireEvent.click(within(strip('Cam 1')).getByRole('button', { name: 'Cam 1 effects' }))
    const details = screen.getByRole('region', { name: 'Loudness of the program' })
    const side = details.closest('[data-audio-side]')
    expect(side?.querySelectorAll('[data-audio-side]').length).toBe(0)
    expect(side?.className).toMatch(/w-\[min\(640px,calc\(100%-84px\)\)\]/)
    expect(details.className).toMatch(/max-h-\[45%\]/)
    expect(within(strip('Cam 2')).getByRole('button', { name: 'On' })).toBeTruthy()
  })

  it('is on Main only, not in an AUX tab', () => {
    renderPanel({ loudnessOn: true })
    fireEvent.click(loudness())
    fireEvent.click(screen.getByRole('tab', { name: 'AUX 1' }))
    expect(screen.queryByRole('region', { name: 'Loudness of the program' })).toBeNull()
    expect(screen.queryByText(/LUFS/)).toBeNull()
  })
})

describe('NlAudioPanel — keyboard and labels', () => {
  it('faders are labelled range inputs (arrow keys work natively) with the level in dB; buttons and tabs are real buttons', () => {
    renderPanel()
    for (const name of ['Main fader', 'MON fader', 'Cam 1 fader', 'Cam 2 fader', 'Group 1 fader', 'Group 2 fader']) {
      const fader = screen.getByLabelText(name)
      expect(fader.tagName).toBe('INPUT')
      expect(fader.getAttribute('type')).toBe('range')
      expect(fader.getAttribute('aria-valuetext')).toMatch(/dB$/)
    }
    const views = within(screen.getByRole('group', { name: 'Audio view' }))
    expect(views.getAllByRole('button').map((b) => b.textContent)).toEqual(['Simple', 'Full'])
    expect(screen.getByRole('button', { name: 'Hide the Audio panel' })).toBeTruthy()
  })

  it('says so when there are no channels yet', () => {
    useAudioStore.setState(audioInitial, true)
    renderPanel()
    expect(screen.getByText(/No audio channels yet/)).toBeTruthy()
  })
})

// ── OL-111c (#339): widths, scrolling, hidden-channel marks, show/hide, Full in the Audio layout ──

const TWELVE: ApiAudioElement[] = [
  el('main', 'MAIN', null),
  ...Array.from({ length: 12 }, (_, i) => el(`ch${i + 1}`, `Cam ${i + 1}`, `video_in_${i}`)),
]

/**
 * jsdom has no layout: lay the strip row out as the browser does at the minimum
 * strip width, `rowWidth` px wide. Strips sit one after another (76 px each);
 * a pinned strip stays at the left edge; scrollBy moves the row.
 */
function fakeRowLayout(rowWidth: number) {
  const W = 76
  const scrollLeft = new WeakMap<Element, number>()
  const isRow = (n: Element) => n.hasAttribute('data-audio-strips')
  const stripsOf = (row: Element) => Array.from(row.querySelectorAll('[data-meter-id], [data-fold]'))
  const rect = (left: number, right: number) => ({ left, right, top: 0, bottom: 100, width: right - left, height: 100, x: left, y: 0, toJSON: () => ({}) }) as DOMRect
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (isRow(this)) return rect(0, rowWidth)
    const row = this.closest('[data-audio-strips]')
    if (!row) return rect(0, 0)
    if (this.hasAttribute('data-pinned')) return rect(0, W)
    const i = stripsOf(row).indexOf(this)
    const left = i * W - (scrollLeft.get(row) ?? 0)
    return rect(left, left + W)
  })
  const props: Record<string, (n: HTMLElement) => number> = {
    clientWidth: (n) => (isRow(n) ? rowWidth : 0),
    scrollWidth: (n) => (isRow(n) ? stripsOf(n).length * W : 0),
    offsetWidth: (n) => (n.hasAttribute('data-meter-id') ? W : 0),
  }
  for (const [name, get] of Object.entries(props)) {
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get(this: HTMLElement) { return get(this) } })
  }
  const scrollBy = vi.fn(function (this: HTMLElement, opts: ScrollToOptions) {
    scrollLeft.set(this, (scrollLeft.get(this) ?? 0) + (opts.left ?? 0))
    this.dispatchEvent(new Event('scroll'))
  })
  Object.defineProperty(HTMLElement.prototype, 'scrollBy', { configurable: true, writable: true, value: scrollBy })
  return {
    scrollBy,
    restore: () => {
      for (const name of [...Object.keys(props), 'scrollBy']) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name]
    },
  }
}

describe('NlAudioPanel — widths and scrolling (OL-111c)', () => {
  let layout: ReturnType<typeof fakeRowLayout> | null = null
  afterEach(() => { layout?.restore(); layout = null; vi.restoreAllMocks() })

  it('channels share the width between a minimum and a maximum; Main keeps its width and stays in place', () => {
    renderPanel()
    const cam = strip('Cam 1')
    expect(cam.style.minWidth).toBe('76px')
    expect(cam.style.maxWidth).toBe('180px')
    expect(cam.style.flex).toBe('1 0 76px')
    const main = strip('Main')
    expect(main.style.width).toBe('76px')
    expect(main.hasAttribute('data-pinned')).toBe(true)
    expect(main.className).toMatch(/sticky/)
  })

  it('with every strip in view there is no mark', () => {
    layout = fakeRowLayout(2000)
    renderPanel()
    expect(screen.queryByRole('group', { name: 'Strips out of view' })).toBeNull()
  })

  it('with 12 channels in a 560 px panel the row scrolls, and the mark says how many are out of view', () => {
    useAudioStore.getState().setElements(TWELVE, PID)
    layout = fakeRowLayout(560)
    renderPanel()
    const mark = within(screen.getByRole('group', { name: 'Strips out of view' }))
    // Main is pinned (0–76); MON and Cam 1–5 fit in 76–560; Cam 6–12 and the two groups do not.
    const right = mark.getByRole('button', { name: /more to the right/ })
    expect(right.textContent).toContain('+9')
    expect(right.getAttribute('aria-label')).toMatch(/^9 more to the right: Cam 6, Cam 7, .*Cam 12, Group 1, Group 2/)
    const left = mark.getByRole('button', { name: 'Nothing more to the left' })
    expect((left as HTMLButtonElement).disabled).toBe(true)

    // A click scrolls towards them by the whole strips in view; the mark follows.
    fireEvent.click(right)
    expect(layout.scrollBy).toHaveBeenCalledWith({ left: 456, behavior: 'smooth' })
    expect(mark.getByRole('button', { name: /^6 more to the left/ }).textContent).toContain('+6')
    expect(mark.getByRole('button', { name: /^3 more to the right: Cam 12, Group 1, Group 2/ })).toBeTruthy()
  })

  it('the mark has a red dot while a channel out of view is heard in the program, and loses it when that channel is muted', () => {
    useAudioStore.getState().setElements(TWELVE, PID)
    for (let i = 1; i <= 12; i++) if (i !== 10) useAudioStore.getState().applyMuted(`ch${i}`, true)
    layout = fakeRowLayout(560)
    renderPanel()
    const right = () => screen.getByRole('button', { name: /more to the right/ })
    expect(right().getAttribute('data-heard')).toBe('true')
    expect(right().getAttribute('aria-label')).toMatch(/Heard in the program: Cam 10$/)
    act(() => { useAudioStore.getState().applyMuted('ch10', true) })
    expect(right().getAttribute('data-heard')).toBe('false')
    // A channel heard in view does not light the mark.
    act(() => { useAudioStore.getState().applyMuted('ch1', false) })
    expect(right().getAttribute('data-heard')).toBe('false')
  })
})

describe('NlAudioPanel — show and hide parts (OL-111c)', () => {
  const openSettings = () => fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
  const show = () => within(screen.getByRole('group', { name: 'Show' }))

  it('hiding the channels leaves a bar that brings them back; a red dot while a hidden channel is heard', () => {
    renderPanel()
    openSettings()
    fireEvent.click(show().getByRole('button', { name: 'Channels' }))
    expect(show().getByRole('button', { name: 'Channels' }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByRole('group', { name: 'Cam 1' })).toBeNull()
    const bar = () => screen.getByRole('button', { name: /^Show Channels/ })
    expect(bar().getAttribute('data-dot')).toBe('red')
    expect(bar().getAttribute('aria-label')).toBe('Show Channels. A hidden channel is heard in the program')
    act(() => {
      useAudioStore.getState().applyMuted('ch1', true)
      useAudioStore.getState().applyMuted('ch2', true)
    })
    expect(bar().getAttribute('data-dot')).toBeNull()
    expect(bar().getAttribute('aria-label')).toBe('Show Channels')
    // Remembered in this browser.
    expect(JSON.parse(localStorage.getItem(AUDIO_VIEW_STORAGE_KEY)!)).toMatchObject({ hidden: { channels: true } })
    fireEvent.click(bar())
    expect(strip('Cam 1')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Show Channels/ })).toBeNull()
  })

  it('hiding the groups leaves a bar with a yellow dot when a group is off or low', () => {
    renderPanel()
    openSettings()
    fireEvent.click(show().getByRole('button', { name: 'Groups' }))
    expect(screen.queryByRole('group', { name: 'Group 1' })).toBeNull()
    const bar = () => screen.getByRole('button', { name: /^Show Groups/ })
    expect(bar().getAttribute('data-dot')).toBeNull()
    act(() => { useAudioStore.getState().applyGrpMaster(2, 1, true) })
    expect(bar().getAttribute('data-dot')).toBe('yellow')
    expect(bar().getAttribute('aria-label')).toBe('Show Groups. A group is off or low')
    act(() => { useAudioStore.getState().applyGrpMaster(2, 0.05, false) })
    expect(bar().getAttribute('data-dot')).toBe('yellow')
    act(() => { useAudioStore.getState().applyGrpMaster(2, 1, false) })
    expect(bar().getAttribute('data-dot')).toBeNull()
    fireEvent.click(bar())
    expect(strip('Group 1')).toBeTruthy()
  })

  it('hiding MON leaves a bar with a yellow dot while MON plays a channel', () => {
    renderPanel()
    openSettings()
    fireEvent.click(show().getByRole('button', { name: 'MON' }))
    expect(screen.queryByRole('group', { name: 'MON' })).toBeNull()
    const bar = () => screen.getByRole('button', { name: /^Show MON/ })
    expect(bar().getAttribute('data-dot')).toBeNull()
    act(() => { useAudioStore.getState().applyPfl('ch1', true) })
    expect(bar().getAttribute('data-dot')).toBe('yellow')
    fireEvent.click(bar())
    expect(strip('MON')).toBeTruthy()
  })

  it('offers no Groups choice when the production has no groups', () => {
    renderPanel({ numGroups: 0 })
    openSettings()
    expect(show().queryByRole('button', { name: 'Groups' })).toBeNull()
  })

  it('AUX tabs show every send, whatever is hidden in the Main mix', () => {
    renderPanel()
    openSettings()
    fireEvent.click(show().getByRole('button', { name: 'Channels' }))
    fireEvent.click(screen.getByRole('tab', { name: 'AUX 1' }))
    expect(strip('Cam 1')).toBeTruthy()
    expect(strip('AUX 1').hasAttribute('data-pinned')).toBe(true)
  })
})

describe('NlAudioPanel — the Audio layout starts in Full (OL-111c)', () => {
  const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed')

  it('opens in Full in the Audio layout and in Simple elsewhere, and remembers each choice', () => {
    renderPanel({ audioLayout: true })
    expect(pressed('Full')).toBe('true')
    cleanup()
    renderPanel()
    expect(pressed('Simple')).toBe('true')

    // A choice made in the Audio layout is remembered there, and not elsewhere.
    cleanup()
    renderPanel({ audioLayout: true })
    fireEvent.click(screen.getByRole('button', { name: 'Simple' }))
    cleanup()
    renderPanel({ audioLayout: true })
    expect(pressed('Simple')).toBe('true')
    cleanup()
    renderPanel()
    fireEvent.click(screen.getByRole('button', { name: 'Full' }))
    cleanup()
    renderPanel()
    expect(pressed('Full')).toBe('true')
    cleanup()
    renderPanel({ audioLayout: true })
    expect(pressed('Simple')).toBe('true')
  })
})

describe('NlAudioPanel — segmented meters, peak line and peak values (OL-126b)', () => {
  const bars = (name: string) => Array.from(strip(name).querySelectorAll<HTMLElement>('[data-meter-bar]'))
  const meterOf = (name: string) => strip(name).querySelector<HTMLElement>('[data-meter]')!
  const peakOf = (name: string) => within(strip(name)).getByTitle('Peak level in dB')
  const num = (text: string, re: RegExp) => parseFloat(re.exec(text)![1]!)
  /** Lit part and peak line of each new-look bar, as 0..1 positions on the bar. */
  const nlPositions = (name: string) => bars(name).map((bar) => ({
    bar: 1 - num(bar.querySelector<HTMLElement>('[data-meter-unlit]')!.style.transform, /scaleY\(([-\d.e]+)\)/),
    hold: 1 - num(bar.querySelector<HTMLElement>('[data-meter-peak-line]')!.style.transform, /translateY\(([-\d.e]+)%\)/) / 100,
  }))

  it('bars and peak line show the same values as Classic for the same METER_DATA', () => {
    useAudioStore.getState().applyMeter('ch1', [-12, -33], [-20, -40], [-4, -21])
    const { unmount } = render(<AudioPanel send={vi.fn()} numGroups={2} />)
    // Classic's VuMeter: a dark cover of (1 − bar) height, the segments, then the hold line at `bottom: hold`.
    // Only Cam 1 has a reading, so every other meter is empty (cover 100 %).
    const classic = Array.from(document.querySelectorAll('.vu-segment-bar'))
      .map((seg) => seg.parentElement!.children)
      .filter((c) => (c[0] as HTMLElement).style.height !== '100%')
      .map((c) => ({ bar: 1 - parseFloat((c[0] as HTMLElement).style.height) / 100, hold: parseFloat((c[2] as HTMLElement).style.bottom) / 100 }))
    unmount()
    expect(classic).toHaveLength(2)

    renderPanel()
    const nl = nlPositions('Cam 1')
    expect(nl).toHaveLength(2)
    nl.forEach((p, i) => {
      expect(p.bar).toBeCloseTo(classic[i]!.bar, 6)
      expect(p.hold).toBeCloseTo(classic[i]!.hold, 6)
    })
    expect(nl[0]!.bar).toBeCloseTo(0.8, 6) // -12 dB
    expect(nl[0]!.hold).toBeCloseTo(56 / 60, 6) // decay -4 dB
  })

  it('without decay the peak line sits at the top of the bar; without any reading the bars are empty', () => {
    renderPanel()
    expect(nlPositions('Cam 1')).toEqual([{ bar: 0, hold: 0 }, { bar: 0, hold: 0 }])
    act(() => { useAudioStore.getState().applyMeter('ch1', [-12, -33], [-20, -40]) })
    const p = nlPositions('Cam 1')
    expect(p[0]!.hold).toBeCloseTo(p[0]!.bar, 6)
    expect(p[1]!.hold).toBeCloseTo(p[1]!.bar, 6)
    expect(peakOf('Cam 1').textContent).toBe('-12.0')
  })

  it('has segmented bars with a peak line on every strip type: channels, Main, MON, groups and AUX', () => {
    renderPanel({ numAuxBuses: 1 })
    for (const name of ['Cam 1', 'Cam 2', 'Main', 'MON', 'Group 1', 'Group 2']) {
      expect(bars(name).length).toBeGreaterThan(0)
      for (const bar of bars(name)) {
        expect(bar.innerHTML).toContain('repeating-linear-gradient')
        expect(bar.querySelector('[data-meter-peak-line]')).toBeTruthy()
        // Unlit segments stay faintly visible: the cover is translucent, not solid.
        expect(bar.querySelector<HTMLElement>('[data-meter-unlit]')!.style.background).toMatch(/rgba\(0, 0, 0, 0\.8\)/)
      }
    }
    fireEvent.click(screen.getByRole('tab', { name: 'AUX 1' }))
    expect(bars('AUX 1').length).toBeGreaterThan(0)
    expect(bars('Cam 1').length).toBeGreaterThan(0)
  })

  it('colours the peak value green, yellow and red at -30, -10 and -3 dB, at least 11 px high', () => {
    renderPanel()
    expect(peakOf('Cam 1').textContent).toBe('−∞')
    expect(peakOf('Cam 1').getAttribute('data-zone')).toBe('silent')
    const cases: [number, string, string][] = [[-30, 'green', '#12b76a'], [-10, 'yellow', '--nl-warning'], [-3, 'red', '--nl-meter-over']]
    for (const [db, zone, colour] of cases) {
      act(() => { useAudioStore.getState().applyMeter('ch1', [db, db - 10], [db, db]) })
      expect(peakOf('Cam 1').textContent).toBe(db.toFixed(1))
      expect(peakOf('Cam 1').getAttribute('data-zone')).toBe(zone)
      expect(peakOf('Cam 1').className).toContain(colour)
      expect(peakOf('Cam 1').className).toContain('text-[11px]')
    }
  })

  it('dims the meter, peak line included, of a channel that is off or kept out by AFV', () => {
    renderPanel()
    expect(meterOf('Cam 1').getAttribute('data-dim')).toBe('false')
    expect(meterOf('Cam 1').style.opacity).toBe('1')

    act(() => { useAudioStore.getState().applyMuted('ch1', true) })
    expect(meterOf('Cam 1').getAttribute('data-dim')).toBe('true')
    expect(Number(meterOf('Cam 1').style.opacity)).toBeLessThanOrEqual(0.3)
    expect(meterOf('Cam 1').querySelector('[data-meter-peak-line]')).toBeTruthy()

    act(() => { useAudioStore.getState().applyAfvByMixerInput('video_in_0', true) })
    expect(meterOf('Cam 1').getAttribute('data-dim')).toBe('true')
    act(() => { useProductionStore.setState({ pgmInput: 'video_in_0' }) })
    expect(meterOf('Cam 1').getAttribute('data-dim')).toBe('false')
  })
})

// ── OL-126c (#378): fader cap in a slot, coloured name bars, filled On/AFV, strip widths ──

describe('NlAudioPanel — fader cap, name bars, filled On/AFV and widths (OL-126c)', () => {
  const fader = (name: string) => strip(name).querySelector<HTMLElement>('[data-nl-fader]')!
  const nameBar = (name: string) => strip(name).querySelector<HTMLElement>('[data-name-bar]')!
  const button = (stripName: string, name: string) => within(strip(stripName)).getByRole('button', { name })
  const filled = (b: HTMLElement) => b.hasAttribute('data-fill') && b.className.includes('--nl-accent-fill')

  it('keeps the native range input, drawn as a cap: same scale, dB read out, and it still moves the level', () => {
    renderPanel()
    const input = within(strip('Cam 1')).getByRole('slider', { name: 'Cam 1 fader' }) as HTMLInputElement
    expect(input.type).toBe('range')
    expect([input.min, input.max, input.step]).toEqual(['0', '1', '0.005'])
    expect(input.getAttribute('aria-valuetext')).toBe('0.0 dB')
    expect(input.classList.contains('nl-fader')).toBe(true)
    // New-look classes only: none of Classic's fader rules.
    expect(input.className).not.toMatch(/fader-rotated|fader-handle/)
    // OL-135 (#400): the input is as wide as the cap, centred on the slot in the column.
    expect(input.style.width).toBe(`${FADER_CAP_WIDTH_PX}px`)
    expect(input.style.left).toBe(`${FADER_CAP_LEFT_PX}px`)
    expect(input.style.width).toBe('20px')
    expect(input.style.left).toBe('3px')
    fireEvent.change(input, { target: { value: '0' } })
    expect(input.getAttribute('aria-valuetext')).toBe('-∞ dB')
    expect(useAudioStore.getState().levels['ch1']).toBe(0)
  })

  it('puts every dB mark where the cap\'s white line is at that level, across a dark slot, with 0 dB brighter', () => {
    renderPanel()
    const f = fader('Cam 1')
    expect(f.style.width).toBe(`${FADER_WIDTH_PX}px`)
    expect(f.querySelector('[data-fader-slot]')).toBeTruthy()
    // OL-135 (#400): the marks' column keeps its width when the cap gets smaller.
    expect(f.querySelector<HTMLElement>('[data-fader-slot]')!.parentElement!.style.width).toBe(`${FADER_COLUMN_WIDTH_PX}px`)
    const marks = Array.from(f.querySelectorAll<HTMLElement>('[data-fader-mark]'))
    expect(marks.map((m) => m.dataset.faderMark)).toEqual(FADER_TICKS.map((t) => t.db))
    // As the browser reads `faderMarkTop` (jsdom normalises calc()).
    const asStyle = (top: string) => { const d = document.createElement('div'); d.style.top = top; return d.style.top }
    marks.forEach((m, i) => expect(m.style.top).toBe(asStyle(faderMarkTop(FADER_TICKS[i]!.pos))))
    const zero = marks.find((m) => m.dataset.faderMark === '0')!
    expect(zero.className).toContain('bg-[var(--nl-text)]')
    for (const m of marks.filter((x) => x !== zero)) expect(m.className).not.toContain('bg-[var(--nl-text)]')
    // The values stay beside the cap.
    for (const t of FADER_TICKS) expect(within(f).getByText(t.db)).toBeTruthy()
  })

  it('colours the name bars: sources blue, groups teal, Main purple, MON grey', () => {
    renderPanel()
    const cases: [string, string, string][] = [
      ['Cam 1', 'source', '--nl-strip-source'],
      ['Cam 2', 'source', '--nl-strip-source'],
      ['Main', 'main', '--nl-strip-main'],
      ['MON', 'bus', '--nl-strip-bus'],
      ['Group 1', 'group', '--nl-strip-group'],
      ['Group 2', 'group', '--nl-strip-group'],
    ]
    for (const [name, kind, token] of cases) {
      expect(strip(name).getAttribute('data-kind'), name).toBe(kind)
      expect(nameBar(name).style.boxShadow, name).toContain(`var(${token})`)
    }
  })

  it('in an AUX tab the AUX\'s own strip is grey and the sends are blue', () => {
    renderPanel({ numAuxBuses: 1 })
    fireEvent.click(screen.getByRole('tab', { name: 'AUX 1' }))
    expect(nameBar('AUX 1').style.boxShadow).toContain('var(--nl-strip-bus)')
    expect(nameBar('Cam 1').style.boxShadow).toContain('var(--nl-strip-source)')
  })

  it('fills On and AFV purple when active, and only the active one', () => {
    renderPanel()
    const on = () => button('Cam 1', 'On')
    const afv = () => button('Cam 1', 'AFV')
    expect(on().getAttribute('aria-pressed')).toBe('true')
    expect(filled(on())).toBe(true)
    expect(afv().getAttribute('aria-pressed')).toBe('false')
    expect(filled(afv())).toBe(false)

    act(() => { useAudioStore.getState().applyAfvByMixerInput('video_in_0', true) })
    expect(afv().getAttribute('aria-pressed')).toBe('true')
    expect(filled(afv())).toBe(true)
    expect(filled(on())).toBe(false)

    act(() => { useAudioStore.getState().applyAfvByMixerInput('video_in_0', false) })
    act(() => { useAudioStore.getState().applyMuted('ch1', true) })
    expect(on().getAttribute('aria-pressed')).toBe('false')
    expect(filled(on())).toBe(false)
  })

  it('fills On on Main, MON, the groups and an AUX, and not other pressed buttons (PFL)', () => {
    renderPanel({ numAuxBuses: 1 })
    for (const name of ['Main', 'MON', 'Group 1']) expect(filled(button(name, 'On')), name).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Full' }))
    act(() => { useAudioStore.getState().applyPfl('ch1', true) })
    const pfl = button('Cam 1', 'PFL')
    expect(pfl.getAttribute('aria-pressed')).toBe('true')
    expect(filled(pfl)).toBe(false)
    fireEvent.click(screen.getByRole('tab', { name: 'AUX 1' }))
    expect(filled(button('AUX 1', 'AUX 1 on'))).toBe(true)
  })

  it('Main is wider with loudness on (at most 112 px), the other strips keep the minimum', () => {
    renderPanel({ loudnessOn: true })
    expect(strip('Main').style.width).toBe(`${MAIN_LOUDNESS_WIDTH}px`)
    expect(MAIN_LOUDNESS_WIDTH).toBeLessThanOrEqual(112)
    expect(strip('Main').querySelector('[data-loudness-bar]')).toBeTruthy()
    expect(strip('Cam 1').style.minWidth).toBe(`${STRIP_MIN_WIDTH}px`)
    cleanup()
    renderPanel({ loudnessOn: false })
    expect(strip('Main').style.width).toBe(`${STRIP_MIN_WIDTH}px`)
  })
})

describe('NlAudioPanel — shorter faders on tablet (#384)', () => {
  const area = (name: string) => strip(name).querySelector<HTMLElement>('[data-fader-area]')!

  it('with faderHeight, the fader area is that high on every strip type: channels, Main, MON and groups', () => {
    renderPanel({ faderHeight: 160, numAuxBuses: 1 })
    for (const name of ['Cam 1', 'Cam 2', 'Main', 'MON', 'Group 1', 'Group 2']) {
      const a = area(name)
      expect(a.style.height, name).toBe('160px')
      expect(a.className, name).toContain('flex-none')
      expect(a.className, name).not.toContain('flex-1')
      expect(a.className, name).not.toContain('min-h-[96px]')
      // Meter and fader are inside the capped area and follow its height.
      expect(a.querySelector('[data-meter]'), name).toBeTruthy()
      expect(a.querySelector('[data-nl-fader]'), name).toBeTruthy()
    }
  })

  it('with faderHeight, the AUX\'s own strip and its sends are capped too', () => {
    renderPanel({ faderHeight: 160, numAuxBuses: 1 })
    fireEvent.click(screen.getByRole('tab', { name: 'AUX 1' }))
    for (const name of ['AUX 1', 'Cam 1', 'Cam 2']) {
      expect(within(strip(name)).getByRole('slider'), name).toBeTruthy()
      expect(area(name).style.height, name).toBe('160px')
    }
  })

  it('without faderHeight, the fader area fills the strip as before', () => {
    renderPanel({ numAuxBuses: 1 })
    for (const name of ['Cam 1', 'Main', 'MON', 'Group 1']) {
      const a = area(name)
      expect(a.style.height, name).toBe('')
      expect(a.className, name).toContain('flex-1')
      expect(a.className, name).toContain('min-h-[96px]')
    }
    fireEvent.click(screen.getByRole('tab', { name: 'AUX 1' }))
    for (const name of ['AUX 1', 'Cam 1']) expect(area(name).style.height, name).toBe('')
  })

  it('keeps the dB marks on the cap\'s line at 160 px (they follow the area\'s height)', () => {
    renderPanel({ faderHeight: 160 })
    const f = area('Cam 1').querySelector<HTMLElement>('[data-nl-fader]')!
    expect(f.className).toContain('h-full')
    const asStyle = (top: string) => { const d = document.createElement('div'); d.style.top = top; return d.style.top }
    const marks = Array.from(f.querySelectorAll<HTMLElement>('[data-fader-mark]'))
    expect(marks).toHaveLength(FADER_TICKS.length)
    marks.forEach((m, i) => expect(m.style.top).toBe(asStyle(faderMarkTop(FADER_TICKS[i]!.pos))))
  })

  it('Main\'s loudness bar sits in the 160 px area beside the meter and fader, stretched to fit', () => {
    renderPanel({ faderHeight: 160, loudnessOn: true })
    const a = area('Main')
    expect(a.style.height).toBe('160px')
    const bar = a.querySelector<HTMLElement>('[data-loudness-bar]')!
    expect(bar).toBeTruthy()
    // Stretched with its margins inside the area; h-full plus margins would overflow it.
    expect(bar.className).toContain('self-stretch')
    expect(bar.className).not.toContain('h-full')
    expect(strip('Main').style.width).toBe(`${MAIN_LOUDNESS_WIDTH}px`)
  })
})
