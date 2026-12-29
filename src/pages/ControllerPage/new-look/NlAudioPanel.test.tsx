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
import { NlAudioPanel } from './NlAudioPanel'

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
