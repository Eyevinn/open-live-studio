// @vitest-environment jsdom
/**
 * Mute and fader stay the same in the main window and the audio pop-out
 * (OL-114, #317). Each window has its own controller WebSocket; a change made
 * in one is sent to the server, which broadcasts the new state to every
 * connection, so the other window's panel follows it. Nothing is shared
 * between the windows directly.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { useAudioStore } from '@/store/audio.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useControllerWs } from '@/hooks/useControllerWs'
import type { ApiAudioElement } from '@/lib/api'
import { NlAudioPanel } from './NlAudioPanel'

vi.mock('@/lib/sat', () => ({
  getApiToken: () => Promise.resolve(undefined),
  wsAuthProtocols: () => undefined,
}))

class FakeWebSocket {
  static readonly OPEN = 1
  static instances: FakeWebSocket[] = []
  readyState = 0
  sent: unknown[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor(public url: string) { FakeWebSocket.instances.push(this) }
  send(data: string): void { this.sent.push(JSON.parse(data)) }
  close(): void { this.readyState = 3 }
  open(): void { this.readyState = 1; this.onopen?.() }
  receive(frame: Record<string, unknown>): void { this.onmessage?.({ data: JSON.stringify(frame) }) }
}

const PID = 'prod-1'
const ELEMENTS: ApiAudioElement[] = [
  { id: 'main', blockId: 'b', elementId: 'main', label: 'MAIN', mixerInput: null },
  { id: 'ch1', blockId: 'b', elementId: 'ch1', label: 'Cam 1', mixerInput: 'video_in_0' },
]
const audioInitial = useAudioStore.getState()

beforeEach(() => {
  FakeWebSocket.instances = []
  vi.stubGlobal('WebSocket', FakeWebSocket)
  sessionStorage.clear()
  localStorage.clear()
  useAudioStore.setState(audioInitial, true)
  useAudioStore.getState().setElements(ELEMENTS, PID)
  useProductionsStore.setState({
    productions: [{ id: PID, name: 'Show', status: 'active', sources: [], graphicAssignments: [], outputAssignments: [] } as Production],
  })
})

afterEach(() => {
  cleanup()
  useAudioStore.setState(audioInitial, true)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** This window's controller connection, as the audio pop-out (or the main window) holds it. */
async function connect(): Promise<{ ws: FakeWebSocket; send: (msg: Parameters<ReturnType<typeof useControllerWs>>[0]) => void }> {
  const { result } = renderHook(() => useControllerWs(PID))
  await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
  const ws = FakeWebSocket.instances[0]!
  act(() => ws.open())
  return { ws, send: result.current }
}

const cam = () => within(screen.getByRole('group', { name: 'Cam 1' }))

describe('mute and fader between windows', () => {
  it('a mute or fader change made in the other window shows here', async () => {
    const { ws, send } = await connect()
    render(<NlAudioPanel send={send} onHide={() => {}} />)
    expect(cam().getByRole('button', { name: 'On' }).getAttribute('aria-pressed')).toBe('true')

    // The other window muted Cam 1 and pulled its fader down: the server broadcasts both.
    act(() => ws.receive({ type: 'AUDIO_STATE', elementId: 'ch1', property: 'mute', value: true }))
    act(() => ws.receive({ type: 'AUDIO_STATE', elementId: 'ch1', property: 'volume', value: 0 }))
    expect(cam().getByRole('button', { name: 'On' }).getAttribute('aria-pressed')).toBe('false')
    expect(cam().getByLabelText('Cam 1 fader').getAttribute('aria-valuetext')).toBe('-∞ dB')

    act(() => ws.receive({ type: 'AUDIO_STATE', elementId: 'ch1', property: 'mute', value: false }))
    expect(cam().getByRole('button', { name: 'On' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('a change made here goes to the server, which the other window follows', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { ws, send } = await connect()
    render(<NlAudioPanel send={send} onHide={() => {}} />)
    fireEvent.click(cam().getByRole('button', { name: 'On' }))
    fireEvent.change(cam().getByLabelText('Cam 1 fader'), { target: { value: '0' } })
    act(() => { vi.advanceTimersByTime(100) })
    expect(ws.sent).toContainEqual(expect.objectContaining({ type: 'AUDIO_SET', elementId: 'ch1', property: 'mute', value: true }))
    expect(ws.sent).toContainEqual(expect.objectContaining({ type: 'AUDIO_SET', elementId: 'ch1', property: 'volume', value: 0 }))
  })
})
