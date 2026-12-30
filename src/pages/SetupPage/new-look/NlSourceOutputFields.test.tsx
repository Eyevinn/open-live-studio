// @vitest-environment jsdom
/**
 * OL-137 part 1 (open-live-studio#403): New source, New output, the fields
 * they share with the edit pages (SRT, RTMP, audio tracks, TAMS, recording
 * storage) and the TAMS gateway fields in Storage, in the new look. No
 * Classic orange or capital-letter labels, no red for errors and warnings
 * (the new look's warning colour instead), every source and output type can
 * still be created with the same checks, the windows work with the keyboard,
 * and Classic is unchanged.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import {
  outputsApi,
  sourcesApi,
  storageConnectionsApi,
  type ApiOutput,
  type ApiS3StorageConnection,
  type ApiStorageConnection,
  type ApiTamsStorageConnection,
  type ServerInfo,
  type TamsDefaultsView,
} from '@/lib/api'
import type { AudioTrackRow } from '@/lib/audio-tracks'
import { emptyTamsConnectionForm, type TamsConnectionForm } from '@/lib/tamsConnection'
import { useLookStore } from '@/store/look.store'
import { useOutputsStore, type Output } from '@/store/outputs.store'
import { useProductionsStore } from '@/store/productions.store'
import { useSourcesStore, type Source } from '@/store/sources.store'
import { useStorageStore } from '@/store/storage.store'
import { DirectionToggle, ListenerFields, RelayFields, RemovePassphraseButton, RunWithoutPassphrase, SrtWarning } from '@/components/ui/SrtDirectionFields'
import { RtmpFields } from '@/components/ui/RtmpDestinationFields'
import { AudioTracksFields } from '../AudioTracksFields'
import { NewSourceDialog } from '../SourcesPanel'
import { NewOutputDialog, RecordingStorageField } from '../OutputsPanel'
import { TamsOutputFields, type TamsStorageList } from '../TamsOutputFields'
import { TamsStorageFields } from '../TamsStorageFields'
import { NlSourcesTab } from './NlSourcesTab'
import { NlOutputsTab } from './NlOutputsTab'

let serverInfo: ServerInfo | null = null
vi.mock('@/hooks/useServerInfo', () => ({
  refreshServerInfo: async () => {},
  useServerInfo: () => ({ info: serverInfo, loaded: true }),
}))

const TS = '2026-12-30T00:00:00.000Z'
const DEFAULT_STORAGE: ApiS3StorageConnection = {
  id: 'default', name: 'Instance storage', endpoint: 'minio.example.com', region: 'us-east-1', useSsl: true,
  defaultBucket: 'recordings', role: 'both', accessKey: 'AK', secretKeySet: true, createdAt: null, updatedAt: null, isDefault: true,
}
const GATEWAY: ApiTamsStorageConnection = {
  id: 'stconn-tams', kind: 'tams', name: 'Venue replay', gatewayUrl: 'https://tams.venue.example.com',
  authMode: 'static', modeOverridden: false, tokenSet: true, createdAt: TS, updatedAt: TS,
}
const TAMS_DEFAULTS: TamsDefaultsView = {
  defaults: { segmentMs: 1000, retentionS: 0, maxInputs: 4 },
  ranges: { segmentMs: [200, 10000], retentionS: [30, 2592000] },
  capability: { state: 'ok' },
}
/** Strom that cannot take listeners, has two relays and names its ports: every note and warning shows. */
const BLOCKED_STROM: ServerInfo = {
  stromHost: 'strom.example.com',
  srt: {
    state: 'ok',
    modes: { listener: false, caller: true, rendezvous: true },
    relays: [{ name: 'default', public: 'relay.example.com:5000' }, { name: 'eu', public: 'eu.relay.example.com:5000' }],
    inboundReachable: false,
    ports: [{ first: 47100, last: 47109 }],
  },
} as ServerInfo

const addSource = vi.fn<(body: Omit<Source, 'id'>, opts?: { quiet?: boolean }) => Promise<Source>>()
const addOutput = vi.fn<(body: Parameters<ReturnType<typeof useOutputsStore.getState>['addOutput']>[0]) => Promise<ApiOutput>>()

beforeEach(() => {
  serverInfo = null
  useLookStore.setState({ look: 'new' })
  addSource.mockReset().mockImplementation(async (body) => ({ ...body, id: 'src-new' }))
  addOutput.mockReset().mockImplementation(async (body) => ({ id: 'out-new', createdAt: TS, updatedAt: TS, ...body } as ApiOutput))
  useSourcesStore.setState({ sources: [], addSource })
  useOutputsStore.setState({ outputs: [], isLoading: false, lastFetchedAt: Date.now(), addOutput })
  useStorageStore.setState({ connections: [DEFAULT_STORAGE], loaded: true, loadError: null, fetchAll: vi.fn(async () => {}) })
  vi.spyOn(outputsApi, 'tamsDefaults').mockResolvedValue(TAMS_DEFAULTS)
  vi.spyOn(storageConnectionsApi, 'list').mockResolvedValue([GATEWAY] as ApiStorageConnection[])
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useLookStore.setState({ look: 'classic' })
})

/**
 * Classic's style in an element's classes: capital-letter labels, orange (the
 * Classic accent is orange too), red and amber for errors and warnings, and
 * Classic's colour tokens.
 */
const CLASSIC_STYLE = /(^|\s)(uppercase|tracking-wider)(\s|$)|orange|red-\d|amber-|emerald-|--color-/

function classicStyleIn(root: Element): string[] {
  return [root, ...Array.from(root.querySelectorAll('[class]'))]
    .map((el) => el.getAttribute('class') ?? '')
    .filter((cls) => CLASSIC_STYLE.test(cls))
}

function expectNewLook(root: Element) {
  expect(classicStyleIn(root)).toEqual([])
}

/** Every control can be reached with Tab and shows where the focus is. */
function expectKeyboardReachable(root: Element) {
  const controls = Array.from(root.querySelectorAll('button, input, select, textarea, summary'))
  expect(controls.length).toBeGreaterThan(0)
  for (const el of controls) {
    expect(el.getAttribute('tabindex')).not.toBe('-1')
    if (el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'checkbox') {
      expect(el.getAttribute('class') ?? '').toContain('focus-visible:outline')
      continue
    }
    expect(el.getAttribute('class') ?? '', `${el.tagName} ${el.textContent}`).toContain('focus-visible:outline')
  }
}

function dialog(): HTMLElement {
  return screen.getByRole('dialog')
}

function renderIn(ui: ReactNode) {
  return render(<div data-testid="host">{ui}</div>)
}

describe('New source in the new look', () => {
  it('has a sentence-case title and labels, the chosen type in purple, and no Classic style', () => {
    render(<NewSourceDialog open onClose={() => {}} />)
    expect(screen.getByRole('heading', { name: 'New source' })).toBeTruthy()
    expect(screen.getByText('Stream type')).toBeTruthy()
    const srt = screen.getByRole('button', { name: 'MPEG-TS/SRT' })
    expect(srt.getAttribute('aria-pressed')).toBe('true')
    expect(srt.className).toContain('--nl-accent')
    expect(screen.getByRole('button', { name: 'HTML' }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByRole('button', { name: 'Save' }).className).toContain('bg-[var(--nl-accent-fill)]')
    expectNewLook(dialog())
  })

  it.each([['MPEG-TS/SRT'], ['EFP/SRT'], ['HTML']])('the %s fields have no Classic style', (type) => {
    serverInfo = BLOCKED_STROM
    render(<NewSourceDialog open onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: type }))
    if (type === 'HTML') fireEvent.click(screen.getByLabelText('Interactive (Popup)'))
    expectNewLook(dialog())
    expectKeyboardReachable(dialog())
  })

  it('shows an error in the warning colour with its text, not in red', async () => {
    render(<NewSourceDialog open onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Cam' } })
    fireEvent.click(screen.getByRole('button', { name: 'Caller' }))
    fireEvent.change(screen.getByLabelText("Sender's address"), { target: { value: 'http://nope' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const error = await screen.findByText(/srt:\/\//, { selector: 'p' })
    expect(error.className).toContain('--nl-warning')
    expect(addSource).not.toHaveBeenCalled()
    expectNewLook(dialog())
  })

  it('creates an SRT caller, an SRT listener, an EFP, an HTML and a clip source as before', async () => {
    const onClose = vi.fn()
    render(<NewSourceDialog open onClose={onClose} />)
    const name = () => screen.getByLabelText('Name')
    const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    fireEvent.change(name(), { target: { value: 'Cam caller' } })
    fireEvent.click(screen.getByRole('button', { name: 'Caller' }))
    fireEvent.change(screen.getByLabelText("Sender's address"), { target: { value: 'srt://cam.example.com:9000' } })
    save()
    await waitFor(() => expect(addSource).toHaveBeenCalledTimes(1))
    expect(addSource.mock.calls[0]![0]).toMatchObject({ name: 'Cam caller', streamType: 'srt', address: 'srt://cam.example.com:9000?mode=caller' })

    fireEvent.change(name(), { target: { value: 'Cam listener' } })
    fireEvent.change(screen.getByPlaceholderText('e.g. 9000'), { target: { value: '9001' } })
    save()
    await waitFor(() => expect(addSource).toHaveBeenCalledTimes(2))
    expect(addSource.mock.calls[1]![0]).toMatchObject({ name: 'Cam listener', streamType: 'srt', address: 'srt://:9001?mode=listener' })

    fireEvent.change(name(), { target: { value: 'Cam EFP' } })
    fireEvent.click(screen.getByRole('button', { name: 'EFP/SRT' }))
    fireEvent.click(screen.getByRole('button', { name: 'Caller' }))
    fireEvent.change(screen.getByLabelText("Sender's address"), { target: { value: 'srt://efp.example.com:9000' } })
    save()
    await waitFor(() => expect(addSource).toHaveBeenCalledTimes(3))
    expect(addSource.mock.calls[2]![0]).toMatchObject({ name: 'Cam EFP', streamType: 'efp' })

    fireEvent.change(name(), { target: { value: 'Scoreboard' } })
    fireEvent.click(screen.getByRole('button', { name: 'HTML' }))
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'https://score.example.com' } })
    save()
    await waitFor(() => expect(addSource).toHaveBeenCalledTimes(4))
    expect(addSource.mock.calls[3]![0]).toMatchObject({ name: 'Scoreboard', streamType: 'html', address: 'https://score.example.com' })

    fireEvent.change(name(), { target: { value: 'Opener' } })
    fireEvent.click(screen.getByRole('button', { name: 'Clip' }))
    fireEvent.change(screen.getByPlaceholderText('https://example.com/clip.mp4'), { target: { value: 'https://cdn.example.com/opener.mp4' } })
    save()
    await waitFor(() => expect(addSource).toHaveBeenCalledTimes(5))
    expect(addSource.mock.calls[4]![0]).toMatchObject({ name: 'Opener', streamType: 'clip' })
    expect(onClose).toHaveBeenCalledTimes(5)
  })

  it('keeps the same checks: an HTML source with Interactive and no credential is refused', () => {
    render(<NewSourceDialog open onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Scoreboard' } })
    fireEvent.click(screen.getByRole('button', { name: 'HTML' }))
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'https://score.example.com' } })
    fireEvent.click(screen.getByLabelText('Interactive (Popup)'))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByText(/Interactive is checked but no credential was entered/).className).toContain('--nl-warning')
    expect(addSource).not.toHaveBeenCalled()
  })

  it('Escape closes it, as before', () => {
    const onClose = vi.fn()
    render(<NewSourceDialog open onClose={onClose} />)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('New output in the new look', () => {
  it('has a sentence-case title, the chosen type in purple, and no Classic style', () => {
    render(<NewOutputDialog open onClose={() => {}} />)
    expect(screen.getByRole('heading', { name: 'New output' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'MPEG-TS/SRT' }).getAttribute('aria-pressed')).toBe('true')
    expectNewLook(dialog())
  })

  it.each([['MPEG-TS/SRT'], ['EFP/SRT'], ['RTMP'], ['Recording'], ['TAMS']])('the %s fields have no Classic style', async (type) => {
    serverInfo = BLOCKED_STROM
    render(<NewOutputDialog open onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: type }))
    if (type === 'RTMP') fireEvent.click(screen.getByRole('button', { name: 'Custom RTMP' }))
    if (type === 'TAMS') await screen.findByLabelText('Storage')
    expectNewLook(dialog())
    expectKeyboardReachable(dialog())
  })

  it('creates an SRT, an RTMP, a recording and a TAMS output as before', async () => {
    render(<NewOutputDialog open onClose={() => {}} />)
    const name = () => screen.getByLabelText('Name')
    const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    fireEvent.change(name(), { target: { value: 'CDN feed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Caller' }))
    fireEvent.change(screen.getByLabelText('Destination address'), { target: { value: 'srt://cdn.example.com:9000' } })
    save()
    await waitFor(() => expect(addOutput).toHaveBeenCalledTimes(1))
    expect(addOutput.mock.calls[0]![0]).toMatchObject({ name: 'CDN feed', outputType: 'mpegtssrt', url: 'srt://cdn.example.com:9000?mode=caller' })

    fireEvent.change(name(), { target: { value: 'Website' } })
    fireEvent.click(screen.getByRole('button', { name: 'RTMP' }))
    fireEvent.change(screen.getByPlaceholderText('Paste your platform stream key'), { target: { value: 'abcd-1234' } })
    save()
    await waitFor(() => expect(addOutput).toHaveBeenCalledTimes(2))
    expect(addOutput.mock.calls[1]![0]).toMatchObject({ name: 'Website', outputType: 'rtmp', rtmp: { platform: 'youtube', streamKey: 'abcd-1234' } })

    fireEvent.change(name(), { target: { value: 'Archive' } })
    fireEvent.click(screen.getByRole('button', { name: 'Recording' }))
    save()
    await waitFor(() => expect(addOutput).toHaveBeenCalledTimes(3))
    expect(addOutput.mock.calls[2]![0]).toMatchObject({ name: 'Archive', outputType: 'recording' })

    fireEvent.change(name(), { target: { value: 'Replay' } })
    fireEvent.click(screen.getByRole('button', { name: 'TAMS' }))
    await screen.findByLabelText('Storage')
    save()
    await waitFor(() => expect(addOutput).toHaveBeenCalledTimes(4))
    expect(addOutput.mock.calls[3]![0]).toMatchObject({ name: 'Replay', outputType: 'tams', connectionId: 'stconn-tams' })
  })

  it('keeps the same checks: a bad stream key is shown in the warning colour and Save stays off', () => {
    render(<NewOutputDialog open onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Website' } })
    fireEvent.click(screen.getByRole('button', { name: 'RTMP' }))
    fireEvent.change(screen.getByPlaceholderText('Paste your platform stream key'), { target: { value: 'has space' } })
    expect(screen.getByText('Stream key must not contain spaces or line breaks').className).toContain('--nl-warning')
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('Escape closes it, as before', () => {
    const onClose = vi.fn()
    render(<NewOutputDialog open onClose={onClose} />)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('the fields shared with the edit pages, in the new look', () => {
  const noop = () => {}

  it('SRT: direction, a blocked note, listener and relay fields, warnings and errors', () => {
    const { getByTestId } = renderIn(
      <>
        <DirectionToggle value="caller" onChange={noop} listenerLabel="Listener" callerLabel="Caller" relayLabel="Via relay" listenerDisabled note={{ kind: 'blocked', text: 'Listeners cannot be reached here.' }} />
        <SrtWarning text="Strom could not open the port." />
        <ListenerFields
          mode={{ kind: 'spans', spans: [{ first: 47100, last: 47109 }], suggested: 47100, free: [47100] }}
          manualPort="9000" onManualPort={noop} passphrase="" onPassphrase={noop}
          hasPassphrase removePassphrase onRemovePassphrase={noop} passphraseError="Passphrase is too short."
        />
        <ListenerFields mode={{ kind: 'pending' }} manualPort="" onManualPort={noop} passphrase="" onPassphrase={noop} hasPassphrase onRemovePassphrase={noop} />
        <RelayFields
          who="The sender" passphrase="" onPassphrase={noop} hasPassphrase stored removePassphrase onRemovePassphrase={noop}
          relays={[{ name: 'default', public: 'relay.example.com:5000' }, { name: 'eu', public: 'eu.example.com:5000' }]}
          showPicker relay="eu" storedRelay="default" onRelay={noop} passphraseError="Passphrase is too short."
        />
        <RemovePassphraseButton onClick={noop} />
        <RunWithoutPassphrase checked={false} onChange={noop} />
      </>,
    )
    const host = getByTestId('host')
    expectNewLook(host)
    expectKeyboardReachable(host)
    expect(screen.getByText('Listeners cannot be reached here.').className).toContain('--nl-warning')
    expect(screen.getByText('Strom could not open the port.').className).toContain('--nl-warning')
    expect(screen.getAllByText('Passphrase is too short.')[0]!.className).toContain('--nl-warning')
    expect(screen.getByRole('button', { name: 'Caller' }).getAttribute('aria-pressed')).toBe('true')
    expect((screen.getByRole('button', { name: 'Listener' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('RTMP: the platform picker, a stored key and an error', () => {
    const { getByTestId } = renderIn(
      <RtmpFields platform="custom" onPlatform={noop} customUrl="" onCustomUrl={noop} streamKey="bad key" onStreamKey={noop} keyStored clearKey={false} onClearKey={noop} />,
    )
    expectNewLook(getByTestId('host'))
    expectKeyboardReachable(getByTestId('host'))
    expect(screen.getByRole('button', { name: 'Custom RTMP' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('audio tracks: rows, move and remove buttons, an error and a hint', () => {
    const rows: AudioTrackRow[] = [{ stream: '0', label: 'Host' }, { stream: '1', label: '' }]
    const { getByTestId } = renderIn(
      <AudioTracksFields idPrefix="t" rows={rows} onChange={noop} streams={[{ index: 0, codec: 'aac', channels: 2 }, { index: 1, codec: 'aac', channels: 2 }]} error="Two tracks use stream 0." hint="Choose each track." />,
    )
    expectNewLook(getByTestId('host'))
    expectKeyboardReachable(getByTestId('host'))
    expect(screen.getByText('Two tracks use stream 0.').className).toContain('--nl-warning')
  })

  it('recording storage: loading failed, nothing available, and the picker', () => {
    useStorageStore.setState({ connections: [], loaded: false, loadError: 'Network down' })
    const first = renderIn(<RecordingStorageField value="" onChange={noop} />)
    expectNewLook(first.getByTestId('host'))
    expect(screen.getByText(/Could not load storage connections/).className).toContain('--nl-warning')
    cleanup()

    act(() => { useStorageStore.setState({ connections: [], loaded: true, loadError: null }) })
    const second = renderIn(<RecordingStorageField value="" onChange={noop} onOpenStorage={noop} />)
    expectNewLook(second.getByTestId('host'))
    expectKeyboardReachable(second.getByTestId('host'))
    cleanup()

    act(() => { useStorageStore.setState({ connections: [DEFAULT_STORAGE] }) })
    const third = renderIn(<RecordingStorageField value="" onChange={noop} />)
    expectNewLook(third.getByTestId('host'))
  })

  it('TAMS output: capability missing, loading failed, no storage, and the fields', () => {
    const list = (over: Partial<TamsStorageList>): TamsStorageList => ({ connections: [GATEWAY], loaded: true, error: null, reload: noop, ...over })
    const missing: TamsDefaultsView = { ...TAMS_DEFAULTS, capability: { state: 'missing' } } as TamsDefaultsView
    const form = { connectionId: '', segmentMs: '500', retention: 'seconds' as const, retentionS: '60' }
    for (const storage of [list({ loaded: false, error: 'Network down' }), list({ connections: [] }), list({})]) {
      const r = renderIn(<TamsOutputFields form={form} onChange={noop} storage={storage} defaults={missing} onOpenStorage={noop} />)
      expectNewLook(r.getByTestId('host'))
      expectKeyboardReachable(r.getByTestId('host'))
      cleanup()
    }
  })
})

describe('the TAMS gateway fields in Storage, in the new look', () => {
  const form = (over: Partial<TamsConnectionForm>): TamsConnectionForm => ({ ...emptyTamsConnectionForm, name: 'Replay store', ...over })

  it.each([
    ['a self-hosted gateway with a stored token', form({ gatewayUrl: 'https://tams.example.com' }), GATEWAY],
    ['a Liivo gateway', form({ gatewayUrl: 'https://acme-store.eyevinn-tams-gateway.auto.prod.osaas.io' }), null],
    ['a wrong Liivo address', form({ gatewayUrl: 'https://acme.eyevinn-other.auto.prod.osaas.io' }), null],
  ])('%s has no Classic style', (_name, f, editing) => {
    const { getByTestId } = renderIn(<TamsStorageFields form={f} editing={editing} onChange={() => {}} />)
    expectNewLook(getByTestId('host'))
    expectKeyboardReachable(getByTestId('host'))
  })

  it('shows a wrong Liivo address in the warning colour with its text', () => {
    renderIn(<TamsStorageFields form={form({ gatewayUrl: 'https://acme.eyevinn-other.auto.prod.osaas.io' })} editing={null} onChange={() => {}} />)
    const line = screen.getByTestId('tams-url-line')
    expect(line.getAttribute('role')).toBe('alert')
    expect(line.className).toContain('--nl-warning')
  })
})

describe('editing in the new look', () => {
  const updateSource = vi.fn<(id: string, fields: object, opts?: { quiet?: boolean }) => Promise<void>>()
  const updateOutput = vi.fn<(id: string, body: object) => Promise<ApiOutput>>()

  beforeEach(() => {
    updateSource.mockReset().mockResolvedValue(undefined)
    updateOutput.mockReset().mockImplementation(async (id) => ({ id, name: 'x', outputType: 'mpegtssrt', createdAt: TS, updatedAt: TS }))
    vi.spyOn(sourcesApi, 'audioStreams').mockResolvedValue({ selectedIndex: 0, discovery: 'unavailable', reason: 'no-live-flow', streams: null })
    useProductionsStore.setState({ productions: [], fetchAll: vi.fn(async () => {}) })
  })

  const SOURCES: Source[] = [
    { id: 's-srt', name: 'Cam listener', address: 'srt://:9000?mode=listener&passphrase=***', streamType: 'srt', status: 'inactive', color: '#fff', latency: 125 },
    { id: 's-efp', name: 'Cam EFP', address: 'srt://efp.example.com:9000?mode=caller', streamType: 'efp', status: 'inactive', color: '#fff', latency: 125 },
    { id: 's-html', name: 'Scoreboard', address: 'https://score.example.com', streamType: 'html', status: 'inactive', color: '#fff' },
  ]

  it.each(SOURCES.map((s) => [s.name, s.id] as const))('the %s source edits with no Classic style and saves', async (name, id) => {
    useSourcesStore.setState({ sources: SOURCES, isLoading: false, lastFetchedAt: Date.now(), fetchAll: vi.fn(async () => {}), updateSource })
    render(<MemoryRouter><NlSourcesTab isPhone={false} /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: `Edit ${name}` }))
    const panel = await screen.findByTestId('nl-source-panel')
    await waitFor(() => expect(within(panel).queryByText(/Looking for the tracks/)).toBeNull())
    expectNewLook(panel)
    expectKeyboardReachable(panel)
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(updateSource).toHaveBeenCalled())
    expect(updateSource.mock.calls[0]![0]).toBe(id)
  })

  const OUTPUTS: Output[] = [
    { id: 'o-srt', name: 'Venue feed', outputType: 'efpsrt', url: 'srt://:9100?mode=listener&passphrase=***', createdAt: TS, updatedAt: TS },
    { id: 'o-rtmp', name: 'Website', outputType: 'rtmp', rtmp: { platform: 'custom', ingestUrl: 'rtmp://live.example.com/app', streamKeySet: true }, createdAt: TS, updatedAt: TS },
    { id: 'o-rec', name: 'Archive', outputType: 'recording', createdAt: TS, updatedAt: TS },
    { id: 'o-tams', name: 'Replay', outputType: 'tams', connectionId: 'stconn-tams', createdAt: TS, updatedAt: TS },
  ] as Output[]

  it.each(OUTPUTS.map((o) => [o.name, o.id] as const))('the %s output edits with no Classic style and saves', async (name, id) => {
    useOutputsStore.setState({ outputs: OUTPUTS, fetchAll: vi.fn(async () => {}), updateOutput })
    render(<MemoryRouter><NlOutputsTab isPhone={false} /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: `Edit ${name}` }))
    const panel = screen.getByRole('dialog', { name: `Edit ${name}` })
    if (id === 'o-tams') await within(panel).findByLabelText('Storage')
    expectNewLook(panel)
    expectKeyboardReachable(panel)
    // An unchanged output sends nothing (as in Classic), so rename it.
    fireEvent.change(within(panel).getByLabelText('Name'), { target: { value: `${name} 2` } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(updateOutput).toHaveBeenCalled())
    expect(updateOutput.mock.calls[0]![0]).toBe(id)
    expect(updateOutput.mock.calls[0]![1]).toMatchObject({ name: `${name} 2` })
  })
})

describe('Classic is unchanged', () => {
  beforeEach(() => { useLookStore.setState({ look: 'classic' }) })

  it('New source keeps its title, capital-letter labels and orange Save', () => {
    render(<NewSourceDialog open onClose={() => {}} />)
    expect(screen.getByText('New Source')).toBeTruthy()
    expect(screen.getByText('Stream Type').className).toContain('uppercase')
    expect(screen.getByRole('button', { name: 'Save' }).className).toContain('border-orange-500')
    expect(screen.getByRole('button', { name: 'MPEG-TS/SRT' }).className).toContain('bg-[var(--color-accent)]')
    expect(screen.queryByTestId('nl-modal')).toBeNull()
  })

  it('New output keeps its title, capital-letter labels and orange Save', () => {
    render(<NewOutputDialog open onClose={() => {}} />)
    expect(screen.getByText('New Output')).toBeTruthy()
    expect(screen.getByText('Type').className).toContain('uppercase')
    expect(screen.getByRole('button', { name: 'Save' }).className).toContain('border-orange-500')
  })

  it('the shared fields keep Classic\'s classes, red errors and amber warnings', () => {
    const { getByTestId } = renderIn(
      <>
        <SrtWarning text="Strom could not open the port." />
        <ListenerFields mode={{ kind: 'manual' }} manualPort="" onManualPort={() => {}} passphrase="" onPassphrase={() => {}} passphraseError="Passphrase is too short." />
        <TamsStorageFields form={{ ...emptyTamsConnectionForm, gatewayUrl: 'https://tams.example.com' }} editing={GATEWAY} onChange={() => {}} />
      </>,
    )
    expect(screen.getByText('Strom could not open the port.').className).toBe('text-xs text-amber-400')
    expect(screen.getByText('Passphrase is too short.').className).toBe('text-xs text-red-400 mt-1')
    expect(screen.getByText('Port on the Strom server').className).toContain('uppercase')
    expect(within(getByTestId('host')).getByRole('button', { name: 'Clear token' }).className).toContain('hover:text-orange-500')
  })
})
