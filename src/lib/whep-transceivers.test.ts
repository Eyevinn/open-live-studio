/**
 * Both WHEP clients must offer MAX_WHEP_AUDIO_TRACKS (8) recvonly audio
 * transceivers — PGM + MON + up to 6 AUX, Strom's WHEP limit (studio#303).
 * The audio track selectors are built from `stream.getAudioTracks().length`,
 * so a lower count hides AUX5/AUX6 from the multiviewer and PGM panel.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_WHEP_AUDIO_TRACKS, connectWhep } from './whep'
import { WhepClient } from './webrtc'

type Transceiver = { kind: string; init: RTCRtpTransceiverInit | undefined }

let created: FakePeerConnection[] = []

class FakePeerConnection {
  transceivers: Transceiver[] = []
  localDescription: RTCSessionDescriptionInit | null = null
  iceGatheringState: RTCIceGatheringState = 'complete'
  iceConnectionState: RTCIceConnectionState = 'connected'
  ontrack: ((e: RTCTrackEvent) => void) | null = null
  oniceconnectionstatechange: (() => void) | null = null
  onicecandidateerror: ((e: unknown) => void) | null = null
  onicecandidate: ((e: unknown) => void) | null = null
  onicegatheringstatechange: (() => void) | null = null
  constructor() { created.push(this) }
  addTransceiver(kind: string, init?: RTCRtpTransceiverInit) {
    this.transceivers.push({ kind, init })
  }
  async createOffer() { return { type: 'offer' as const, sdp: 'v=0\r\n' } }
  async setLocalDescription(d: RTCSessionDescriptionInit) { this.localDescription = d }
  async setRemoteDescription() {}
  close() {}
}

class FakeMediaStream {
  private tracks: unknown[] = []
  getTracks() { return this.tracks }
  addTrack(t: unknown) { this.tracks.push(t) }
}

function audioRecvonly(pc: FakePeerConnection) {
  return pc.transceivers.filter((t) => t.kind === 'audio' && t.init?.direction === 'recvonly')
}

beforeEach(() => {
  created = []
  vi.stubGlobal('RTCPeerConnection', FakePeerConnection)
  vi.stubGlobal('MediaStream', FakeMediaStream)
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/api/ice-servers')) return new Response(JSON.stringify({ iceServers: [] }), { status: 200 })
    return new Response('v=0\r\n', { status: 201, headers: { Location: 'https://strom.example/whep/res/1' } })
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('WHEP audio transceivers', () => {
  it('MAX_WHEP_AUDIO_TRACKS is 8 (PGM + MON + 6 AUX)', () => {
    expect(MAX_WHEP_AUDIO_TRACKS).toBe(8)
  })

  it('connectWhep offers 8 recvonly audio transceivers and one video', async () => {
    const { close } = await connectWhep('https://strom.example/whep/endpoint/1', [])
    expect(created).toHaveLength(1)
    const pc = created[0]!
    expect(audioRecvonly(pc)).toHaveLength(MAX_WHEP_AUDIO_TRACKS)
    expect(pc.transceivers.filter((t) => t.kind === 'video')).toHaveLength(1)
    close()
  })

  it('WhepClient offers 8 recvonly audio transceivers and one video', async () => {
    const onError = vi.fn()
    const client = new WhepClient('https://strom.example/whep/endpoint/1', { onError })
    expect(await client.connect()).toBe(true)
    expect(onError).not.toHaveBeenCalled()
    expect(created).toHaveLength(1)
    const pc = created[0]!
    expect(audioRecvonly(pc)).toHaveLength(MAX_WHEP_AUDIO_TRACKS)
    expect(pc.transceivers.filter((t) => t.kind === 'video')).toHaveLength(1)
    client.close()
  })
})
