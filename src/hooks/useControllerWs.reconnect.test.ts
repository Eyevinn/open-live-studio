// @vitest-environment jsdom
/**
 * Reconnecting the controller WS: a backend restart makes at least one attempt
 * close without opening, which must not end the retries.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { useToastStore } from '@/store/toast.store'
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
  drop(): void { this.readyState = 3; this.onclose?.() }
}

const messages = () => useToastStore.getState().toasts.map((t) => t.message)
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

async function mount(): Promise<FakeWebSocket> {
  renderHook(() => useControllerWs('prod-1'))
  await advance(0)
  return FakeWebSocket.instances[0]!
}

beforeEach(() => {
  vi.useFakeTimers()
  FakeWebSocket.instances = []
  vi.stubGlobal('WebSocket', FakeWebSocket)
  useToastStore.setState({ toasts: [] })
})

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('useControllerWs — reconnect', () => {
  it('keeps retrying when a reconnect attempt fails after a good connection', async () => {
    const first = await mount()
    act(() => first.open())
    act(() => first.drop())
    await advance(1000)
    act(() => FakeWebSocket.instances[1]!.drop()) // backend still down
    expect(messages()).toEqual(['Controller connection lost — reconnecting…'])

    await advance(2000)
    expect(FakeWebSocket.instances).toHaveLength(3)
    act(() => FakeWebSocket.instances[2]!.open())
    expect(messages()).toEqual([])
  })

  it('reports an expired session, without retrying, when the first attempt never opens', async () => {
    const first = await mount()
    act(() => first.drop())
    await advance(60_000)

    expect(FakeWebSocket.instances).toHaveLength(1)
    expect(messages()).toEqual(['Session expired — reload to sign in'])
  })
})
