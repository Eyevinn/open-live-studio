// @vitest-environment jsdom
/**
 * New-look Production options, sources by recordings (OL-116d,
 * open-live-studio#330): a grid with a column per recording output and a row
 * per source plus Program, grey boxes that say why, a line when there is no
 * recording output, running-state locks, and limit hints from what the
 * backend reports.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { outputsApi, productionsApi, type ApiOutput, type ServerInfo, type TamsDefaultsView } from '@/lib/api'
import { RECORD_LIVE_NOTE, RECORD_UNSUPPORTED_SOURCE, s3CapNote } from '@/lib/input-recording'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useSourcesStore, type Source } from '@/store/sources.store'
import { useGraphicsStore } from '@/store/graphics.store'
import { useOutputsStore } from '@/store/outputs.store'
import { DEACTIVATE_TO_CHANGE, NlProductionOptionsPage } from './NlProductionOptionsPage'
import { NO_RECORDING_OUTPUT, NO_RECORDING_OUTPUT_LIVE, recordLimitHint } from './NlRecordingGrid'

const serverInfo = vi.hoisted(() => ({ current: null as Partial<ServerInfo> | null }))
vi.mock('@/hooks/useServerInfo', () => ({ refreshServerInfo: async () => {}, useServerInfo: () => ({ info: serverInfo.current, loaded: true }) }))

const TS = '2026-12-28T00:00:00.000Z'
const CAM1: Source = { id: 'cam-1', name: 'Cam 1', address: 'srt://cam1', streamType: 'srt', status: 'active', color: '#fff' }
const CAM2: Source = { id: 'cam-2', name: 'Cam 2', address: 'srt://cam2', streamType: 'srt', status: 'active', color: '#fff' }
const CLIP: Source = { id: 'clip-1', name: 'Opener', address: 's3://clips/opener.mp4', streamType: 'clip', status: 'active', color: '#fff' }
const ARCHIVE: ApiOutput = { id: 'out-rec', name: 'Archive', outputType: 'recording', createdAt: TS, updatedAt: TS }
const STORE: ApiOutput = { id: 'out-tams', name: 'Media store', outputType: 'tams', createdAt: TS, updatedAt: TS }
const STREAM: ApiOutput = { id: 'out-srt', name: 'Main stream', outputType: 'mpegtssrt', url: 'srt://dest:9000', createdAt: TS, updatedAt: TS }
const TAMS_DEFAULTS: TamsDefaultsView = {
  defaults: { segmentMs: 1000, retentionS: 3600, maxInputs: 2 },
  ranges: { segmentMs: [200, 10_000], retentionS: [30, 2_592_000] },
  capability: { state: 'ok' },
}

function production(overrides: Partial<Production> = {}): Production {
  return {
    id: 'p1', name: 'Evening News', status: 'inactive',
    sources: [
      { sourceId: 'cam-1', mixerInput: 'video_in_0' },
      { sourceId: 'cam-2', mixerInput: 'video_in_1' },
      { sourceId: 'clip-1', mixerInput: 'video_in_2' },
    ],
    graphicAssignments: [],
    outputAssignments: [{ outputId: 'out-srt' }, { outputId: 'out-rec' }, { outputId: 'out-tams', feeds: { program: true, sources: [] } }],
    ...overrides,
  }
}

function renderPage(prod: Production) {
  useProductionsStore.setState({ productions: [prod] })
  const router = createMemoryRouter([
    { path: '/', element: <NlProductionOptionsPage production={prod} onClose={() => {}} initialSection="sources" /> },
  ])
  render(<RouterProvider router={router} />)
}

function grid() {
  return within(screen.getByRole('region', { name: 'Recordings' }))
}

function box(name: string) {
  return screen.getByRole('checkbox', { name }) as HTMLInputElement
}

beforeEach(() => {
  serverInfo.current = null
  useSourcesStore.setState({ sources: [CAM1, CAM2, CLIP] })
  useGraphicsStore.setState({ graphics: [] })
  useOutputsStore.setState({ outputs: [ARCHIVE, STORE, STREAM], isLoading: false, lastFetchedAt: Date.now() })
  useProductionsStore.setState({ productions: [], pendingStatus: {}, fetchAll: async () => {} })
  vi.spyOn(outputsApi, 'tamsDefaults').mockResolvedValue(TAMS_DEFAULTS)
  vi.spyOn(productionsApi, 'tamsStatus').mockRejectedValue(new Error('not under test'))
})

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('recordLimitHint', () => {
  it('says nothing without a limit from the backend', () => {
    expect(recordLimitHint('S3', { used: 3, max: null })).toBeNull()
  })

  it('says how many are chosen before the limit, and when it is reached', () => {
    expect(recordLimitHint('S3', { used: 1, max: 4 })).toBe('1 of 4 sources chosen. At most 4 can be recorded to S3 per production.')
    expect(recordLimitHint('TAMS', { used: 2, max: 2 })).toMatch(/^Limit reached: at most 2 sources are recorded to TAMS/)
    expect(recordLimitHint('S3', { used: 0, max: 0 })).toBe('Recording sources to S3 is turned off on this instance.')
  })

  it('points to Guests when guest places count towards the limit', () => {
    expect(recordLimitHint('S3', { used: 1, max: 1, guestUsed: 1 })).toBe('Limit reached: at most 1 source is recorded to S3 per production (1 under Guests). Untick one here or under Guests to choose another.')
    expect(recordLimitHint('TAMS', { used: 1, max: 2, guestUsed: 1 })).toBe('1 of 2 sources chosen (1 under Guests). At most 2 can be recorded to TAMS per production.')
  })
})

describe('sources by recordings', () => {
  it('has a column per recording output and a row for Program and each source', async () => {
    renderPage(production())
    const headers = grid().getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers).toEqual(['Feed', 'S3Archive', 'TAMSMedia store'])
    const rows = grid().getAllByRole('rowheader').map((h) => h.textContent)
    expect(rows).toEqual(['Program', 'Input 1Cam 1', 'Input 2Cam 2', 'Input 3Opener'])
    for (const feed of ['Program', 'Cam 1', 'Cam 2', 'Opener']) {
      expect(box(`Record ${feed} to S3`)).toBeTruthy()
      expect(box(`Record ${feed} to TAMS`)).toBeTruthy()
    }
    // The stream output is not a recording, so it is no column.
    expect(grid().queryByText('Main stream')).toBeNull()
    await waitFor(() => expect(outputsApi.tamsDefaults).toHaveBeenCalled())
  })

  it('a clip cannot go to S3: its box is grey and says why', () => {
    renderPage(production())
    const clip = box('Record Opener to S3')
    expect(clip.disabled).toBe(true)
    expect(document.getElementById(clip.getAttribute('aria-describedby') ?? '')?.textContent).toBe(RECORD_UNSUPPORTED_SOURCE)
    expect(box('Record Cam 1 to S3').disabled).toBe(false)
  })

  it('ticking a box records the source, through the same call as Classic', async () => {
    const record = vi.spyOn(productionsApi, 'setSourceRecord').mockResolvedValue({ mixerInput: 'video_in_1', sourceId: 'cam-2', record: 'transcode', appliesFrom: 'next-activation', currentlyRecording: false, recordingOutputAssigned: true, _rev: '2' })
    const feeds = vi.spyOn(productionsApi, 'setOutputFeeds').mockResolvedValue({ outputId: 'out-tams', feeds: { program: true, sources: ['cam-1'] }, appliesFrom: 'next-activation' } as Awaited<ReturnType<typeof productionsApi.setOutputFeeds>>)
    renderPage(production())
    fireEvent.click(box('Record Cam 2 to S3'))
    await waitFor(() => expect(record).toHaveBeenCalledWith('p1', 'video_in_1', 'transcode'))
    await waitFor(() => expect(box('Record Cam 2 to S3').checked).toBe(true))
    fireEvent.click(box('Record Cam 1 to TAMS'))
    await waitFor(() => expect(feeds).toHaveBeenCalledWith('p1', 'out-tams', { sources: ['cam-1'] }))
  })

  it('without a recording output, a line says how to add one and leads to Outputs', () => {
    renderPage(production({ outputAssignments: [{ outputId: 'out-srt' }] }))
    expect(grid().getByText(NO_RECORDING_OUTPUT)).toBeTruthy()
    expect(grid().queryByRole('checkbox')).toBeNull()
    fireEvent.click(grid().getByRole('button', { name: 'Go to Outputs' }))
    expect(screen.getByRole('heading', { name: 'Outputs' })).toBeTruthy()
  })

  it('keeps the limit of one S3 and one TAMS column', () => {
    renderPage(production())
    expect(grid().getAllByRole('columnheader')).toHaveLength(3)
  })
})

describe('limit hints', () => {
  it('shows the S3 and TAMS limits the backend reports before they are reached', async () => {
    serverInfo.current = { recording: { maxInputs: 2 } }
    renderPage(production({ sources: [
      { sourceId: 'cam-1', mixerInput: 'video_in_0', record: 'transcode' },
      { sourceId: 'cam-2', mixerInput: 'video_in_1' },
    ] }))
    expect(grid().getByText('1 of 2 sources chosen. At most 2 can be recorded to S3 per production.')).toBeTruthy()
    expect(await grid().findByText('0 of 2 sources chosen. At most 2 can be recorded to TAMS per production.')).toBeTruthy()
  })

  it('at the S3 limit, the unticked boxes are grey and say so; a ticked one can still be unticked', () => {
    serverInfo.current = { recording: { maxInputs: 1 } }
    renderPage(production({ sources: [
      { sourceId: 'cam-1', mixerInput: 'video_in_0', record: 'transcode' },
      { sourceId: 'cam-2', mixerInput: 'video_in_1' },
    ] }))
    expect(grid().getByText(/^Limit reached: at most 1 source is recorded to S3/)).toBeTruthy()
    const cam2 = box('Record Cam 2 to S3')
    expect(cam2.disabled).toBe(true)
    expect(document.getElementById(cam2.getAttribute('aria-describedby') ?? '')?.textContent).toBe(s3CapNote(1))
    expect(box('Record Cam 1 to S3').disabled).toBe(false)
  })

  it('a recorded guest place counts towards the S3 limit, and the hint says it is under Guests', () => {
    serverInfo.current = { recording: { maxInputs: 1 } }
    renderPage(production({ sources: [
      { sourceId: 'cam-1', mixerInput: 'video_in_0' },
      { sourceId: 'cam-2', mixerInput: 'video_in_15', returnFeed: { synced: 'program' }, record: 'transcode' },
    ] }))
    expect(grid().getByText(/^Limit reached: .* \(1 under Guests\)\. Untick one here or under Guests/)).toBeTruthy()
  })

  it('a TAMS source no longer on an input is not counted', async () => {
    renderPage(production({
      sources: [{ sourceId: 'cam-1', mixerInput: 'video_in_0' }],
      outputAssignments: [{ outputId: 'out-tams', feeds: { program: false, sources: ['cam-1', 'gone'] } }],
    }))
    expect(await grid().findByText('1 of 2 sources chosen. At most 2 can be recorded to TAMS per production.')).toBeTruthy()
  })

  it('without a limit from the backend, no limit is shown', () => {
    renderPage(production({ outputAssignments: [{ outputId: 'out-rec' }] }))
    expect(grid().queryByText(/can be recorded to|Limit reached/)).toBeNull()
  })
})

describe('while the production runs', () => {
  it('only the recordings can be changed, from the next activation', () => {
    renderPage(production({ status: 'active' }))
    expect(screen.getByText(RECORD_LIVE_NOTE)).toBeTruthy()
    expect(screen.getByText(/^Deactivate to change the sources\./)).toBeTruthy()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add input' })).toBeNull()
    expect(box('Record Cam 1 to S3').disabled).toBe(false)
    expect(box('Record Program to TAMS').disabled).toBe(false)
  })

  it('every other section says "Deactivate to change"', () => {
    renderPage(production({ status: 'active' }))
    const nav = screen.getByRole('navigation', { name: 'Production options sections' })
    for (const label of ['General', 'Graphics', 'Outputs', 'Picture quality', 'Audio', 'Picture in picture', 'Advanced']) {
      fireEvent.click(within(nav).getByRole('button', { name: label }))
      expect(screen.getByText(DEACTIVATE_TO_CHANGE)).toBeTruthy()
    }
    fireEvent.click(within(nav).getByRole('button', { name: 'Guests' }))
    expect(screen.getByText(/^Deactivate to change the guest places\./)).toBeTruthy()
  })

  it('the Guests section says record choices apply from the next activation', () => {
    renderPage(production({ status: 'active', sources: [
      { sourceId: 'cam-1', mixerInput: 'video_in_0' },
      { sourceId: 'cam-2', mixerInput: 'video_in_15', returnFeed: { synced: 'program' } },
    ] }))
    const nav = screen.getByRole('navigation', { name: 'Production options sections' })
    fireEvent.click(within(nav).getByRole('button', { name: 'Guests' }))
    expect(screen.getByText(/the change applies from the next activation\.$/)).toBeTruthy()
    expect(screen.getByText(RECORD_LIVE_NOTE)).toBeTruthy()
  })

  it('without a recording output, says to deactivate first', () => {
    renderPage(production({ status: 'active', outputAssignments: [{ outputId: 'out-srt' }] }))
    expect(grid().getByText(NO_RECORDING_OUTPUT_LIVE)).toBeTruthy()
    expect(grid().queryByRole('button', { name: 'Go to Outputs' })).toBeNull()
  })

  it('an idle production has no lock notes', () => {
    renderPage(production())
    expect(screen.queryByText(/^Deactivate to change/)).toBeNull()
  })
})
