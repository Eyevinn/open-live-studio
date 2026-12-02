// @vitest-environment jsdom
/**
 * A production's TAMS output slot (OL-83 §8.4/§8.5, AC4/AC5): Feeds with a
 * Program checkbox and one checkbox per distinct assigned source, each change
 * a `PATCH …/outputs/:outputId { feeds }`, the one-TAMS rule on the client and
 * the server's 409 message, the `maxInputs` cap, "Applies from the next
 * activation" while live, and per-feed indicators from the polled status.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import {
  ApiError,
  outputsApi,
  productionConfigsApi,
  productionsApi,
  type ApiOutput,
  type TamsCaptureFlowStatus,
  type TamsDefaultsView,
  type TamsStatusView,
} from '@/lib/api'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useSourcesStore, type Source } from '@/store/sources.store'
import { useOutputsStore } from '@/store/outputs.store'
import { ONE_TAMS_PER_PRODUCTION, TAMS_NEXT_ACTIVATION, TAMS_STATUS_POLL_MS } from '@/lib/tamsOutput'
import { ProductionOptionsModal } from './ProductionsPanel'

const TS = '2026-12-02T00:00:00.000Z'
const CAM1: Source = { id: 'cam-1', name: 'Cam 1', address: 'srt://cam1', streamType: 'srt', status: 'active', color: '#fff' }
const CAM2: Source = { id: 'cam-2', name: 'Cam 2', address: 'srt://cam2', streamType: 'srt', status: 'active', color: '#fff' }
const CAM3: Source = { id: 'cam-3', name: 'Cam 3', address: 'srt://cam3', streamType: 'srt', status: 'active', color: '#fff' }

function tamsOutput(id: string, name: string): ApiOutput {
  return { id, name, outputType: 'tams', connectionId: 'stconn-tams', tams: {}, createdAt: TS, updatedAt: TS }
}
const REPLAY_A = tamsOutput('out-tams-a', 'Replay A')
const REPLAY_B = tamsOutput('out-tams-b', 'Replay B')

const DEFAULTS: TamsDefaultsView = {
  defaults: { segmentMs: 1000, retentionS: 0, container: 'mpegts', videoBitrateKbps: 4000, maxInputs: 2 },
  ranges: { segmentMs: [200, 10000], retentionS: [30, 2592000], videoBitrateKbps: [500, 50000] },
  capability: { state: 'ok' },
}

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
    outputAssignments: [{ outputId: 'out-tams-a', feeds: { program: true, sources: [] } }],
    ...overrides,
  }
}

function renderModal(prod: Production) {
  useProductionsStore.setState({ productions: [prod] })
  return render(<ProductionOptionsModal production={prod} onClose={() => {}} />)
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.spyOn(productionConfigsApi, 'list').mockResolvedValue([])
  vi.spyOn(outputsApi, 'tamsDefaults').mockResolvedValue(DEFAULTS)
  useSourcesStore.setState({ sources: [CAM1, CAM2, CAM3] })
  useOutputsStore.setState({ outputs: [REPLAY_A, REPLAY_B], isLoading: false, lastFetchedAt: Date.now() })
})

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('TAMS output slot — feeds (AC4)', () => {
  it('shows Program and one checkbox per distinct source; the defaults come from the server', async () => {
    renderModal(production())
    const feeds = screen.getByTestId('tams-feeds')
    expect((within(feeds).getByRole('checkbox', { name: 'Program' }) as HTMLInputElement).checked).toBe(true)
    const labels = within(feeds).getAllByRole('checkbox').map((c) => c.closest('label')?.textContent)
    expect(labels).toEqual(['Program', 'Cam 1 (inputs 1, 3)', 'Cam 2 (input 2)', 'Cam 3 (input 4)'])
    expect(within(feeds).getByText('lowest input is captured')).toBeTruthy()
    expect(within(feeds).getAllByRole('checkbox').slice(1).every((c) => !(c as HTMLInputElement).checked)).toBe(true)
  })

  it('each change sends PATCH …/outputs/:outputId { feeds }', async () => {
    const patch = vi.spyOn(productionsApi, 'setOutputFeeds').mockImplementation(async (_id, outputId, feeds) => ({
      outputId, feeds: { program: feeds.program ?? true, sources: feeds.sources ?? [] }, appliesFrom: 'now',
    }))
    renderModal(production())
    const feeds = screen.getByTestId('tams-feeds')
    fireEvent.click(within(feeds).getByRole('checkbox', { name: 'Cam 2 (input 2)' }))
    await waitFor(() => expect(patch).toHaveBeenCalledWith('p1', 'out-tams-a', { sources: ['cam-2'] }))
    await waitFor(() => expect((within(feeds).getByRole('checkbox', { name: 'Cam 2 (input 2)' }) as HTMLInputElement).checked).toBe(true))
    fireEvent.click(within(feeds).getByRole('checkbox', { name: 'Program' }))
    await waitFor(() => expect(patch).toHaveBeenLastCalledWith('p1', 'out-tams-a', { program: false }))
  })

  it('disables the remaining sources once maxInputs are ticked', async () => {
    renderModal(production({ outputAssignments: [{ outputId: 'out-tams-a', feeds: { program: true, sources: ['cam-1', 'cam-2'] } }] }))
    const feeds = screen.getByTestId('tams-feeds')
    await waitFor(() => expect((within(feeds).getByRole('checkbox', { name: 'Cam 3 (input 4)' }) as HTMLInputElement).disabled).toBe(true))
    expect((within(feeds).getByRole('checkbox', { name: 'Cam 1 (inputs 1, 3)' }) as HTMLInputElement).disabled).toBe(false)
    expect(within(feeds).getByText('At most 2 sources are captured per production')).toBeTruthy()
  })

  it('shows a failed PATCH inline', async () => {
    vi.spyOn(productionsApi, 'setOutputFeeds').mockRejectedValue(new ApiError('feeds.sources: cam-9 is not assigned to this production', 400))
    renderModal(production())
    fireEvent.click(within(screen.getByTestId('tams-feeds')).getByRole('checkbox', { name: 'Cam 3 (input 4)' }))
    expect(await screen.findByText('feeds.sources: cam-9 is not assigned to this production')).toBeTruthy()
  })
})

describe('one TAMS output per production (AC5)', () => {
  it('refuses a second TAMS output before the call', async () => {
    const assign = vi.spyOn(productionsApi, 'assignOutput')
    renderModal(production())
    fireEvent.click(screen.getByText('+ New Output'))
    const second = screen.getByRole('combobox', { name: 'Output 2' })
    expect((within(second).getByRole('option', { name: 'Replay B (one TAMS output per production)' }) as HTMLOptionElement).disabled).toBe(true)
    fireEvent.change(second, { target: { value: 'out-tams-b' } })
    expect(await screen.findByText(`${ONE_TAMS_PER_PRODUCTION} "Replay A" is already assigned.`)).toBeTruthy()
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

describe('live production: next activation and per-feed status (§8.5)', () => {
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

  it('keeps the feeds editable, says when it applies, and shows one indicator per ticked feed, polled every 5 s', async () => {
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
      outputAssignments: [{ outputId: 'out-tams-a', feeds: { program: true, sources: ['cam-1'] } }],
    }))
    const feeds = screen.getByTestId('tams-feeds')
    expect(within(feeds).getByText(TAMS_NEXT_ACTIVATION)).toBeTruthy()
    expect((within(feeds).getByRole('checkbox', { name: 'Program' }) as HTMLInputElement).disabled).toBe(false)

    const pgm = await within(feeds).findByRole('status', { name: 'Program replay capture: Starting' })
    expect(pgm.getAttribute('data-tone')).toBe('amber')
    expect(poll).toHaveBeenCalledTimes(1)

    await act(async () => { await vi.advanceTimersByTimeAsync(TAMS_STATUS_POLL_MS) })
    await waitFor(() => expect(poll).toHaveBeenCalledTimes(2))
    expect((await within(feeds).findByRole('status', { name: 'Program replay capture: Writing' })).getAttribute('data-tone')).toBe('green')
    const cam = within(feeds).getByRole('status', { name: 'Cam 1 (inputs 1, 3) replay capture: Error' })
    expect(cam.getAttribute('data-tone')).toBe('red')
    expect(cam.getAttribute('title')).toBe('Replay capture error: HTTP 503')
    // Unticked feeds have no indicator.
    expect(within(feeds).queryByRole('status', { name: /Cam 2/ })).toBeNull()
  })

  it('does not poll while the production is not live', async () => {
    const poll = vi.spyOn(productionsApi, 'tamsStatus')
    renderModal(production())
    await screen.findByTestId('tams-feeds')
    expect(poll).not.toHaveBeenCalled()
    expect(screen.queryByText(TAMS_NEXT_ACTIVATION)).toBeNull()
  })
})
