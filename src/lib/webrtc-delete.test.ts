/**
 * A WHEP session the server created must get its DELETE even when WhepClient
 * gives up on it itself (studio#355 review): the ICE-connect watchdog and a
 * failure after the POST used to close() first, which dropped the resource URL,
 * so a caller's following disconnect() — the control room's ProxiedWhepClient
 * awaits the in-flight connect first — sent nothing and leaked the session.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WhepClient } from './webrtc'

const RESOURCE = 'https://strom.example/whep/res/1'

class FakePeerConnection {
  localDescription: RTCSessionDescriptionInit | null = null
  iceGatheringState: RTCIceGatheringState = 'complete'
  iceConnectionState: RTCIceConnectionState = 'checking'
  ontrack: ((e: RTCTrackEvent) => void) | null = null
  oniceconnectionstatechange: (() => void) | null = null
  onicecandidateerror: ((e: unknown) => void) | null = null
  onicecandidate: ((e: unknown) => void) | null = null
  onicegatheringstatechange: (() => void) | null = null
  static failRemote = false
  addTransceiver() {}
  async createOffer() { return { type: 'offer' as const, sdp: 'v=0\r\n' } }
  async setLocalDescription(d: RTCSessionDescriptionInit) { this.localDescription = d }
  async setRemoteDescription() { if (FakePeerConnection.failRemote) throw new Error('bad answer') }
  close() {}
}

class FakeMediaStream {
  getTracks() { return [] }
  addTrack() {}
}

let fetchMock: ReturnType<typeof vi.fn>
const deletes = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'DELETE')

beforeEach(() => {
  vi.useFakeTimers()
  FakePeerConnection.failRemote = false
  vi.stubGlobal('RTCPeerConnection', FakePeerConnection)
  vi.stubGlobal('MediaStream', FakeMediaStream)
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/api/ice-servers')) return new Response(JSON.stringify({ iceServers: [] }), { status: 200 })
    if (init?.method === 'DELETE') return new Response(null, { status: 200 })
    return new Response('v=0\r\n', { status: 201, headers: { Location: RESOURCE } })
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** Like the control room's ProxiedWhepClient: onError → disconnect(), after the in-flight connect settles. */
function clientThatDisconnectsOnError() {
  let connecting: Promise<boolean> = Promise.resolve(false)
  let disconnected: Promise<void> | null = null
  const client: WhepClient = new WhepClient('https://strom.example/whep/pgm', {
    onError: () => {
      disconnected = (async () => { await connecting; await client.disconnect() })()
    },
  })
  return {
    client,
    connect: () => { connecting = client.connect(); return connecting },
    disconnected: () => disconnected,
  }
}

describe('WhepClient DELETE after its own failure', () => {
  it('ICE timeout → DELETE sent', async () => {
    const c = clientThatDisconnectsOnError()
    await expect(c.connect()).resolves.toBe(true)
    expect(deletes()).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(c.disconnected()).not.toBeNull()
    await c.disconnected()
    expect(deletes()).toHaveLength(1)
    expect(deletes()[0]![0]).toBe(RESOURCE)
  })

  it('setRemoteDescription throws after the POST → DELETE sent', async () => {
    FakePeerConnection.failRemote = true
    const c = clientThatDisconnectsOnError()
    await expect(c.connect()).resolves.toBe(false)
    await c.disconnected()
    expect(deletes()).toHaveLength(1)
    expect(deletes()[0]![0]).toBe(RESOURCE)
  })

  it('sends the DELETE only once', async () => {
    const c = clientThatDisconnectsOnError()
    await c.connect()
    await vi.advanceTimersByTimeAsync(15_000)
    await c.disconnected()
    await c.client.disconnect()
    expect(deletes()).toHaveLength(1)
  })

  it('close() alone still sends no DELETE (PgmPreview keeps Strom warm on reconnect)', async () => {
    const client = new WhepClient('https://strom.example/whep/pgm', {})
    await client.connect()
    await vi.advanceTimersByTimeAsync(15_000)
    client.close()
    await vi.advanceTimersByTimeAsync(0)
    expect(deletes()).toHaveLength(0)
  })
})
