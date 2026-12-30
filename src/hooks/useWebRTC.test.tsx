// @vitest-environment jsdom
/**
 * The multiviewer WHEP player (also used by PanePage pop-outs) must fetch the
 * API token on every connect, not once per mount (#396). The SAT lives ~1 h;
 * a reconnect after that with the mount-time token is rejected, so the viewer
 * stayed on SIGNAL LOST until the page was reloaded.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { useWebRTC } from '@/hooks/useWebRTC'
import { useViewerStore } from '@/store/viewer.store'

const h = vi.hoisted(() => {
  type Callbacks = {
    onConnected?: () => void
    onDisconnected?: () => void
    onError?: (msg: string) => void
  }
  class FakeWhepClient {
    static instances: FakeWhepClient[] = []
    connected = false
    closed = false
    constructor(
      public readonly endpoint: string,
      public readonly callbacks: Callbacks,
      public readonly options: { authToken?: string },
    ) { FakeWhepClient.instances.push(this) }
    async connect(): Promise<boolean> { return true }
    async disconnect(): Promise<void> { this.closed = true }
    close(): void { this.closed = true }
    isConnected(): boolean { return this.connected }
    isActive(): boolean { return false }
  }
  return { FakeWhepClient, getApiToken: vi.fn<() => Promise<string | undefined>>() }
})

vi.mock('@/lib/webrtc', () => ({ WhepClient: h.FakeWhepClient }))
vi.mock('@/lib/sat', () => ({ getApiToken: h.getApiToken }))

const URL = 'https://strom.example/whep/multiview'
const state = () => useViewerStore.getState().connectionState
const last = () => h.FakeWhepClient.instances.at(-1)!
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

/** Fail every attempt until the retry budget is spent and the viewer shows SIGNAL LOST. */
async function exhaustRetries() {
  for (let i = 0; i < 5; i++) {
    act(() => { last().callbacks.onError?.('rejected') })
    if (i < 4) await advance(3000)
  }
  expect(state()).toBe('failed')
}

beforeEach(() => {
  vi.useFakeTimers()
  h.FakeWhepClient.instances = []
  h.getApiToken.mockReset()
  h.getApiToken.mockResolvedValueOnce('tokA').mockResolvedValue('tokB')
  useViewerStore.getState().disconnect()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('useWebRTC token refresh (#396)', () => {
  it('uses a freshly fetched token for every reconnect and recovers from failed via the watchdog', async () => {
    renderHook(() => useWebRTC(URL))
    await flush()
    expect(h.FakeWhepClient.instances).toHaveLength(1)
    expect(last().options.authToken).toBe('tokA')
    act(() => { last().callbacks.onConnected?.() })
    expect(state()).toBe('connected')

    // Video drops; the 5 s ICE watchdog reconnects with a new token.
    act(() => { last().callbacks.onDisconnected?.() })
    await advance(5000)
    expect(h.FakeWhepClient.instances).toHaveLength(2)
    expect(h.FakeWhepClient.instances[0]!.closed).toBe(true)
    expect(last().options.authToken).toBe('tokB')

    await exhaustRetries()
    const before = h.FakeWhepClient.instances.length
    await advance(30_000)
    expect(h.FakeWhepClient.instances).toHaveLength(before + 1)
    expect(last().options.authToken).toBe('tokB')
    act(() => { last().callbacks.onConnected?.() })
    expect(state()).toBe('connected')
    expect(h.getApiToken.mock.calls.length).toBe(h.FakeWhepClient.instances.length)
  })

  it('recovers from failed when the browser comes back online', async () => {
    renderHook(() => useWebRTC(URL))
    await flush()
    expect(last().options.authToken).toBe('tokA')
    await exhaustRetries()

    const before = h.FakeWhepClient.instances.length
    act(() => { window.dispatchEvent(new Event('online')) })
    await flush()
    expect(h.FakeWhepClient.instances).toHaveLength(before + 1)
    expect(last().options.authToken).toBe('tokB')
    act(() => { last().callbacks.onConnected?.() })
    expect(state()).toBe('connected')
  })

  it('does not open a client when unmounted while the token is still being fetched', async () => {
    let resolve: (t: string) => void = () => {}
    h.getApiToken.mockReset()
    h.getApiToken.mockReturnValue(new Promise((r) => { resolve = r }))
    const { unmount } = renderHook(() => useWebRTC(URL))
    unmount()
    resolve('tokA')
    await flush()
    expect(h.FakeWhepClient.instances).toHaveLength(0)
  })
})
