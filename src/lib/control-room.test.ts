/**
 * Control room helpers and the one live picture (OL-115, studio#318; spec
 * open-live docs/specs/ol-115-control-room.md §4): close after 30 s not
 * watchable, no reconnect for a shorter break, DELETE before the next POST,
 * retries after 3, 6 and 12 s, and at most 4 POSTs a minute.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CARD_PICTURE_CLOSE_AFTER_MS, ControlRoomPicture, formatRunningFor, outputHealth, pickPlayingCard,
  type PictureClient, type PictureClientCallbacks, type PictureState,
} from './control-room'
import type { OutputError } from './api'

describe('formatRunningFor', () => {
  const start = '2026-12-29T18:30:00.000Z'
  const at = (iso: string) => Date.parse(iso)
  it('is H:MM:SS since startedAt', () => {
    expect(formatRunningFor(start, at('2026-12-29T19:53:45.900Z'))).toBe('1:23:45')
    expect(formatRunningFor(start, at('2026-12-29T18:30:09.000Z'))).toBe('0:00:09')
  })
  it('is clamped at 0 when the browser clock is behind', () => {
    expect(formatRunningFor(start, at('2026-12-29T18:29:00.000Z'))).toBe('0:00:00')
  })
  it('is null without a usable startedAt (no duration shown)', () => {
    expect(formatRunningFor(undefined, Date.now())).toBeNull()
    expect(formatRunningFor('not a date', Date.now())).toBeNull()
  })
})

describe('outputHealth', () => {
  const outputs = [{ id: 'o1', name: 'Website' }, { id: 'o2', name: 'Partner feed' }, { id: 'o3', name: 'Archive' }]
  const error = (outputId: string, text: string): OutputError => ({
    outputId, outputType: 'mpegtssrt', outputName: `${outputId} at activation`, mixerInput: null, sourceId: null, sourceName: null,
    state: 'error', firstAt: '2026-12-29T18:00:00Z', lastAt: '2026-12-29T18:01:00Z', count: 1, error: text,
  })
  it('says how many run when no error is known', () => {
    expect(outputHealth({ outputAssignments: [{ outputId: 'o1' }, { outputId: 'o2' }, { outputId: '__whep__' }] }, outputs).text).toBe('3 running')
    expect(outputHealth({ outputAssignments: [] }, outputs).text).toBe('None')
  })
  it('says "1 of N has a problem" and names the output with its error', () => {
    const h = outputHealth({
      outputAssignments: [{ outputId: 'o1' }, { outputId: 'o2' }, { outputId: 'o3' }, { outputId: '__whep__' }],
      outputErrors: [error('o2', 'Cannot connect to the receiver')],
    }, outputs)
    expect(h.text).toBe('1 of 4 has a problem')
    expect(h.problems).toEqual([{ outputId: 'o2', name: 'Partner feed', error: 'Cannot connect to the receiver', linkable: true }])
  })
  it('does not link the virtual WHEP output, which has no catalogue entry', () => {
    const h = outputHealth({ outputAssignments: [{ outputId: '__whep__' }, { outputId: 'o1' }], outputErrors: [error('__whep__', 'x'), error('o1', 'y')] }, outputs)
    expect(h.text).toBe('2 of 2 have a problem')
    expect(h.problems.find((p) => p.outputId === '__whep__')).toMatchObject({ linkable: false, name: '__whep__ at activation' })
  })
})

describe('pickPlayingCard', () => {
  it('plays the user choice while it runs, else the selected production, else the first', () => {
    expect(pickPlayingCard(['a', 'b', 'c'], 'c', 'b')).toBe('c')
    expect(pickPlayingCard(['a', 'b'], 'gone', 'b')).toBe('b')
    expect(pickPlayingCard(['a', 'b'], null, 'not-running')).toBe('a')
    expect(pickPlayingCard([], 'a', 'a')).toBeNull()
  })
})

// ---------------------------------------------------------------------------

interface FakeClient extends PictureClient {
  endpoint: string
  callbacks: PictureClientCallbacks
  connected: boolean
  closed: boolean
}

function setup() {
  const log: string[] = []
  const clients: FakeClient[] = []
  const states: PictureState[] = []
  const factory = (endpoint: string, callbacks: PictureClientCallbacks): PictureClient => {
    const client: FakeClient = {
      endpoint, callbacks, connected: false, closed: false,
      connect: vi.fn(async () => { log.push(`POST ${endpoint}`); client.connected = true; return true }),
      disconnect: vi.fn(async () => { log.push(`DELETE ${endpoint}`); client.closed = true }),
    }
    clients.push(client)
    return client
  }
  const picture = new ControlRoomPicture(factory, (s) => states.push(s))
  const live = () => clients.filter((c) => c.connected && !c.closed)
  const last = () => states[states.length - 1]
  return { picture, clients, log, live, last }
}

/** Lets the queued connect (after the previous DELETE) run. */
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve() }

describe('ControlRoomPicture', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('connects only once the card is watchable', async () => {
    const { picture, clients, last } = setup()
    picture.setTarget('p1', 'https://whep/p1')
    await flush()
    expect(clients).toHaveLength(0)
    expect(last()?.status).toBe('waiting')
    picture.setWatchable(true)
    await flush()
    expect(clients).toHaveLength(1)
    clients[0]!.callbacks.onConnected()
    expect(last()?.status).toBe('playing')
  })

  it('pauses at once when not watchable and closes the stream (DELETE) after 30 s', async () => {
    const { picture, clients, last } = setup()
    picture.setWatchable(true)
    picture.setTarget('p1', 'https://whep/p1')
    await flush()
    clients[0]!.callbacks.onConnected()

    picture.setWatchable(false)
    expect(last()?.status).toBe('paused')
    vi.advanceTimersByTime(CARD_PICTURE_CLOSE_AFTER_MS - 1)
    expect(clients[0]!.disconnect).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(clients[0]!.disconnect).toHaveBeenCalledTimes(1)
    expect(last()?.status).toBe('waiting')

    // Watchable again after the close: a new session.
    picture.setWatchable(true)
    await flush()
    expect(clients).toHaveLength(2)
  })

  it('does not reconnect after a break shorter than 30 s', async () => {
    const { picture, clients, last } = setup()
    picture.setWatchable(true)
    picture.setTarget('p1', 'https://whep/p1')
    await flush()
    clients[0]!.callbacks.onVideoTrack(new MediaStreamStub() as unknown as MediaStream)
    clients[0]!.callbacks.onConnected()

    picture.setWatchable(false)
    vi.advanceTimersByTime(29_000)
    picture.setWatchable(true)
    await flush()
    vi.advanceTimersByTime(60_000)
    expect(clients).toHaveLength(1)
    expect(clients[0]!.disconnect).not.toHaveBeenCalled()
    expect(last()?.status).toBe('playing')
  })

  it('switching cards sends the DELETE before the next POST, so only one session exists', async () => {
    const { picture, log, live } = setup()
    picture.setWatchable(true)
    picture.setTarget('p1', 'https://whep/p1')
    await flush()
    expect(live()).toHaveLength(1)

    picture.setTarget('p2', 'https://whep/p2')
    await flush()
    expect(log).toEqual(['POST https://whep/p1', 'DELETE https://whep/p1', 'POST https://whep/p2'])
    expect(live().map((c) => c.endpoint)).toEqual(['https://whep/p2'])
  })

  it('closes at once when the production stops and on dispose', async () => {
    const { picture, clients, last } = setup()
    picture.setWatchable(true)
    picture.setTarget('p1', 'https://whep/p1')
    await flush()
    picture.setTarget(null, null)
    expect(clients[0]!.disconnect).toHaveBeenCalledTimes(1)
    expect(last()?.status).toBe('idle')

    picture.setTarget('p2', 'https://whep/p2')
    await flush()
    picture.dispose()
    expect(clients[1]!.disconnect).toHaveBeenCalledTimes(1)
  })

  it('retries a lost picture after 3, 6 and 12 s, then shows Retry', async () => {
    const { picture, clients, last } = setup()
    picture.setWatchable(true)
    picture.setTarget('p1', 'https://whep/p1')
    await flush()

    clients[0]!.callbacks.onError('WHEP 429: Too Many Requests')
    expect(last()?.status).toBe('lost')
    vi.advanceTimersByTime(2_999); await flush()
    expect(clients).toHaveLength(1)
    vi.advanceTimersByTime(1); await flush()
    expect(clients).toHaveLength(2)

    clients[1]!.callbacks.onError('ICE connection failed')
    vi.advanceTimersByTime(6_000); await flush()
    expect(clients).toHaveLength(3)

    clients[2]!.callbacks.onError('ICE connection failed')
    vi.advanceTimersByTime(12_000); await flush()
    expect(clients).toHaveLength(4)

    clients[3]!.callbacks.onError('ICE connection failed')
    expect(last()?.status).toBe('failed')
    vi.advanceTimersByTime(120_000); await flush()
    expect(clients).toHaveLength(4)
    // Each failed session was closed before the next one.
    expect(clients.slice(0, 4).every((c) => c.closed)).toBe(true)

    picture.retry()
    await flush()
    expect(clients).toHaveLength(5)
  })

  it('treats ICE disconnected for more than 5 s as lost', async () => {
    const { picture, clients, last } = setup()
    picture.setWatchable(true)
    picture.setTarget('p1', 'https://whep/p1')
    await flush()
    clients[0]!.callbacks.onConnected()
    clients[0]!.callbacks.onDisconnected()
    vi.advanceTimersByTime(4_000)
    clients[0]!.callbacks.onConnected()
    vi.advanceTimersByTime(10_000)
    expect(last()?.status).toBe('playing')

    clients[0]!.callbacks.onDisconnected()
    vi.advanceTimersByTime(5_000)
    expect(last()?.status).toBe('lost')
    expect(clients[0]!.disconnect).toHaveBeenCalled()
  })

  it('sends at most 4 WHEP POSTs a minute', async () => {
    const { picture, clients } = setup()
    picture.setWatchable(true)
    for (let i = 0; i < 6; i++) {
      picture.setTarget(`p${i % 2}`, `https://whep/p${i % 2}`)
      await flush()
    }
    expect(clients).toHaveLength(4)
    vi.advanceTimersByTime(60_000); await flush()
    expect(clients).toHaveLength(5)
  })

  it('shows "connecting", not "paused", while waiting out the POST limit and not watchable', async () => {
    const { picture, clients, last } = setup()
    picture.setWatchable(true)
    for (let i = 0; i < 5; i++) {
      picture.setTarget(`p${i % 2}`, `https://whep/p${i % 2}`)
      await flush()
    }
    expect(clients).toHaveLength(4)
    expect(last()?.status).toBe('connecting')
    picture.setWatchable(false)
    expect(last()?.status).toBe('connecting')
    picture.setWatchable(true)
    expect(last()?.status).toBe('connecting')
    vi.advanceTimersByTime(60_000); await flush()
    expect(clients).toHaveLength(5)
  })
})

/** Just enough of MediaStream for the controller (node has none). */
class MediaStreamStub {
  onaddtrack: (() => void) | null = null
  getAudioTracks() { return [] }
}
