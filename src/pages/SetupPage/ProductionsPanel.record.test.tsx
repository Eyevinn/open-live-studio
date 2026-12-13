// @vitest-environment jsdom
/**
 * Record rows in Production Options (OL-87, open-live-studio#281): a Program
 * row and one row per source, each with an S3 box (a Recording output is
 * assigned) and a TAMS box (a TAMS output is assigned). Program S3 writes
 * `feeds.program` on the recording assignment (OL-86, open-live#673), a
 * source's S3 its `record`, Program TAMS `feeds.program` and a source's TAMS
 * `feeds.sources` on the TAMS assignment. There is no Feeds block and no TAMS
 * tags block under the TAMS output; the capture indicators sit on the rows.
 * The one-TAMS rule and the polled status are kept from OL-83 §8.4/§8.5.
 * The S3 limit comes from server-info `recording.maxInputs` (OL-90,
 * open-live-studio#284), else from the first `record-cap-reached` refusal.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import {
  ApiError,
  outputsApi,
  productionConfigsApi,
  productionsApi,
  type ApiOutput,
  type OutputFeeds,
  type ProgramFeeds,
  type ServerInfo,
  type SourceRecordResult,
  type TamsCaptureFlowStatus,
  type TamsDefaultsView,
  type TamsStatusView,
} from '@/lib/api'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useSourcesStore, type Source } from '@/store/sources.store'
import { useOutputsStore } from '@/store/outputs.store'
import { ONE_TAMS_PER_PRODUCTION, TAMS_LOWEST_INPUT_NOTE, TAMS_STATUS_POLL_MS } from '@/lib/tamsOutput'
import { RECORD_LIVE_NOTE, RECORD_UNSUPPORTED_SOURCE } from '@/lib/input-recording'
import { ProductionOptionsModal } from './ProductionsPanel'

// Server-info as the shared hook returns it; null is an older backend (no route).
let mockInfo: ServerInfo | null = null
const refreshServerInfo = vi.fn(async () => {})
vi.mock('@/hooks/useServerInfo', () => ({ refreshServerInfo: () => refreshServerInfo(), useServerInfo: () => ({ info: mockInfo, loaded: true }) }))

const TS = '2026-12-02T00:00:00.000Z'
const CAM1: Source = { id: 'cam-1', name: 'Cam 1', address: 'srt://cam1', streamType: 'srt', status: 'active', color: '#fff' }
const CAM2: Source = { id: 'cam-2', name: 'Cam 2', address: 'srt://cam2', streamType: 'srt', status: 'active', color: '#fff' }
const CAM3: Source = { id: 'cam-3', name: 'Cam 3', address: 'srt://cam3', streamType: 'srt', status: 'active', color: '#fff' }
const HTML: Source = { id: 'gfx-1', name: 'Lower third', address: 'https://gfx', streamType: 'html', status: 'active', color: '#fff' }

function tamsOutput(id: string, name: string): ApiOutput {
  return { id, name, outputType: 'tams', connectionId: 'stconn-tams', tams: {}, createdAt: TS, updatedAt: TS }
}
const STORE_A = tamsOutput('out-tams-a', 'Store A')
const STORE_B = tamsOutput('out-tams-b', 'Store B')
const ARCHIVE: ApiOutput = { id: 'out-rec', name: 'Archive', outputType: 'recording', createdAt: TS, updatedAt: TS }

const DEFAULTS: TamsDefaultsView = {
  defaults: { segmentMs: 1000, retentionS: 0, container: 'mpegts', videoBitrateKbps: 4000, maxInputs: 2 },
  ranges: { segmentMs: [200, 10000], retentionS: [30, 2592000], videoBitrateKbps: [500, 50000] },
  capability: { state: 'ok' },
}

const BOTH = [{ outputId: 'out-rec' }, { outputId: 'out-tams-a', feeds: { program: true, sources: [] } }]

function production(overrides: Partial<Production> = {}): Production {
  return {
    id: 'p1', name: 'Match', status: 'inactive',
    sources: [
      { sourceId: 'cam-1', mixerInput: 'video_in_0' },
      { sourceId: 'cam-2', mixerInput: 'video_in_1' },
      { sourceId: 'cam-1', mixerInput: 'video_in_2' },
      { sourceId: 'cam-3', mixerInput: 'video_in_3' },
    ],
    graphicAssignments: [],
    outputAssignments: BOTH,
    ...overrides,
  }
}

function renderModal(prod: Production) {
  useProductionsStore.setState({ productions: [prod] })
  return render(<ProductionOptionsModal production={prod} onClose={() => {}} />)
}

function box(name: string): HTMLInputElement {
  return screen.getByRole('checkbox', { name }) as HTMLInputElement
}

/** Stores what the PATCH sends, like the backend (OL-82 §3.3, OL-86). */
function mockFeedsPatch() {
  return vi.spyOn(productionsApi, 'setOutputFeeds').mockImplementation(async (_id, outputId, feeds) => {
    const current = useProductionsStore.getState().productions[0]!.outputAssignments.find((a) => a.outputId === outputId)?.feeds
    const next: OutputFeeds | ProgramFeeds = outputId === 'out-rec'
      ? { program: feeds.program ?? true }
      : { program: feeds.program ?? current?.program ?? true, sources: feeds.sources ?? (current as OutputFeeds | undefined)?.sources ?? [] }
    return { outputId, feeds: next, appliesFrom: 'now' }
  })
}

function recordResult(mixerInput: string, record: 'off' | 'transcode'): SourceRecordResult {
  return {
    mixerInput, sourceId: 'cam', record, appliesFrom: 'next-activation',
    currentlyRecording: false, recordingOutputAssigned: true, _rev: '1',
  }
}

beforeEach(() => {
  mockInfo = null
  refreshServerInfo.mockClear()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.spyOn(productionConfigsApi, 'list').mockResolvedValue([])
  vi.spyOn(outputsApi, 'tamsDefaults').mockResolvedValue(DEFAULTS)
  useSourcesStore.setState({ sources: [CAM1, CAM2, CAM3, HTML] })
  useOutputsStore.setState({ outputs: [STORE_A, STORE_B, ARCHIVE], isLoading: false, lastFetchedAt: Date.now() })
})

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('which record choices appear (AC 1)', () => {
  it('with a Recording and a TAMS output: S3 and TAMS on Program and every source', () => {
    renderModal(production())
    for (const name of ['Program', 'Cam 1', 'Cam 2', 'Cam 3']) {
      expect(screen.getAllByRole('checkbox', { name: `Record ${name} to S3` }).length).toBeGreaterThan(0)
      expect(screen.getAllByRole('checkbox', { name: `Record ${name} to TAMS` }).length).toBeGreaterThan(0)
    }
    // One row per pad: Cam 1 is on two pads.
    expect(screen.getAllByRole('checkbox', { name: 'Record Cam 1 to S3' })).toHaveLength(2)
  })

  it('with only a Recording output: only S3', () => {
    renderModal(production({ outputAssignments: [{ outputId: 'out-rec' }] }))
    expect(box('Record Program to S3')).toBeTruthy()
    expect(box('Record Cam 2 to S3')).toBeTruthy()
    expect(screen.queryAllByRole('checkbox', { name: /to TAMS$/ })).toHaveLength(0)
  })

  it('with only a TAMS output: only TAMS', () => {
    renderModal(production({ outputAssignments: [{ outputId: 'out-tams-a', feeds: { program: true, sources: [] } }] }))
    expect(box('Record Program to TAMS')).toBeTruthy()
    expect(box('Record Cam 2 to TAMS')).toBeTruthy()
    expect(screen.queryAllByRole('checkbox', { name: /to S3$/ })).toHaveLength(0)
  })

  it('with neither: no record choice and no warning per row', () => {
    renderModal(production({ outputAssignments: [], sources: [{ sourceId: 'cam-1', mixerInput: 'video_in_0', record: 'transcode' }] }))
    expect(screen.queryByText('Record to')).toBeNull()
    expect(screen.queryAllByRole('checkbox', { name: /^Record / })).toHaveLength(0)
    expect(screen.queryByText(/No Recording output is assigned/)).toBeNull()
  })
})

describe('TAMS choices write the same feeds as the old Feeds block (AC 2)', () => {
  it('ticking TAMS on two sources and Program PATCHes feeds on the TAMS assignment', async () => {
    const patch = mockFeedsPatch()
    renderModal(production({ outputAssignments: [{ outputId: 'out-rec' }, { outputId: 'out-tams-a', feeds: { program: false, sources: [] } }] }))
    fireEvent.click(box('Record Cam 2 to TAMS'))
    await waitFor(() => expect(patch).toHaveBeenCalledWith('p1', 'out-tams-a', { sources: ['cam-2'] }))
    await waitFor(() => expect(box('Record Cam 2 to TAMS').checked).toBe(true))
    fireEvent.click(box('Record Cam 3 to TAMS'))
    await waitFor(() => expect(patch).toHaveBeenLastCalledWith('p1', 'out-tams-a', { sources: ['cam-2', 'cam-3'] }))
    fireEvent.click(box('Record Program to TAMS'))
    await waitFor(() => expect(patch).toHaveBeenLastCalledWith('p1', 'out-tams-a', { program: true }))
    await waitFor(() => expect(useProductionsStore.getState().productions[0]!.outputAssignments[1]!.feeds)
      .toEqual({ program: true, sources: ['cam-2', 'cam-3'] }))
  })

  it('a source on several pads is one TAMS feed: both of its rows tick together', async () => {
    mockFeedsPatch()
    renderModal(production())
    const [first, second] = screen.getAllByRole('checkbox', { name: 'Record Cam 1 to TAMS' }) as HTMLInputElement[]
    expect(first!.title).toBe(TAMS_LOWEST_INPUT_NOTE)
    fireEvent.click(first!)
    await waitFor(() => expect(second!.checked).toBe(true))
  })

  it('disables the remaining TAMS boxes once maxInputs sources are ticked, with the cap as tooltip', async () => {
    renderModal(production({ outputAssignments: [{ outputId: 'out-tams-a', feeds: { program: true, sources: ['cam-1', 'cam-2'] } }] }))
    await waitFor(() => expect(box('Record Cam 3 to TAMS').disabled).toBe(true))
    expect(box('Record Cam 3 to TAMS').title).toBe('At most 2 sources are captured per production')
    expect(box('Record Cam 2 to TAMS').disabled).toBe(false)
    expect(box('Record Program to TAMS').disabled).toBe(false)
    expect(screen.queryByText('At most 2 sources are captured per production')).toBeNull()
  })

  it('shows a failed PATCH inline', async () => {
    vi.spyOn(productionsApi, 'setOutputFeeds').mockRejectedValue(new ApiError('feeds.sources: cam-9 is not assigned to this production', 400))
    renderModal(production())
    fireEvent.click(box('Record Cam 3 to TAMS'))
    expect(await screen.findByText('feeds.sources: cam-9 is not assigned to this production')).toBeTruthy()
  })
})

describe('Program S3 (AC 3, OL-86)', () => {
  it('is on by default and unticking it PATCHes feeds.program: false on the recording assignment', async () => {
    const patch = mockFeedsPatch()
    const record = vi.spyOn(productionsApi, 'setSourceRecord')
    renderModal(production({
      outputAssignments: [{ outputId: 'out-rec' }],
      sources: [{ sourceId: 'cam-1', mixerInput: 'video_in_0', record: 'transcode' }, { sourceId: 'cam-2', mixerInput: 'video_in_1' }],
    }))
    expect(box('Record Program to S3').checked).toBe(true)
    fireEvent.click(box('Record Program to S3'))
    await waitFor(() => expect(patch).toHaveBeenCalledWith('p1', 'out-rec', { program: false }))
    await waitFor(() => expect(box('Record Program to S3').checked).toBe(false))
    // Only that source still records: its own `record` is untouched.
    expect(box('Record Cam 1 to S3').checked).toBe(true)
    expect(box('Record Cam 2 to S3').checked).toBe(false)
    expect(record).not.toHaveBeenCalled()
  })

  it("a source's S3 PUTs its record", async () => {
    const record = vi.spyOn(productionsApi, 'setSourceRecord').mockResolvedValue(recordResult('video_in_1', 'transcode'))
    renderModal(production({ outputAssignments: [{ outputId: 'out-rec' }] }))
    fireEvent.click(box('Record Cam 2 to S3'))
    await waitFor(() => expect(record).toHaveBeenCalledWith('p1', 'video_in_1', 'transcode'))
    await waitFor(() => expect(box('Record Cam 2 to S3').checked).toBe(true))
  })

  it('with an older backend (no published limit) learns it from a cap refusal and disables further S3 boxes with it as tooltip (OL-90 AC3)', async () => {
    mockInfo = { stromHost: 'strom.example.com' }
    const msg = 'At most 1 inputs can be recorded per production'
    vi.spyOn(productionsApi, 'setSourceRecord').mockRejectedValue(new ApiError(msg, 409, { error: msg, statusCode: 409, reason: 'record-cap-reached' }))
    renderModal(production({
      outputAssignments: [{ outputId: 'out-rec' }],
      sources: [
        { sourceId: 'cam-1', mixerInput: 'video_in_0', record: 'transcode' },
        { sourceId: 'cam-2', mixerInput: 'video_in_1' },
        { sourceId: 'cam-3', mixerInput: 'video_in_2' },
      ],
    }))
    fireEvent.click(box('Record Cam 2 to S3'))
    expect(await screen.findByRole('alert')).toBeTruthy()
    await waitFor(() => expect(box('Record Cam 3 to S3').disabled).toBe(true))
    expect(box('Record Cam 3 to S3').title).toBe('At most 1 inputs are recorded to S3 per production')
    // The ticked one can still be unticked.
    expect(box('Record Cam 1 to S3').disabled).toBe(false)
  })
})

describe('S3 limit published by the backend (OL-90)', () => {
  const nine: Source[] = Array.from({ length: 9 }, (_, i) => ({
    id: `cam-${i + 1}`, name: `Cam ${i + 1}`, address: `srt://cam${i + 1}`, streamType: 'srt', status: 'active', color: '#fff',
  }))
  function withLimit(maxInputs: number) {
    mockInfo = { stromHost: 'strom.example.com', recording: { maxInputs } }
  }

  it('reads server-info again when Production Options opens', () => {
    renderModal(production())
    expect(refreshServerInfo).toHaveBeenCalled()
  })

  it('AC1: once the limit is reached every unticked S3 box is disabled with the tooltip, with no refused click first', async () => {
    withLimit(2)
    const record = vi.spyOn(productionsApi, 'setSourceRecord')
    renderModal(production({
      outputAssignments: [{ outputId: 'out-rec' }],
      sources: [
        { sourceId: 'cam-1', mixerInput: 'video_in_0', record: 'transcode' },
        { sourceId: 'cam-2', mixerInput: 'video_in_1', record: 'transcode' },
        { sourceId: 'cam-3', mixerInput: 'video_in_2' },
      ],
    }))
    expect(box('Record Cam 3 to S3').disabled).toBe(true)
    expect(box('Record Cam 3 to S3').title).toBe('At most 2 inputs are recorded to S3 per production')
    // The ticked ones can still be unticked, and Program is not an input.
    expect(box('Record Cam 1 to S3').disabled).toBe(false)
    expect(box('Record Cam 2 to S3').disabled).toBe(false)
    expect(box('Record Program to S3').disabled).toBe(false)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(record).not.toHaveBeenCalled()
  })

  it('AC1: below the limit the S3 boxes stay enabled', () => {
    withLimit(8)
    renderModal(production({ outputAssignments: [{ outputId: 'out-rec' }] }))
    expect(box('Record Cam 3 to S3').disabled).toBe(false)
  })

  it('AC2: with the default limit of 8, 8 sources can be ticked for S3 and 8 for TAMS in one production', async () => {
    withLimit(8)
    vi.spyOn(outputsApi, 'tamsDefaults').mockResolvedValue({ ...DEFAULTS, defaults: { ...DEFAULTS.defaults, maxInputs: 8 } })
    useSourcesStore.setState({ sources: nine })
    const record = vi.spyOn(productionsApi, 'setSourceRecord').mockResolvedValue(recordResult('video_in_7', 'transcode'))
    const patch = mockFeedsPatch()
    const firstSeven = nine.slice(0, 7).map((s) => s.id)
    renderModal(production({
      sources: nine.map((s, i) => ({ sourceId: s.id, mixerInput: `video_in_${i}`, ...(i < 7 ? { record: 'transcode' as const } : {}) })),
      outputAssignments: [{ outputId: 'out-rec' }, { outputId: 'out-tams-a', feeds: { program: true, sources: firstSeven } }],
    }))
    // Seven of each: the eighth can be ticked for both.
    await waitFor(() => expect(box('Record Cam 8 to TAMS').disabled).toBe(false))
    expect(box('Record Cam 8 to S3').disabled).toBe(false)

    fireEvent.click(box('Record Cam 8 to S3'))
    await waitFor(() => expect(record).toHaveBeenCalledWith('p1', 'video_in_7', 'transcode'))
    await waitFor(() => expect(box('Record Cam 8 to S3').checked).toBe(true))
    fireEvent.click(box('Record Cam 8 to TAMS'))
    await waitFor(() => expect(patch).toHaveBeenCalledWith('p1', 'out-tams-a', { sources: [...firstSeven, 'cam-8'] }))
    await waitFor(() => expect(box('Record Cam 8 to TAMS').checked).toBe(true))

    // 8 S3 and 8 TAMS at once; only the ninth is blocked, on both.
    for (let i = 1; i <= 8; i++) {
      expect(box(`Record Cam ${i} to S3`).checked).toBe(true)
      expect(box(`Record Cam ${i} to TAMS`).checked).toBe(true)
    }
    await waitFor(() => expect(box('Record Cam 9 to TAMS').disabled).toBe(true))
    expect(box('Record Cam 9 to S3').disabled).toBe(true)
    expect(box('Record Cam 9 to S3').title).toBe('At most 8 inputs are recorded to S3 per production')
  })

  it('AC4: a limit of 0 disables every S3 source box with a tooltip that names no environment variable', () => {
    withLimit(0)
    renderModal(production({ outputAssignments: [{ outputId: 'out-rec' }] }))
    for (const name of ['Cam 2', 'Cam 3']) {
      expect(box(`Record ${name} to S3`).disabled).toBe(true)
      expect(box(`Record ${name} to S3`).title).toBe('Recording inputs to S3 is turned off on this instance.')
    }
    expect(document.body.innerHTML).not.toMatch(/RECORDING_MAX_INPUTS/)
  })
})

describe('source rules (AC 4)', () => {
  it('an HTML source: S3 disabled with the tooltip and no line of text; TAMS enabled', () => {
    renderModal(production({ sources: [{ sourceId: 'gfx-1', mixerInput: 'video_in_0' }] }))
    const s3 = box('Record Lower third to S3')
    expect(s3.disabled).toBe(true)
    expect(s3.title).toBe(RECORD_UNSUPPORTED_SOURCE)
    expect(screen.queryByText(RECORD_UNSUPPORTED_SOURCE)).toBeNull()
    expect(box('Record Lower third to TAMS').disabled).toBe(false)
  })

  it('a virtual test source: S3 disabled, TAMS enabled', () => {
    renderModal(production({ sources: [{ sourceId: '__test1__', mixerInput: 'video_in_0' }] }))
    const s3 = screen.getAllByRole('checkbox', { name: /to S3$/ }).find((c) => c.getAttribute('aria-label') !== 'Record Program to S3') as HTMLInputElement
    expect(s3.disabled).toBe(true)
    expect(s3.title).toBe(RECORD_UNSUPPORTED_SOURCE)
    const tams = screen.getAllByRole('checkbox', { name: /to TAMS$/ }).find((c) => c.getAttribute('aria-label') !== 'Record Program to TAMS') as HTMLInputElement
    expect(tams.disabled).toBe(false)
  })
})

describe('no Feeds or tags block under the TAMS output (AC 5, AC 8)', () => {
  it('shows neither, and no Copy button for a tag', () => {
    renderModal(production())
    expect(screen.queryByTestId('tams-feeds')).toBeNull()
    expect(screen.queryByText('Feeds')).toBeNull()
    expect(screen.queryByText(/tags/i)).toBeNull()
    expect(screen.queryByText(/openlive-production=|openlive-role=/)).toBeNull()
    expect(screen.queryByRole('button', { name: /copy/i })).toBeNull()
  })
})

describe('saved and restored choices (AC 7)', () => {
  it('shows the stored S3 and TAMS choice of every feed', () => {
    renderModal(production({
      sources: [
        { sourceId: 'cam-1', mixerInput: 'video_in_0', record: 'transcode' },
        { sourceId: 'cam-2', mixerInput: 'video_in_1' },
        { sourceId: 'cam-3', mixerInput: 'video_in_2', record: 'transcode' },
      ],
      outputAssignments: [{ outputId: 'out-rec', feeds: { program: false } }, { outputId: 'out-tams-a', feeds: { program: true, sources: ['cam-2', 'cam-3'] } }],
    }))
    const state = (name: string) => [box(`Record ${name} to S3`).checked, box(`Record ${name} to TAMS`).checked]
    expect(state('Program')).toEqual([false, true])
    expect(state('Cam 1')).toEqual([true, false])
    expect(state('Cam 2')).toEqual([false, true])
    expect(state('Cam 3')).toEqual([true, true])
  })
})

describe('one TAMS output per production (OL-83 AC5)', () => {
  it('refuses a second TAMS output before the call', async () => {
    const assign = vi.spyOn(productionsApi, 'assignOutput')
    renderModal(production())
    fireEvent.click(screen.getByText('+ New Output'))
    const third = screen.getByRole('combobox', { name: 'Output 3' })
    expect((within(third).getByRole('option', { name: 'Store B (one TAMS output per production)' }) as HTMLOptionElement).disabled).toBe(true)
    fireEvent.change(third, { target: { value: 'out-tams-b' } })
    expect(await screen.findByText(`${ONE_TAMS_PER_PRODUCTION} "Store A" is already assigned.`)).toBeTruthy()
    expect(assign).not.toHaveBeenCalled()
  })

  it("shows the server's 409 message the same way", async () => {
    vi.spyOn(productionsApi, 'assignOutput').mockRejectedValue(new ApiError('Only one TAMS output can be assigned to a production', 409))
    renderModal(production({ outputAssignments: [] }))
    fireEvent.click(screen.getByText('+ New Output'))
    fireEvent.change(screen.getByRole('combobox', { name: 'Output 1' }), { target: { value: 'out-tams-b' } })
    expect(await screen.findByText('Only one TAMS output can be assigned to a production')).toBeTruthy()
    await waitFor(() => expect((screen.getByRole('combobox', { name: 'Output 1' }) as HTMLSelectElement).value).toBe(''))
  })
})

describe('live production: one note and per-feed capture status on the rows (item 4, AC 5)', () => {
  function flow(overrides: Partial<TamsCaptureFlowStatus>): TamsCaptureFlowStatus {
    return {
      role: 'iso', sourceId: 'cam-1', mixerInput: 'video_in_0', tamsKey: 'k', label: 'Cam 1', tamsFlowId: null,
      lastSegmentEnd: null, lastSegmentAt: null, state: 'writing', lastError: null, ...overrides,
    }
  }
  function status(flows: TamsCaptureFlowStatus[]): TamsStatusView {
    return {
      outputId: 'out-tams-a',
      feeds: { program: true, sources: ['cam-1'] },
      settings: { segmentMs: 1000, retentionS: 0, container: 'mpegts', videoBitrateKbps: 4000, connectionId: 'stconn-tams' },
      defaults: { segmentMs: 1000, retentionS: 0, videoBitrateKbps: 4000, maxInputs: 2 },
      expectedDelayMs: { low: 2500, high: 3700 },
      capability: { state: 'ok', reason: null },
      status: { state: 'degraded', reason: null, segmentMs: 1000, connectionId: 'stconn-tams', outputId: 'out-tams-a', flows },
    }
  }

  it('keeps the boxes editable, says once when they apply, and shows indicators next to TAMS, polled every 5 s', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const poll = vi.spyOn(productionsApi, 'tamsStatus')
      .mockResolvedValueOnce(status([flow({ role: 'pgm', sourceId: null, mixerInput: null, state: 'starting' })]))
      .mockResolvedValue(status([
        flow({ role: 'pgm', sourceId: null, mixerInput: null, state: 'writing' }),
        // Matched by sourceId, not by pad.
        flow({ sourceId: 'cam-1', mixerInput: 'video_in_2', state: 'error', lastError: 'HTTP 503' }),
      ]))
    renderModal(production({
      status: 'active',
      sources: [{ sourceId: 'cam-1', mixerInput: 'video_in_0' }, { sourceId: 'cam-2', mixerInput: 'video_in_1' }],
      outputAssignments: [{ outputId: 'out-rec' }, { outputId: 'out-tams-a', feeds: { program: true, sources: ['cam-1'] } }],
    }))
    expect(screen.getAllByText(RECORD_LIVE_NOTE)).toHaveLength(1)
    expect(box('Record Program to TAMS').disabled).toBe(false)
    expect(box('Record Program to S3').disabled).toBe(false)

    const pgm = await screen.findByRole('status', { name: 'Program TAMS capture: Starting' })
    expect(pgm.getAttribute('data-tone')).toBe('amber')
    expect(within(screen.getByTestId('record-row-record-p1-program')).getByRole('status')).toBe(pgm)
    expect(poll).toHaveBeenCalledTimes(1)

    await act(async () => { await vi.advanceTimersByTimeAsync(TAMS_STATUS_POLL_MS) })
    await waitFor(() => expect(poll).toHaveBeenCalledTimes(2))
    expect((await screen.findByRole('status', { name: 'Program TAMS capture: Writing' })).getAttribute('data-tone')).toBe('green')
    const cam = screen.getByRole('status', { name: 'Cam 1 TAMS capture: Error' })
    expect(cam.getAttribute('data-tone')).toBe('red')
    expect(cam.getAttribute('title')).toBe('TAMS capture error: HTTP 503')
    // Unticked feeds have no indicator.
    expect(screen.queryByRole('status', { name: /Cam 2/ })).toBeNull()
  })

  it('does not poll and shows no note while the production is not live', async () => {
    const poll = vi.spyOn(productionsApi, 'tamsStatus')
    renderModal(production())
    await screen.findByRole('checkbox', { name: 'Record Program to TAMS' })
    expect(poll).not.toHaveBeenCalled()
    expect(screen.queryByText(RECORD_LIVE_NOTE)).toBeNull()
  })
})
