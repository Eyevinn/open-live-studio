// @vitest-environment jsdom
/**
 * Outputs tab, "TAMS (Replay capture)" output type (OL-83 §8.3, AC3): the
 * storage picker lists `?kind=tams` connections (empty state with Save
 * disabled), the fields show the instance defaults as placeholders, the
 * expected replay delay follows the typed segment length, empty fields are
 * omitted on create and sent as null on patch, and the capability banner.
 * A TAMS output stays editable while a production using it is live.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  outputsApi,
  serverInfoApi,
  storageConnectionsApi,
  type ApiOutput,
  type ApiStorageConnection,
  type ApiTamsStorageConnection,
  type TamsDefaultsView,
} from '@/lib/api'
import { useOutputsStore } from '@/store/outputs.store'
import { useProductionsStore } from '@/store/productions.store'
import { NO_TAMS_STORAGE, TAMS_CAPABILITY_MISSING } from '@/lib/tamsOutput'
import { OutputsPanel } from './OutputsPanel'

const TS = '2026-12-02T00:00:00.000Z'
const GATEWAY: ApiTamsStorageConnection = {
  id: 'stconn-tams', kind: 'tams', name: 'Venue replay', gatewayUrl: 'https://tams.venue.example.com',
  authMode: 'static', modeOverridden: false, tokenSet: false, createdAt: TS, updatedAt: TS,
}
const DEFAULTS: TamsDefaultsView = {
  defaults: { segmentMs: 1000, retentionS: 0, container: 'mpegts', videoBitrateKbps: 4000, maxInputs: 4 },
  ranges: { segmentMs: [200, 10000], retentionS: [30, 2592000], videoBitrateKbps: [500, 50000] },
  capability: { state: 'ok' },
}
const REPLAY: ApiOutput = {
  id: 'out-tams', name: 'Replay', outputType: 'tams', connectionId: 'stconn-tams',
  tams: { segmentMs: 500 },
  tamsEffective: { segmentMs: 500, retentionS: 0, container: 'mpegts', videoBitrateKbps: 4000 },
  expectedDelayMs: { low: 1500, high: 2200 },
  createdAt: TS, updatedAt: TS,
}

let listSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.spyOn(outputsApi, 'list').mockResolvedValue([REPLAY])
  vi.spyOn(outputsApi, 'tamsDefaults').mockResolvedValue(DEFAULTS)
  listSpy = vi.spyOn(storageConnectionsApi, 'list').mockImplementation(async (kind?: string) =>
    (kind === 'tams' ? [GATEWAY] : [GATEWAY]) as ApiStorageConnection[])
  vi.spyOn(serverInfoApi, 'get').mockResolvedValue(null as never)
  useOutputsStore.setState({ outputs: [], isLoading: false, lastFetchedAt: Date.now() })
  useProductionsStore.setState({ productions: [] })
})

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

async function openNewTams() {
  render(<OutputsPanel />)
  await screen.findByText('Replay')
  fireEvent.click(screen.getByRole('button', { name: '+ New Output' }))
  fireEvent.click(screen.getByRole('button', { name: 'TAMS (Replay capture)' }))
}

function saveButton(): HTMLButtonElement {
  const all = screen.getAllByRole('button', { name: 'Save' }) as HTMLButtonElement[]
  return all[all.length - 1]!
}

describe('Outputs tab — TAMS output', () => {
  it('lists only TAMS storage (?kind=tams) and shows the defaults as placeholders', async () => {
    await openNewTams()
    await waitFor(() => expect(listSpy).toHaveBeenCalledWith('tams'))
    const picker = await screen.findByLabelText('Storage') as HTMLSelectElement
    expect(picker.value).toBe('stconn-tams')
    await waitFor(() => expect((screen.getByLabelText('Segment length (ms)') as HTMLInputElement).placeholder).toBe('1000'))
    expect((screen.getByLabelText('Video bitrate (kbps)') as HTMLInputElement).placeholder).toBe('4000')
    expect(screen.getByRole('option', { name: 'Instance default (keep all)' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Instance default (MPEG-TS)' })).toBeTruthy()
  })

  it('shows the expected replay delay and changes it as the segment length is typed', async () => {
    await openNewTams()
    expect((await screen.findByTestId('tams-output-delay')).textContent).toBe('Expected replay delay ≈ 2.5 to 3.7 s')
    fireEvent.change(screen.getByLabelText('Segment length (ms)'), { target: { value: '500' } })
    expect(screen.getByTestId('tams-output-delay').textContent).toBe('Expected replay delay ≈ 1.5 to 2.2 s')
  })

  it('creates with empty fields omitted', async () => {
    const create = vi.spyOn(outputsApi, 'create').mockResolvedValue({ ...REPLAY, id: 'out-new', name: 'Replay 1 s', tams: {} })
    await openNewTams()
    await screen.findByLabelText('Storage')
    fireEvent.change(screen.getByPlaceholderText('Replay 1 s'), { target: { value: 'Replay 1 s' } })
    fireEvent.change(screen.getByLabelText('Container'), { target: { value: 'mp4' } })
    fireEvent.click(saveButton())
    await waitFor(() => expect(create).toHaveBeenCalledWith({
      name: 'Replay 1 s', outputType: 'tams', connectionId: 'stconn-tams', tams: { container: 'mp4' },
    }))
  })

  it('with no TAMS storage: "No TAMS storage" and Save disabled', async () => {
    listSpy.mockResolvedValue([])
    await openNewTams()
    expect(await screen.findByText(NO_TAMS_STORAGE)).toBeTruthy()
    fireEvent.change(screen.getByPlaceholderText('Replay 1 s'), { target: { value: 'Replay' } })
    expect(saveButton().disabled).toBe(true)
  })

  it('shows the capability banner when Strom cannot capture to TAMS', async () => {
    vi.mocked(outputsApi.tamsDefaults).mockResolvedValue({ ...DEFAULTS, capability: { state: 'missing', reason: 'no tams_key' } })
    await openNewTams()
    expect(await screen.findByText(TAMS_CAPABILITY_MISSING)).toBeTruthy()
  })

  it('edits while live and sends an emptied field as null, then says it applies from the next activation', async () => {
    useProductionsStore.setState({
      productions: [{ id: 'p1', name: 'Live', status: 'active', sources: [], graphicAssignments: [], outputAssignments: [{ outputId: 'out-tams', feeds: { program: true, sources: [] } }] }],
    })
    const update = vi.spyOn(outputsApi, 'update').mockResolvedValue({ ...REPLAY, tams: {}, appliesFrom: 'next-activation' })
    render(<OutputsPanel />)
    await screen.findByText('Replay')
    const edit = screen.getByRole('button', { name: 'Edit' }) as HTMLButtonElement
    expect(edit.disabled).toBe(false)
    fireEvent.click(edit)
    const segment = await screen.findByLabelText('Segment length (ms)') as HTMLInputElement
    expect(segment.value).toBe('500')
    expect(screen.getByText(/A production using this output is live/)).toBeTruthy()
    await screen.findByRole('option', { name: 'Venue replay' })
    fireEvent.change(segment, { target: { value: '' } })
    fireEvent.click(saveButton())
    await waitFor(() => expect(update).toHaveBeenCalledWith('out-tams', { tams: { segmentMs: null } }))
    expect(await screen.findByText('Replay saved. A production using it is live: applies from the next activation.')).toBeTruthy()
  })
})
