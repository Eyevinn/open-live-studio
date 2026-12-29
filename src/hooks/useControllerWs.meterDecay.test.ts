// @vitest-environment jsdom
/**
 * `METER_DATA` from the controller WS with the peak hold (OL-126b, studio#377;
 * backend open-live#752): `decay` is stored when it is an array of numbers,
 * and left out otherwise (older backends do not send it).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { useAudioStore } from '@/store/audio.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useControllerWs } from './useControllerWs'

vi.mock('@/lib/sat', () => ({
  getApiToken: () => Promise.resolve(undefined),
  wsAuthProtocols: () => undefined,
}))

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

const PID = 'prod-1'

async function connect(): Promise<FakeWebSocket> {
  renderHook(() => useControllerWs(PID))
  await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
  const ws = FakeWebSocket.instances[0]!
  act(() => ws.open())
  return ws
}

const meter = (extra: Record<string, unknown> = {}) => ({ type: 'METER_DATA', elementId: 'ch1', peak: [-20, -30], rms: [-25, -35], ...extra })

beforeEach(() => {
  FakeWebSocket.instances = []
  vi.stubGlobal('WebSocket', FakeWebSocket)
  sessionStorage.clear()
  useAudioStore.setState({ meters: {} })
  useProductionsStore.setState({
    productions: [{ id: PID, name: 'Show', status: 'active', sources: [], graphicAssignments: [], outputAssignments: [] } as Production],
  })
})

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('useControllerWs — METER_DATA decay', () => {
  it('stores decay when it is an array of numbers', async () => {
    const ws = await connect()
    act(() => ws.receive(meter({ decay: [-8, -12] })))
    expect(useAudioStore.getState().meters['ch1']).toMatchObject({ peak: [-20, -30], decay: [-8, -12] })
  })

  it('stores the meter without decay when it is missing or not numbers', async () => {
    const ws = await connect()
    for (const extra of [{}, { decay: 'x' }, { decay: [-8, 'x'] }, { decay: null }]) {
      act(() => ws.receive(meter(extra)))
      const m = useAudioStore.getState().meters['ch1']!
      expect(m.peak).toEqual([-20, -30])
      expect(m.decay).toBeUndefined()
    }
  })
})
