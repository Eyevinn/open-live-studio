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

  it('Settings opens the AFV fade times', () => {
    const onOpenFadeTimes = vi.fn()
    renderPanel({ onOpenFadeTimes })
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    fireEvent.click(screen.getByRole('button', { name: 'AFV fade times' }))
    expect(onOpenFadeTimes).toHaveBeenCalled()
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
