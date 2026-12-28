// @vitest-environment jsdom
/**
 * New-look multiviewer and PGM panels (OL-110, #313).
 *
 * The WHEP client and the Web Audio graph are faked, so these tests count real
 * connection attempts: choosing sound in "Listen to" must not create, close or
 * disconnect a WHEP client, and must not swap the stream on the video element.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useWebRTC } from '@/hooks/useWebRTC'
import { useViewerStore } from '@/store/viewer.store'
import { useProductionStore } from '@/store/production.store'
import { ProgramPreview } from '../ProgramPreview'
import { NlMultiviewerPanel, NlPgmPanel } from './MonitorPanels'

const h = vi.hoisted(() => {
  class FakeTrack {
    constructor(public readonly id: string, public readonly kind: 'audio' | 'video') {}
    stop(): void {}
  }
  class FakeMediaStream {
    onaddtrack: ((e: { track: FakeTrack }) => void) | null = null
    constructor(public readonly tracks: FakeTrack[] = []) {}
    getAudioTracks(): FakeTrack[] { return this.tracks.filter((t) => t.kind === 'audio') }
    getVideoTracks(): FakeTrack[] { return this.tracks.filter((t) => t.kind === 'video') }
    getTracks(): FakeTrack[] { return this.tracks }
  }
  type Callbacks = {
    onVideoTrack?: (stream: MediaStream) => void
    onConnected?: () => void
    onDisconnected?: () => void
    onError?: (msg: string) => void
  }
  class FakeWhepClient {
    static instances: FakeWhepClient[] = []
    static audioTracks = 4
    /** When set, connect() waits until `finishConnect()` is called (a slow first connect). */
    static deferConnect = false
    finishConnect: (() => void) | null = null
    closeCalls = 0
    disconnectCalls = 0
    connectCalls = 0
    stream: FakeMediaStream | null = null
    private live = false
    constructor(public readonly endpoint: string, public readonly callbacks: Callbacks = {}) {
      FakeWhepClient.instances.push(this)
    }
    async connect(): Promise<boolean> {
      this.connectCalls++
      if (FakeWhepClient.deferConnect) await new Promise<void>((resolve) => { this.finishConnect = resolve })
      const n = FakeWhepClient.instances.length
      this.stream = new FakeMediaStream([
        new FakeTrack(`v${n}`, 'video'),
        ...Array.from({ length: FakeWhepClient.audioTracks }, (_, i) => new FakeTrack(`a${n}-${i}`, 'audio')),
      ])
      this.callbacks.onVideoTrack?.(this.stream as unknown as MediaStream)
      this.live = true
      this.callbacks.onConnected?.()
      return true
    }
    close(): void { this.closeCalls++; this.live = false }
    async disconnect(): Promise<void> { this.disconnectCalls++; this.live = false }
    isConnected(): boolean { return this.live }
    isActive(): boolean { return this.live }
  }
  /** Web Audio stand-in: records which track feeds which gain node. */
  interface Route { trackId: string; gain: { value: number }; connected: boolean }
  const routes: Route[] = []
  class FakeAudioContext {
    static created = 0
    state = 'running'
    destination = {}
    constructor() { FakeAudioContext.created++ }
    createMediaStreamSource(ms: FakeMediaStream) {
      const trackId = ms.getTracks()[0]?.id ?? '?'
      return {
        trackId,
        connect(gainNode: { route: Route }) { gainNode.route.trackId = trackId },
        disconnect() {},
      }
    }
    createGain() {
      const route: Route = { trackId: '?', gain: { value: 1 }, connected: false }
      routes.push(route)
      return {
        route,
        gain: route.gain,
        connect() { route.connected = true },
        disconnect() { route.connected = false },
      }
    }
    resume(): Promise<void> { return Promise.resolve() }
    close(): Promise<void> { return Promise.resolve() }
  }
  return { FakeTrack, FakeMediaStream, FakeWhepClient, FakeAudioContext, routes }
})

vi.mock('@/lib/webrtc', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/webrtc')>()),
  WhepClient: h.FakeWhepClient,
}))
vi.mock('@/lib/sat', () => ({ getApiToken: vi.fn(async () => undefined) }))

/** Tracks heard right now: connected gain nodes with gain 1. */
const heard = () => h.routes.filter((r) => r.connected && r.gain.value === 1).map((r) => r.trackId)

const MV_URL = 'https://strom.example/whep/multiview'
const PGM_URL = 'https://strom.example/whep/pgm'

function Mv({ url = MV_URL, onSetOvl = () => {} }: { url?: string; onSetOvl?: (a: number) => void }) {
  // As in ControllerPage: the multiviewer connection is keyed on the URL alone.
  useWebRTC(url)
  return (
    <NlMultiviewerPanel
      multiviewerUrl={url}
      channels={[{ label: 'PGM', url: PGM_URL }]}
      selectedUrl={undefined}
      onSelectUrl={() => {}}
      isFullscreen={false}
      onFullscreen={() => {}}
      onHide={() => {}}
      onSetOvl={onSetOvl}
    />
  )
}

function Pgm({ onFullscreen = () => {} }: { onFullscreen?: () => void }) {
  return (
    <NlPgmPanel
      channels={[{ label: 'PGM', url: PGM_URL }]}
      selectedUrl={undefined}
      onSelectUrl={() => {}}
      isFullscreen={false}
      onFullscreen={onFullscreen}
      onHide={() => {}}
    />
  )
}

function videoOf(container: HTMLElement): HTMLVideoElement {
  const el = container.querySelector('video')
  if (!el) throw new Error('no video element')
  return el
}

/** jsdom never decodes frames; report a size and fire the event the previews listen for. */
function decodeFrames(container: HTMLElement) {
  act(() => { videoOf(container).dispatchEvent(new Event('loadedmetadata')) })
}

function choose(name: RegExp, label: string) {
  const select = screen.getByRole('combobox', { name })
  const option = Array.from((select as HTMLSelectElement).options).find((o) => o.textContent === label)
  if (!option) throw new Error(`no option ${label}`)
  fireEvent.change(select, { target: { value: option.value } })
}

beforeEach(() => {
  h.FakeWhepClient.instances = []
  h.FakeWhepClient.audioTracks = 4
  h.FakeWhepClient.deferConnect = false
  h.FakeAudioContext.created = 0
  h.routes.length = 0
  vi.stubGlobal('MediaStream', h.FakeMediaStream)
  vi.stubGlobal('AudioContext', h.FakeAudioContext)
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve())
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get: () => 1280 })
  useViewerStore.getState().disconnect()
  useProductionStore.setState({ tBarPosition: 1 })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe.each([
  ['multiviewer', () => <Mv />, /listen to, multiviewer/i],
  ['program', () => <Pgm />, /listen to, program/i],
] as const)('%s panel: Listen to', (_name, ui, listenName) => {
  it('starts with the sound off and plays nothing', async () => {
    const { container } = render(ui())
    await waitFor(() => expect(h.FakeWhepClient.instances).toHaveLength(1))
    expect((screen.getByRole('combobox', { name: listenName }) as HTMLSelectElement).value).toBe('off')
    expect(videoOf(container).muted).toBe(true)
    expect(heard()).toEqual([])
  })

  it('offers Off, Program, Monitor and each AUX the stream carries', async () => {
    render(ui())
    await waitFor(() => expect(screen.getAllByRole('option', { name: 'AUX 2' })).toHaveLength(1))
    const select = screen.getByRole('combobox', { name: listenName }) as HTMLSelectElement
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['Off', 'Program', 'Monitor', 'AUX 1', 'AUX 2'])
  })

  it('plays exactly the chosen track, one choice turning the sound on', async () => {
    render(ui())
    await waitFor(() => expect(screen.getAllByRole('option', { name: 'AUX 2' })).toHaveLength(1))
    const n = h.FakeWhepClient.instances.length

    choose(listenName, 'Monitor')
    expect(heard()).toEqual([`a${n}-1`])
    choose(listenName, 'AUX 1')
    expect(heard()).toEqual([`a${n}-2`])
    choose(listenName, 'Program')
    expect(heard()).toEqual([`a${n}-0`])
    choose(listenName, 'Off')
    expect(heard()).toEqual([])
  })

  it('does not reconnect the video when the sound is chosen', async () => {
    const { container } = render(ui())
    await waitFor(() => expect(screen.getAllByRole('option', { name: 'AUX 2' })).toHaveLength(1))
    const [client] = h.FakeWhepClient.instances
    const stream = videoOf(container).srcObject

    for (const label of ['Program', 'Monitor', 'AUX 1', 'AUX 2', 'Off', 'Monitor']) choose(listenName, label)

    expect(h.FakeWhepClient.instances).toHaveLength(1)
    expect(client!.connectCalls).toBe(1)
    expect(client!.closeCalls).toBe(0)
    expect(client!.disconnectCalls).toBe(0)
    expect(videoOf(container).srcObject).toBe(stream)
  })

  it('unmutes the video element itself for a single-track stream, inside the click', async () => {
    h.FakeWhepClient.audioTracks = 1
    const { container } = render(ui())
    await waitFor(() => expect(h.FakeWhepClient.instances).toHaveLength(1))
    choose(listenName, 'Program')
    expect(videoOf(container).muted).toBe(false)
    expect(h.FakeAudioContext.created).toBe(0)
    choose(listenName, 'Off')
    expect(videoOf(container).muted).toBe(true)
  })
})

describe('multiviewer: sound chosen before every track has arrived', () => {
  it('mutes the element again when more tracks arrive, so only the chosen track plays', async () => {
    // The stream first reports one audio track; the rest arrive through onaddtrack
    // (useWebRTC updates audioTrackCount from there, without a new stream).
    h.FakeWhepClient.audioTracks = 1
    const { container } = render(<Mv />)
    await waitFor(() => expect(useViewerStore.getState().audioTrackCount).toBe(1))
    choose(/listen to, multiviewer/i, 'Program')
    expect(videoOf(container).muted).toBe(false)

    const stream = h.FakeWhepClient.instances[0]!.stream!
    act(() => {
      for (const id of ['a1-1', 'a1-2', 'a1-3']) {
        const track = new h.FakeTrack(id, 'audio')
        stream.tracks.push(track)
        stream.onaddtrack?.({ track })
      }
    })
    expect(useViewerStore.getState().audioTrackCount).toBe(4)
    expect(videoOf(container).muted).toBe(true)
    expect(heard()).toEqual(['a1-0'])
  })
})

describe('the two panels', () => {
  it('choose their sound separately', async () => {
    render(<><Mv /><Pgm /></>)
    await waitFor(() => expect(screen.getAllByRole('option', { name: 'AUX 2' })).toHaveLength(2))
    choose(/listen to, multiviewer/i, 'Monitor')
    expect((screen.getByRole('combobox', { name: /listen to, program/i }) as HTMLSelectElement).value).toBe('off')
  })

  it('only the multiviewer has Labels', () => {
    render(<><Mv /><Pgm /></>)
    expect(screen.getAllByRole('button', { name: /^labels/i })).toHaveLength(1)
    expect(screen.getByRole('button', { name: /^labels/i }).closest('section')?.querySelector('h2')?.textContent).toBe('Multiviewer')
  })

  it('both have full screen', () => {
    const onFullscreen = vi.fn()
    render(<><Mv /><Pgm onFullscreen={onFullscreen} /></>)
    expect(screen.getByRole('button', { name: 'Full screen, multiviewer' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Full screen, program' }))
    expect(onFullscreen).toHaveBeenCalledOnce()
  })
})

describe('Labels (multiviewer)', () => {
  it('opens a slider that sends SET_OVL and shows the value', async () => {
    vi.useFakeTimers()
    const onSetOvl = vi.fn()
    render(<Mv onSetOvl={onSetOvl} />)
    const button = screen.getByRole('button', { name: /^labels/i })
    expect(button.textContent).toContain('100%')
    expect(button.getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(button)
    const slider = screen.getByRole('slider', { name: 'Label visibility' })
    fireEvent.change(slider, { target: { value: '40' } })
    expect(useProductionStore.getState().tBarPosition).toBeCloseTo(0.4)
    expect(button.textContent).toContain('40%')
    expect(onSetOvl).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(150) })
    expect(onSetOvl).toHaveBeenCalledExactlyOnceWith(0.4)
  })

  it('shows a change made from Companion or another window', () => {
    render(<Mv />)
    fireEvent.click(screen.getByRole('button', { name: /^labels/i }))
    // OVL_STATE from the controller WebSocket lands in the shared store.
    act(() => { useProductionStore.getState().setTBarPosition(0.25) })
    expect((screen.getByRole('slider', { name: 'Label visibility' }) as HTMLInputElement).value).toBe('25')
    expect(screen.getByRole('button', { name: /^labels/i }).textContent).toContain('25%')
  })

  it('closes on a click somewhere else, and on Escape', () => {
    render(<><Mv /><p>elsewhere</p></>)
    const button = screen.getByRole('button', { name: /^labels/i })
    fireEvent.click(button)
    fireEvent.pointerDown(screen.getByRole('slider', { name: 'Label visibility' }))
    expect(screen.queryByRole('slider')).toBeTruthy()
    fireEvent.pointerDown(screen.getByText('elsewhere'))
    expect(screen.queryByRole('slider')).toBeNull()

    fireEvent.click(button)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('slider')).toBeNull()
  })
})

describe('when the picture is lost', () => {
  it('the multiviewer says so instead of keeping an old picture, and recovers', async () => {
    const { container } = render(<Mv />)
    await waitFor(() => expect(h.FakeWhepClient.instances).toHaveLength(1))
    decodeFrames(container)
    expect(screen.queryByTestId('monitor-status')).toBeNull()

    act(() => { h.FakeWhepClient.instances[0]!.callbacks.onDisconnected?.() })
    expect(screen.getByTestId('monitor-status').textContent).toContain('Connection lost')
    expect(videoOf(container).style.visibility).toBe('hidden')

    // A retry: still reads as lost while it connects, gone once frames arrive.
    act(() => { useViewerStore.getState().setConnectionState('connecting') })
    expect(screen.getByTestId('monitor-status').textContent).toContain('Connection lost')
    act(() => { useViewerStore.getState().setProgramStream(new h.FakeMediaStream() as unknown as MediaStream, false) })
    decodeFrames(container)
    expect(screen.queryByTestId('monitor-status')).toBeNull()
  })

  it('the program panel says so, then reconnects by itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { container } = render(<Pgm />)
    await waitFor(() => expect(h.FakeWhepClient.instances).toHaveLength(1))
    decodeFrames(container)
    expect(screen.queryByTestId('monitor-status')).toBeNull()

    act(() => { h.FakeWhepClient.instances[0]!.callbacks.onDisconnected?.() })
    expect(screen.getByTestId('monitor-status').textContent).toContain('Connection lost')
    expect(videoOf(container).srcObject).toBeNull()

    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(h.FakeWhepClient.instances).toHaveLength(2)
    decodeFrames(container)
    expect(screen.queryByTestId('monitor-status')).toBeNull()
  })

  it.each([
    ['multiviewer', () => <Mv />],
    ['program', () => <Pgm />],
  ] as const)('the %s panel reads "Connecting", not "Connection lost", while the first connect is slow', async (_name, ui) => {
    h.FakeWhepClient.deferConnect = true
    const { container } = render(ui())
    await waitFor(() => expect(h.FakeWhepClient.instances[0]?.finishConnect).toBeTruthy())
    const status = screen.getByTestId('monitor-status').textContent
    expect(status).toContain('Connecting')
    expect(status).not.toContain('Connection lost')

    await act(async () => { h.FakeWhepClient.instances[0]!.finishConnect!() })
    decodeFrames(container)
    expect(screen.queryByTestId('monitor-status')).toBeNull()
  })

  it('a first connect that fails says it cannot connect, not that the connection was lost', () => {
    render(<Mv />)
    act(() => { useViewerStore.setState({ connectionState: 'error', retryCountdown: 4 }) })
    const status = screen.getByTestId('monitor-status').textContent
    expect(status).toContain('Cannot connect')
    expect(status).toContain('Trying again in 4 s')
    expect(status).not.toContain('Connection lost')
  })

  it('a panel with no stream says there is no picture', () => {
    render(
      <NlPgmPanel channels={[]} selectedUrl={undefined} onSelectUrl={() => {}} isFullscreen={false} onFullscreen={() => {}} onHide={() => {}} />,
    )
    expect(screen.getByTestId('monitor-status').textContent).toContain('No picture')
  })
})

describe('Classic is unchanged', () => {
  it('ProgramPreview without renderStatus still shows the Classic badges', () => {
    useViewerStore.setState({ connectionState: 'error', retryCountdown: 3 })
    render(<ProgramPreview audioOn={false} onAudioOnChange={() => {}} audioTrack={0} onAudioTrackChange={() => {}} />)
    expect(screen.getByText('RETRYING IN 3')).toBeTruthy()
    expect(screen.queryByTestId('monitor-status')).toBeNull()
  })
})
