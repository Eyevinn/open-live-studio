// @vitest-environment jsdom
/**
 * OL-137 part 4 (open-live-studio#406), in the new look: Save to file, Restore
 * from file (with the step for passwords and keys), Audio streams, the
 * recording player, the keyboard shortcuts window, the `?` cheat sheet, the
 * copy buttons and the number fields of the audio effects.
 *
 * For each place: no Classic orange, capital-letter labels, red, amber or
 * `--color-*` classes; errors and warnings in the warning colour with a text;
 * it works as before; every control can be reached with Tab and has a visible
 * focus; Escape works as before. And Classic renders as it did.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import type { ReactElement } from 'react'
import { ApiError, configFileApi, outputsApi, sourcesApi, type ApiOutput, type ApiRecording, type AudioStreamsResponse } from '@/lib/api'
import type { ConfigFile } from '@/lib/configFile'
import type { ConfigImportApplyResult, ConfigImportPlan } from '@/lib/configImport'
import { ACTION_DEFINITIONS, DEFAULT_KEYMAP, formatChord } from '@/lib/keymap'
import type { ParamRange } from '@/lib/audio-processing'
import type { Keymap } from '@/lib/keymap'
import { useLookStore } from '@/store/look.store'
import { useKeymapStore } from '@/store/keymap.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useSourcesStore } from '@/store/sources.store'
import { useOutputsStore } from '@/store/outputs.store'
import { useGraphicsStore } from '@/store/graphics.store'
import { useStorageStore } from '@/store/storage.store'
import { useGatewaysStore } from '@/store/gateways.store'
import { useIntercomConnectionStore } from '@/store/intercomConnection.store'
import { usePendingSecretsStore } from '@/store/pendingSecrets.store'
import { useRecordingsStore } from '@/store/recordings.store'
import { InlineCopyButton } from '@/components/ui/InlineCopyButton'
import { SaveIoConfigDialog, SaveProductionDialog } from './SetupPage/SaveConfigDialog'
import { RestoreConfigDialog } from './SetupPage/RestoreConfigDialog'
import { AudioStreamsModal } from './SetupPage/AudioStreamsModal'
import { RecordingPlayerModal } from './SetupPage/RecordingPlayerModal'
import { ProductionEndpointPills } from './SetupPage/ProductionsPanel'
import { KeyboardShortcutsDialog } from './ControllerPage/KeyboardShortcutsDialog'
import { ShortcutsHelpOverlay } from './ControllerPage/ShortcutsHelpOverlay'
import { ParamControl } from './ControllerPage/ProcessingPanel'

type Look = 'new' | 'classic'

/** A Classic class: capitals, orange, red, amber, green, zinc, `--color-*`, Classic's red hex. */
const CLASSIC_CLASS = /^(?:[\w-]+:)*(?:uppercase|tracking-wider|tracking-widest|[\w-]*(?:orange|red|amber|emerald|zinc|teal)-\d+(?:\/\d+)?|[\w-]+-\[--color-[^\]]+\](?:\/\d+)?|[\w-]+-\[#f96c6c\])$/

function classicClassesIn(root: ParentNode): string[] {
  const found: string[] = []
  for (const el of Array.from(root.querySelectorAll('*'))) {
    for (const token of (el.getAttribute('class') ?? '').split(/\s+/)) {
      if (token && CLASSIC_CLASS.test(token)) found.push(`${el.tagName.toLowerCase()}: ${token}`)
    }
    // The copy tick and anything else drawn with a Classic colour.
    for (const attr of ['stroke', 'fill']) {
      const v = el.getAttribute(attr)
      if (v?.includes('--color-')) found.push(`${el.tagName.toLowerCase()} ${attr}: ${v}`)
    }
  }
  return found
}

function expectNewLookOnly(root: ParentNode = document.body) {
  expect(classicClassesIn(root)).toEqual([])
  // Red is for on air (#310), never for an error here.
  expect(root.querySelectorAll('[class*="nl-on-air"]')).toHaveLength(0)
}

/** Every warning or error shown uses the warning colour and has a text. */
function expectWarningsInWarningColour(root: ParentNode = document.body) {
  const alerts = Array.from(root.querySelectorAll('[role="alert"], [data-nl-warning]'))
  expect(alerts.length).toBeGreaterThan(0)
  for (const a of alerts) {
    const coloured = a.matches('[class*="--nl-warning"]') || !!a.querySelector('[class*="--nl-warning"]') || !!a.closest('[class*="--nl-warning"]')
    expect(coloured, a.outerHTML).toBe(true)
    expect((a.textContent ?? '').replace('⚠', '').trim().length).toBeGreaterThan(0)
  }
}

/** Tab reaches every control (none is taken out of the tab order) and each has a visible focus. */
function expectKeyboardReachable(root: ParentNode = document.body) {
  const controls = Array.from(root.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], video'))
    .filter((el) => !el.classList.contains('hidden'))
  expect(controls.length).toBeGreaterThan(0)
  for (const el of controls) {
    // jsdom gives a <video controls> tabIndex -1; a browser puts it in the tab order.
    if (el.tagName !== 'VIDEO') expect(el.tabIndex, el.outerHTML).toBeGreaterThanOrEqual(0)
    else expect(el.hasAttribute('tabindex'), el.outerHTML).toBe(false)
    expect(el.getAttribute('class') ?? '', el.outerHTML).toMatch(/focus-visible:outline-(?:2|\[var\(--nl-accent\)\])/)
  }
}

function pressEscape() {
  fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })
}

function setLook(look: Look) {
  useLookStore.setState({ look })
}

const IO_FILE: ConfigFile = {
  format: 'open-live-config', schemaVersion: 1, kind: 'io', exportedAt: '2026-12-29T09:00:00.000Z',
  openLiveVersion: '1.2.3', sections: ['outputs'],
  outputs: [{ ref: 'out-a', name: 'Distribution', outputType: 'mpegtssrt', url: 'srt://cdn.example.com:9000?mode=caller' }],
}

const PROD_FILE: ConfigFile = {
  format: 'open-live-config', schemaVersion: 1, kind: 'production', exportedAt: '2026-12-29T09:00:00.000Z',
  openLiveVersion: '1.2.3', sections: ['outputs'],
  production: { ref: 'prod-a', name: 'Friday Match' },
  dependencies: { sources: [], gateways: [], storage: [], graphics: [], outputs: [{ ref: 'yt', name: 'YouTube', outputType: 'rtmp', secretSet: true }], recordings: [] },
}

/** The plan for PROD_FILE: an RTMP output that needs its stream key, and an SRT source with no passphrase. */
const PROD_PLAN: ConfigImportPlan = {
  warnings: ['Unknown field "foo" ignored'],
  items: [
    { kind: 'output', ref: 'yt', name: 'YouTube', status: 'new', needsSecret: ['rtmp.streamKey'] },
    { kind: 'source', ref: 'cam-a', name: 'Cam 1', status: 'new', needsSecret: ['passphrase'] },
    { kind: 'output', ref: 'dist', name: 'Distribution', status: 'conflict', existingId: 'out-d', differingFields: ['url'] },
  ],
  production: { ref: 'prod-a', name: 'Friday Match', nameTaken: true, existingId: 'prod-1' },
}

const PROD_RESULT: ConfigImportApplyResult = {
  created: [
    { kind: 'output', ref: 'yt', id: 'out-9', name: 'YouTube' },
    { kind: 'source', ref: 'cam-a', id: 'src-9', name: 'Cam 1' },
    { kind: 'production', ref: 'prod-a', id: 'prod-9', name: 'Friday Match (restored)' },
  ],
  reused: [], replaced: [], renamed: [], skipped: [],
  refMap: { yt: 'out-9', 'cam-a': 'src-9', 'prod-a': 'prod-9' },
  needsSecret: [
    { kind: 'output', id: 'out-9', fields: ['rtmp.streamKey'] },
    { kind: 'source', id: 'src-9', fields: ['passphrase'] },
  ],
}

let exportProduction: MockInstance<typeof configFileApi.exportProduction>
let exportIo: MockInstance<typeof configFileApi.exportIo>
let planImport: MockInstance<typeof configFileApi.planImport>
let applyImport: MockInstance<typeof configFileApi.applyImport>
let written: string[]

beforeEach(() => {
  setLook('new')
  written = []
  exportProduction = vi.spyOn(configFileApi, 'exportProduction')
  exportIo = vi.spyOn(configFileApi, 'exportIo')
  planImport = vi.spyOn(configFileApi, 'planImport')
  applyImport = vi.spyOn(configFileApi, 'applyImport')
  // The browser's save picker: keep what is written, as the file on disk.
  ;(window as { showSaveFilePicker?: unknown }).showSaveFilePicker = vi.fn(() => Promise.resolve({
    createWritable: () => Promise.resolve({ write: (data: string) => { written.push(data); return Promise.resolve() }, close: () => Promise.resolve() }),
  }))
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const fetchAll = () => vi.fn(() => Promise.resolve())
  useProductionsStore.setState({ productions: [], fetchAll: fetchAll() })
  useSourcesStore.setState({ fetchAll: fetchAll() })
  useOutputsStore.setState({ fetchAll: fetchAll() })
  useGraphicsStore.setState({ fetchAll: fetchAll() })
  useStorageStore.setState({ fetchAll: fetchAll() })
  useGatewaysStore.setState({ fetchAll: fetchAll() })
  useIntercomConnectionStore.setState({ fetchStatus: fetchAll() })
  usePendingSecretsStore.setState({ items: [] })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
  delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker
  setLook('classic')
})

function inRouter(ui: ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}

function pick(file: File) {
  fireEvent.change(screen.getByLabelText('Configuration file'), { target: { files: [file] } })
}

const fileOf = (content: string, name = 'friday-match.openlive.json') => new File([content], name, { type: 'application/json' })

// ---------------------------------------------------------------------------
// Save to file and Restore from file
// ---------------------------------------------------------------------------

describe('Save to file, new look', () => {
  it('Save configuration: new-look fields and buttons, Save is purple, and it saves', async () => {
    exportIo.mockResolvedValueOnce(IO_FILE)
    const onClose = vi.fn()
    render(<SaveIoConfigDialog onClose={onClose} />)
    expect(screen.getByRole('dialog', { name: 'Save configuration' })).toBeTruthy()
    expectNewLookOnly()
    expectKeyboardReachable()
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save.className).toMatch(/--nl-accent-fill/)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Recordings' }))
    fireEvent.click(save)
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(exportIo).toHaveBeenCalledWith('sections=sources,gateways,storage,intercom,graphics,outputs')
  })

  it('Save configuration: "Tick at least one section" and a refused save use the warning colour, not orange or red', async () => {
    exportIo.mockRejectedValueOnce(new ApiError('Unknown section(s): foo', 400))
    render(<SaveIoConfigDialog onClose={vi.fn()} />)
    for (const box of screen.getAllByRole('checkbox')) fireEvent.click(box)
    expect(screen.getByText(/Tick at least one section\./)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
    expectWarningsInWarningColour()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sources' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/The server refused the section list: Unknown section\(s\): foo/)
    expectNewLookOnly()
    expectWarningsInWarningColour()
  })

  it('Save production to file: Escape and Cancel close it, as before', () => {
    const onClose = vi.fn()
    render(<SaveProductionDialog production={{ id: 'prod-1', name: 'Friday Match' }} onClose={onClose} />)
    expectNewLookOnly()
    expectKeyboardReachable()
    pressEscape()
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})

describe('Restore from file, new look', () => {
  it('pick step: new look, the drop target is purple (not orange), errors use the warning colour', async () => {
    const onClose = vi.fn()
    inRouter(<RestoreConfigDialog onClose={onClose} />)
    expectNewLookOnly()
    expectKeyboardReachable()
    const zone = screen.getByTestId('restore-drop-zone')
    fireEvent.dragOver(zone)
    expect(zone.className).toMatch(/--nl-accent/)
    expectNewLookOnly()
    pick(fileOf('not json', 'notes.txt'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/\S/)
    expect(planImport).not.toHaveBeenCalled()
    expectWarningsInWarningColour()
    pressEscape()
    expect(onClose).toHaveBeenCalled()
  })

  it('plan step: statuses, the production choice, conflicts and the passwords-and-keys fields in the new look', async () => {
    planImport.mockResolvedValueOnce({
      ...PROD_PLAN,
      items: [...PROD_PLAN.items, { kind: 'output', ref: 'bad', name: 'Broken', status: 'invalid', reason: 'url: Invalid SRT URL' }],
    })
    inRouter(<RestoreConfigDialog onClose={vi.fn()} />)
    pick(fileOf(JSON.stringify(PROD_FILE)))
    expect(await screen.findByText(/Nothing has changed yet/)).toBeTruthy()
    expect(screen.getByText('Production')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Restore as a new production/ })).toBeTruthy()
    expect(screen.getByLabelText('stream key for YouTube')).toBeTruthy()
    expect(screen.getByLabelText('Run Cam 1 without SRT passphrase')).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Choice for Distribution' })).toBeTruthy()
    expect(screen.getByText(/url: Invalid SRT URL/)).toBeTruthy()
    expect(screen.getByText('Unknown field "foo" ignored')).toBeTruthy()
    // An invalid item still blocks Restore.
    expect((screen.getByRole('button', { name: 'Restore' }) as HTMLButtonElement).disabled).toBe(true)
    expectNewLookOnly()
    expectWarningsInWarningColour()
    expectKeyboardReachable()
    // The warnings list and the Invalid / Conflict marks are in the warning colour.
    expect(screen.getByText('Unknown field "foo" ignored').closest('ul')!.className).toMatch(/--nl-warning/)
    expect(screen.getByText('Invalid').className).toMatch(/--nl-warning/)
    expect(screen.getByText('Conflict').className).toMatch(/--nl-warning/)
  })

  it('a production saved to a file restores from it, with the key typed in the step for passwords and keys', async () => {
    // Save: the file the server builds is written to disk unchanged.
    exportProduction.mockResolvedValueOnce(PROD_FILE)
    const closeSave = vi.fn()
    render(<SaveProductionDialog production={{ id: 'prod-1', name: 'Friday Match' }} onClose={closeSave} />)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(closeSave).toHaveBeenCalled())
    expect(written).toHaveLength(1)
    cleanup()

    // Restore that file.
    planImport.mockResolvedValueOnce(PROD_PLAN)
    applyImport.mockResolvedValueOnce(PROD_RESULT)
    const setKey = vi.spyOn(outputsApi, 'setStreamKey').mockResolvedValueOnce({} as ApiOutput)
    inRouter(<RestoreConfigDialog onClose={vi.fn()} />)
    pick(fileOf(written[0]!))
    await waitFor(() => expect(planImport).toHaveBeenCalledWith(PROD_FILE))
    fireEvent.change(await screen.findByLabelText('stream key for YouTube'), { target: { value: 'abcd-1234' } })
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    await screen.findByText('Restore complete')
    expect(applyImport).toHaveBeenCalledWith({ file: PROD_FILE, resolutions: { dist: 'keepExisting' }, production: { mode: 'new' } })
    expect(setKey).toHaveBeenCalledWith('out-9', 'abcd-1234')
    expect(JSON.stringify(applyImport.mock.calls[0])).not.toContain('abcd-1234')

    // Summary: the source still needs its passphrase; it is a new-look warning box with a purple link.
    expect(screen.getByText(/Still needs a secret \(1\)/)).toBeTruthy()
    const link = screen.getByRole('link', { name: 'Source: Cam 1' })
    expect(link.getAttribute('href')).toBe('/setup?tab=sources&edit=src-9')
    expect(link.className).toMatch(/--nl-accent-text/)
    expect(screen.queryByRole('link', { name: 'Output: YouTube' })).toBeNull()
    expectNewLookOnly()
    expectKeyboardReachable()
    fireEvent.click(screen.getByRole('button', { name: 'Run Cam 1 without passphrase' }))
    expect(screen.queryByText(/Still needs a secret/)).toBeNull()
  })

  it('a refused key stays listed with the reason, in the warning colour', async () => {
    planImport.mockResolvedValueOnce(PROD_PLAN)
    applyImport.mockResolvedValueOnce(PROD_RESULT)
    vi.spyOn(outputsApi, 'setStreamKey').mockRejectedValueOnce(new ApiError('Invalid streamKey', 400))
    inRouter(<RestoreConfigDialog onClose={vi.fn()} />)
    pick(fileOf(JSON.stringify(PROD_FILE)))
    fireEvent.change(await screen.findByLabelText('stream key for YouTube'), { target: { value: 'bad key' } })
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    await screen.findByText('Restore complete')
    const reason = screen.getByText(/stream key not set: Invalid streamKey/)
    expect(reason.className).toMatch(/--nl-warning/)
    expectNewLookOnly()
  })

  it('a refused restore shows the reason in the warning colour and stays on the plan', async () => {
    planImport.mockResolvedValueOnce({ warnings: [], items: [{ kind: 'output', ref: 'out-a', name: 'Distribution', status: 'new' }] })
    applyImport.mockRejectedValueOnce(new ApiError('Output in use', 409))
    inRouter(<RestoreConfigDialog onClose={vi.fn()} />)
    pick(fileOf(JSON.stringify(IO_FILE)))
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/\S/)
    expect(screen.getByRole('button', { name: 'Restore' })).toBeTruthy()
    expectNewLookOnly()
    expectWarningsInWarningColour()
  })
})

// ---------------------------------------------------------------------------
// Audio streams and the recording player
// ---------------------------------------------------------------------------

const SOURCE = { id: 'cam-1', name: 'Cam 1', audioTracks: [1, 2] }

describe('Audio streams, new look', () => {
  it('lists the streams and which tracks use them, as before', async () => {
    vi.spyOn(sourcesApi, 'audioStreams').mockResolvedValueOnce({
      selectedIndex: 1, discovery: 'available',
      streams: [{ index: 0, codec: 'aac', channels: 2 }, { index: 1, codec: 'aac', channels: 2, language: 'eng' }, { index: 2, codec: 'mp2', channels: 2 }],
    } satisfies AudioStreamsResponse)
    const onClose = vi.fn()
    render(<AudioStreamsModal source={SOURCE} onClose={onClose} />)
    const list = await screen.findByRole('list', { name: 'Audio streams' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(3)
    expect(screen.getByText('This source carries 3 audio streams.')).toBeTruthy()
    expect(within(list).getByText('in use as track 1')).toBeTruthy()
    expect(within(list).getByText('in use as track 2')).toBeTruthy()
    expect(within(list).getByText('in use as track 1').className).toMatch(/--nl-accent-text/)
    expectNewLookOnly()
    expectKeyboardReachable()
    pressEscape()
    expect(onClose).toHaveBeenCalled()
  })

  it('a failed list uses the warning colour', async () => {
    vi.spyOn(sourcesApi, 'audioStreams').mockRejectedValueOnce(new Error('down'))
    render(<AudioStreamsModal source={SOURCE} onClose={vi.fn()} />)
    expect((await screen.findByRole('alert')).textContent).toMatch(/Could not list the audio streams/)
    expectNewLookOnly()
    expectWarningsInWarningColour()
  })
})

const RECORDING: ApiRecording = {
  id: 'recording-1', productionId: 'prod-1', bucket: 'recordings', key: 'prod-1/first.mp4',
  sizeBytes: 1024, durationMs: 60_000, startedAt: '2026-12-29T10:00:00.000Z',
  createdAt: '2026-12-29T10:05:00.000Z', updatedAt: '2026-12-29T10:05:00.000Z',
  playbackUrl: 'https://s3.example.com/recordings/first.mp4?X-Amz-Signature=a',
}

describe('Recording player, new look', () => {
  it('plays a recording from a freshly fetched link', async () => {
    const fetchFresh = vi.fn(() => Promise.resolve({ ...RECORDING, playbackUrl: 'https://s3.example.com/recordings/first.mp4?X-Amz-Signature=fresh' }))
    useRecordingsStore.setState({ fetchFresh })
    const onClose = vi.fn()
    render(<RecordingPlayerModal recording={RECORDING} title="Evening News" onClose={onClose} />)
    await waitFor(() => expect(document.querySelector('video')).toBeTruthy())
    const video = document.querySelector('video')!
    expect(video.getAttribute('src')).toBe('https://s3.example.com/recordings/first.mp4?X-Amz-Signature=fresh')
    expect(video.hasAttribute('controls')).toBe(true)
    expect(fetchFresh).toHaveBeenCalledWith('recording-1')
    expectNewLookOnly()
    expectKeyboardReachable()
    pressEscape()
    expect(onClose).toHaveBeenCalled()
  })

  it('a failed fetch shows the reason in the warning colour, and Retry fetches again', async () => {
    const fetchFresh = vi.fn()
      .mockRejectedValueOnce(new ApiError('Storage unavailable', 503))
      .mockResolvedValueOnce(RECORDING)
    useRecordingsStore.setState({ fetchFresh })
    render(<RecordingPlayerModal recording={RECORDING} title="Evening News" onClose={vi.fn()} />)
    const alert = await screen.findByRole('alert')
    expect(alert.className).not.toMatch(/red/)
    expectNewLookOnly()
    expectWarningsInWarningColour()
    expectKeyboardReachable()
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(document.querySelector('video')).toBeTruthy())
    expect(fetchFresh).toHaveBeenCalledTimes(2)
  })
})

// ---------------------------------------------------------------------------
// The two shortcut windows
// ---------------------------------------------------------------------------

const CUT = ACTION_DEFINITIONS['transition.cut'].description
const AUTO = ACTION_DEFINITIONS['transition.auto'].description

function rowOf(description: string): HTMLElement {
  return screen.getByText(description).parentElement as HTMLElement
}

describe('Keyboard shortcuts window, new look', () => {
  beforeEach(() => { useKeymapStore.setState({ keymap: { ...DEFAULT_KEYMAP } }) })

  it('sentence-case title and groups; a shortcut can be changed and saved', () => {
    const onClose = vi.fn()
    render(<KeyboardShortcutsDialog open onClose={onClose} />)
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Transitions' })).toBeTruthy()
    expectNewLookOnly()
    expectKeyboardReachable()
    const capture = within(rowOf(CUT)).getByRole('button', { name: formatChord('Space') })
    fireEvent.click(capture)
    const pressing = within(rowOf(CUT)).getByRole('button', { name: 'Press keys…' })
    // The key being changed is purple, not orange.
    expect(pressing.getAttribute('aria-pressed')).toBe('true')
    expectNewLookOnly()
    fireEvent.keyDown(window, { key: 'j', code: 'KeyJ' })
    expect(within(rowOf(CUT)).getByRole('button', { name: formatChord('KeyJ') })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(useKeymapStore.getState().keymap.KeyJ).toBe('transition.cut')
    expect(useKeymapStore.getState().keymap.Space).toBeUndefined()
    expect(onClose).toHaveBeenCalled()
  })

  it('a key that is taken is refused with a warning in the warning colour, not red', () => {
    render(<KeyboardShortcutsDialog open onClose={vi.fn()} />)
    fireEvent.click(within(rowOf(CUT)).getByRole('button', { name: formatChord('Space') }))
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' })
    expect(screen.getByText(new RegExp(`already bound to "${AUTO}"`))).toBeTruthy()
    expectNewLookOnly()
    expectWarningsInWarningColour()
    // Escape while changing a key cancels the change and keeps the window open, as before.
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' })
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy()
    expect(within(rowOf(CUT)).getByRole('button', { name: formatChord('Space') })).toBeTruthy()
  })

  it('a shortcut can be cleared and everything reset to the defaults', () => {
    render(<KeyboardShortcutsDialog open onClose={vi.fn()} />)
    fireEvent.click(within(rowOf(CUT)).getByRole('button', { name: `Clear binding: ${CUT}` }))
    expect(within(rowOf(CUT)).getByRole('button', { name: 'Unassigned' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }))
    expect(within(rowOf(CUT)).getByRole('button', { name: formatChord('Space') })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(useKeymapStore.getState().keymap).toEqual(DEFAULT_KEYMAP)
  })

  it('exports the shortcuts to a file and imports them back', async () => {
    let exported = ''
    const createObjectURL = vi.fn((blob: Blob) => { void blob.text().then((t) => { exported = t }); return 'blob:keymap' })
    URL.createObjectURL = createObjectURL as unknown as typeof URL.createObjectURL
    render(<KeyboardShortcutsDialog open onClose={vi.fn()} />)
    fireEvent.click(within(rowOf(CUT)).getByRole('button', { name: formatChord('Space') }))
    fireEvent.keyDown(window, { key: 'j', code: 'KeyJ' })
    fireEvent.click(screen.getByRole('button', { name: 'Export' }))
    expect(createObjectURL).toHaveBeenCalled()
    await waitFor(() => expect(exported).not.toBe(''))
    expect((JSON.parse(exported) as Keymap).KeyJ).toBe('transition.cut')
    expect(screen.getByText('Exported current keymap to a JSON file.')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }))
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File([exported], 'open-live-keymap.json', { type: 'application/json' })] } })
    })
    await screen.findByText(/Imported \d+ binding\(s\)\. Press Save to apply\./)
    expect(within(rowOf(CUT)).getByRole('button', { name: formatChord('KeyJ') })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(useKeymapStore.getState().keymap.KeyJ).toBe('transition.cut')

    // A bad file is refused in the warning colour.
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File(['nope'], 'x.json', { type: 'application/json' })] } })
    })
    expect(await screen.findByText(/not a valid keymap JSON/)).toBeTruthy()
    expectNewLookOnly()
    expectWarningsInWarningColour()
  })

  it('Escape closes the window when no key is being changed, as before', () => {
    const onClose = vi.fn()
    render(<KeyboardShortcutsDialog open onClose={onClose} />)
    pressEscape()
    expect(onClose).toHaveBeenCalled()
  })
})

describe('Shortcuts cheat sheet (?), new look', () => {
  it('lists the active shortcuts with a sentence-case title and groups; Escape closes it', () => {
    const onClose = vi.fn()
    render(<ShortcutsHelpOverlay open onClose={onClose} keymap={{ ...DEFAULT_KEYMAP }} />)
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Transitions' })).toBeTruthy()
    expect(within(rowOf(CUT).parentElement!).getByText(formatChord('Space'))).toBeTruthy()
    expectNewLookOnly()
    expectKeyboardReachable()
    pressEscape()
    expect(onClose).toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------------------
// Copy buttons
// ---------------------------------------------------------------------------

describe('Copy buttons, new look', () => {
  let writeText: ReturnType<typeof vi.fn>
  beforeEach(() => {
    writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  })

  it('copies the address, with the label as given (no capitals) and a visible focus', async () => {
    render(<InlineCopyButton label="Copy address to send to" value="srt://ingest:9000" />)
    const button = screen.getByRole('button', { name: 'Copy address to send to' })
    expect(button.getAttribute('title')).toBe('srt://ingest:9000')
    expectNewLookOnly()
    expectKeyboardReachable()
    fireEvent.click(button)
    expect(writeText).toHaveBeenCalledWith('srt://ingest:9000')
    await waitFor(() => expect(button.querySelector('path[d="M4 12l6 6L20 6"]')).toBeTruthy())
    expectNewLookOnly()
  })

  it('the control room copy buttons say WHIP in / WHEP out / SRT out and copy the same addresses', () => {
    const production = {
      id: 'p1', name: 'Evening News', status: 'active',
      sources: [], graphicAssignments: [],
      outputAssignments: [{ outputId: 'o-srt' }, { outputId: 'o-whep' }],
      pgmWhepEndpoint: 'https://whep/pgm',
      whipEndpoints: [{ mixerInput: 'video_in_0', url: 'https://whip/0' }],
      whepOutputUrls: [{ outputId: 'o-whep', url: 'https://whep/web' }],
    } as unknown as Production
    const outputs: ApiOutput[] = [
      { id: 'o-srt', name: 'Distribution', outputType: 'mpegtssrt', url: 'srt://cdn.example.com:9000?mode=caller', createdAt: '', updatedAt: '' },
      { id: 'o-whep', name: 'Web', outputType: 'whep', createdAt: '', updatedAt: '' },
    ]
    render(<ProductionEndpointPills production={production} outputs={outputs} stromHost="strom.example" />)
    const labels = screen.getAllByRole('button').map((b) => b.textContent)
    expect(labels).toEqual(['WHIP in: Input 1', 'WHEP out: Program', 'SRT out: Distribution', 'WHEP out: Web'])
    expect(screen.getByRole('button', { name: 'WHEP out: Program' }).getAttribute('title')).toBe('https://whep/pgm')
    expect(screen.getByRole('button', { name: 'SRT out: Distribution' }).getAttribute('title')).toBe('srt://cdn.example.com:9000?mode=caller')
    fireEvent.click(screen.getByRole('button', { name: 'WHIP in: Input 1' }))
    expect(writeText).toHaveBeenCalledWith('https://whip/0')
    expectNewLookOnly()
    expectKeyboardReachable()
  })
})

// ---------------------------------------------------------------------------
// The number fields of the audio effects
// ---------------------------------------------------------------------------

const GAIN: ParamRange = { min: -20, max: 20, step: 0.5, unit: 'dB', label: 'Gain' }

describe('Audio effect number fields, new look', () => {
  it('a typed value is sent on Enter; out of range is not sent and is shown in the warning colour', () => {
    const onChange = vi.fn()
    render(<ParamControl id="fx-gain" range={GAIN} label="Gain" value={0} rejected={false} onChange={onChange} />)
    const field = screen.getByLabelText('Gain') as HTMLInputElement
    expectNewLookOnly()
    expectKeyboardReachable()
    fireEvent.change(field, { target: { value: '6' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(onChange).toHaveBeenLastCalledWith(6)
    fireEvent.change(field, { target: { value: '99' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alert').textContent).toMatch(/Must be -20 to 20 dB — not sent/)
    expect(field.getAttribute('aria-invalid')).toBe('true')
    expect(field.className).toMatch(/--nl-warning/)
    expectNewLookOnly()
    expectWarningsInWarningColour()
    // Escape drops the typed value, as before.
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(field.value).toBe('6.0')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a value the server refused is marked in the warning colour, not red', () => {
    render(<ParamControl id="fx-gain" range={GAIN} label="Gain" value={3} rejected onChange={vi.fn()} />)
    expect((screen.getByLabelText('Gain') as HTMLInputElement).className).toMatch(/--nl-warning/)
    expect(screen.getByLabelText('Gain slider').className).toMatch(/--nl-warning/)
    expectNewLookOnly()
  })
})

// ---------------------------------------------------------------------------
// Classic is unchanged
// ---------------------------------------------------------------------------

describe('Classic renders as before', () => {
  beforeEach(() => {
    setLook('classic')
    useKeymapStore.setState({ keymap: { ...DEFAULT_KEYMAP } })
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(() => Promise.resolve()) } })
  })

  it('Save configuration keeps the orange Save and the orange "Tick at least one section"', () => {
    render(<SaveIoConfigDialog onClose={vi.fn()} />)
    expect(screen.queryByTestId('nl-modal')).toBeNull()
    expect(screen.getByRole('button', { name: 'Save' }).className).toMatch(/border-orange-500/)
    for (const box of screen.getAllByRole('checkbox')) fireEvent.click(box)
    expect(screen.getByText('Tick at least one section.').className).toBe('text-xs text-orange-400')
  })

  it('Restore from file keeps its capital-letter headings and red/amber marks', async () => {
    planImport.mockResolvedValueOnce({
      ...PROD_PLAN,
      items: [...PROD_PLAN.items, { kind: 'output', ref: 'bad', name: 'Broken', status: 'invalid', reason: 'url: Invalid SRT URL' }],
    })
    inRouter(<RestoreConfigDialog onClose={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Choose file' }).className).toMatch(/border-orange-500/)
    pick(fileOf(JSON.stringify(PROD_FILE)))
    await screen.findByText(/Nothing has changed yet/)
    expect(screen.getByText('Production').className).toBe('px-1 text-xs uppercase tracking-wider text-[--color-text-muted]')
    expect(screen.getByText('Invalid').className).toMatch(/text-red-400/)
    expect(screen.getByText('url: Invalid SRT URL').className).toBe('text-red-400')
    expect(screen.getByText('Unknown field "foo" ignored').closest('ul')!.className).toBe('text-xs text-amber-400 list-disc pl-4')
  })

  it('Audio streams keeps its error in red', async () => {
    vi.spyOn(sourcesApi, 'audioStreams').mockRejectedValueOnce(new Error('down'))
    render(<AudioStreamsModal source={SOURCE} onClose={vi.fn()} />)
    expect((await screen.findByRole('alert')).className).toBe('text-xs text-red-400')
  })

  it('the recording player keeps its red error box', async () => {
    useRecordingsStore.setState({ fetchFresh: vi.fn(() => Promise.reject(new ApiError('Storage unavailable', 503))) })
    render(<RecordingPlayerModal recording={RECORDING} title="Evening News" onClose={vi.fn()} />)
    expect((await screen.findByRole('alert')).className).toMatch(/border-red-900/)
  })

  it('the shortcut windows keep "Keyboard Shortcuts" and their capital-letter group names', () => {
    render(<KeyboardShortcutsDialog open onClose={vi.fn()} />)
    expect(screen.getByRole('heading', { name: 'Keyboard Shortcuts' })).toBeTruthy()
    expect(screen.getByText('Transitions').className).toMatch(/uppercase/)
    fireEvent.click(within(rowOf(CUT)).getByRole('button', { name: formatChord('Space') }))
    expect(within(rowOf(CUT)).getByRole('button', { name: 'Press keys…' }).className).toMatch(/border-orange-500/)
    cleanup()
    render(<ShortcutsHelpOverlay open onClose={vi.fn()} keymap={{ ...DEFAULT_KEYMAP }} />)
    expect(screen.getByRole('heading', { name: 'Keyboard Shortcuts' })).toBeTruthy()
    expect(screen.getByText('Transitions').className).toMatch(/uppercase/)
  })

  it('the copy buttons keep their capitals and labels', () => {
    render(<InlineCopyButton label="Ingest address" value="srt://x" />)
    expect(screen.getByText('Ingest address').className).toBe('uppercase tracking-wide')
  })

  it('the effect number field keeps its red border when refused', () => {
    render(<ParamControl id="fx-gain" range={GAIN} label="Gain" value={3} rejected onChange={vi.fn()} />)
    expect((screen.getByLabelText('Gain') as HTMLInputElement).className).toMatch(/border-red-500/)
  })
})
