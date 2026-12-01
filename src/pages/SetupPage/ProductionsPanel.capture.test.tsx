// @vitest-environment jsdom
/**
 * Production Options → "Replay capture (TAMS)" (studio#272, OL-81 §8.2 / §8.3):
 * the settings panel against `GET/PUT/DELETE .../tams-capture`, the Replay
 * toggle per source, the live indicators from the 5 s status poll, and the
 * Open Replay tags with a copy button. API calls are stubbed with the shapes
 * of open-live `docs/openapi.yaml` (`TamsCaptureView`, `SourceCaptureResult`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import {
  ApiError, productionConfigsApi, productionsApi, tamsCaptureApi, tamsConnectionsApi,
  type ApiTamsConnection, type TamsCaptureFlowStatus, type TamsCaptureView,
} from '@/lib/api'
import { TAMS_CAPABILITY_MISSING, TAMS_CAPTURE_NEXT_ACTIVATION, TAMS_CAPTURE_POLL_MS } from '@/lib/tamsCapture'
import { useTamsCapture } from '@/hooks/useTamsCapture'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useSourcesStore, type Source } from '@/store/sources.store'
import { useTamsConnectionsStore } from '@/store/tamsConnections.store'
import { ProductionOptionsModal } from './ProductionsPanel'

const CAM: Source = { id: 'cam-1', name: 'Cam 1', address: 'srt://cam', streamType: 'srt', status: 'active', color: '#fff' }

const CONN: ApiTamsConnection = {
  id: 'tamsconn-1', name: 'Venue store', gatewayUrl: 'https://tams.example.com', authMode: 'static', modeOverridden: false,
  tokenSet: false, createdAt: '2026-11-30T00:00:00.000Z', updatedAt: '2026-11-30T00:00:00.000Z',
}

function production(overrides: Partial<Production> = {}): Production {
  return {
    id: 'prod-1a2b', name: 'Match day', status: 'inactive',
    sources: [{ sourceId: 'cam-1', mixerInput: 'video_in_0' }],
    graphicAssignments: [], outputAssignments: [], ...overrides,
  }
}

function flow(overrides: Partial<TamsCaptureFlowStatus> = {}): TamsCaptureFlowStatus {
  return {
    role: 'pgm', sourceId: null, mixerInput: null, tamsKey: 'prod-1a2b/pgm', label: 'Match day – PGM',
    tamsFlowId: null, lastSegmentEnd: null, lastSegmentAt: null, state: 'writing', lastError: null, ...overrides,
  }
}

function view(overrides: Partial<TamsCaptureView> = {}): TamsCaptureView {
  return {
    settings: { enabled: true, connectionId: 'tamsconn-1', program: true, segmentMs: 1000, retentionS: 0, container: 'mpegts', videoBitrateKbps: 4000 },
    defaults: { segmentMs: 1000, retentionS: 0, videoBitrateKbps: 4000, maxInputs: 4 },
    expectedDelayMs: { low: 2500, high: 3700 },
    capability: { state: 'ok' },
    status: { state: 'off', reason: null, segmentMs: null, connectionId: null, flows: [] },
    ...overrides,
  }
}

function renderModal(p: Production) {
  useProductionsStore.setState({ productions: [p] })
  return render(<MemoryRouter><ProductionOptionsModal production={p} onClose={() => {}} /></MemoryRouter>)
}

function panel() {
  return within(screen.getByTestId('tams-capture-panel'))
}

beforeEach(() => {
  vi.spyOn(productionConfigsApi, 'list').mockResolvedValue([])
  vi.spyOn(tamsConnectionsApi, 'list').mockResolvedValue([CONN])
  useTamsConnectionsStore.setState({ connections: [], loaded: false })
  useSourcesStore.setState({ sources: [CAM] })
})

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers() })

describe('Replay capture panel (§8.2)', () => {
  it('shows the stored settings, the expected delay and the Open Replay tags with copy buttons', async () => {
    vi.spyOn(tamsCaptureApi, 'get').mockResolvedValue(view())
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderModal(production())

    expect(await panel().findByText('Expected replay delay ≈ 2.5 to 3.7 s')).toBeTruthy()
    expect((panel().getByRole('checkbox', { name: 'Capture to TAMS for Open Replay' }) as HTMLInputElement).checked).toBe(true)
    await waitFor(() => expect((panel().getByLabelText('Connection') as HTMLSelectElement).value).toBe('tamsconn-1'))
    expect(panel().getByText('openlive-production=prod-1a2b')).toBeTruthy()
    expect(panel().getByText('openlive-role=iso')).toBeTruthy()

    fireEvent.click(panel().getAllByRole('button', { name: /copy/i })[0]!)
    expect(writeText).toHaveBeenCalledWith('openlive-production=prod-1a2b')
    fireEvent.click(panel().getAllByRole('button', { name: /copy/i })[1]!)
    expect(writeText).toHaveBeenCalledWith('openlive-role=iso')
  })

  it('shows the capability banner when this Strom cannot capture', async () => {
    vi.spyOn(tamsCaptureApi, 'get').mockResolvedValue(view({ capability: { state: 'missing' } }))
    renderModal(production())
    expect(await panel().findByText(TAMS_CAPABILITY_MISSING)).toBeTruthy()
  })

  it('PUTs only what changed and recomputes the delay for a typed segment length', async () => {
    vi.spyOn(tamsCaptureApi, 'get').mockResolvedValue(view())
    const put = vi.spyOn(tamsCaptureApi, 'put').mockImplementation(async () => ({
      ...view({ expectedDelayMs: { low: 1500, high: 2200 } }),
      settings: { ...view().settings, segmentMs: 500, container: 'mp4' },
      appliesFrom: 'now',
    }))
    renderModal(production())
    const segment = await panel().findByLabelText('Segment length (ms)')
    fireEvent.change(segment, { target: { value: '500' } })
    expect(panel().getByText('Expected replay delay ≈ 1.5 to 2.2 s')).toBeTruthy()
    fireEvent.change(panel().getByLabelText('Container'), { target: { value: 'mp4' } })
    fireEvent.click(panel().getByRole('button', { name: 'Save replay capture' }))

    await waitFor(() => expect(put).toHaveBeenCalledWith('prod-1a2b', { enabled: true, segmentMs: 500, container: 'mp4' }))
    expect(await panel().findByText('Saved.')).toBeTruthy()
  })

  it('does not save an enabled capture without a connection', async () => {
    vi.spyOn(tamsCaptureApi, 'get').mockResolvedValue(view({ settings: { ...view().settings, enabled: false, connectionId: null } }))
    const put = vi.spyOn(tamsCaptureApi, 'put')
    renderModal(production())
    fireEvent.click(await panel().findByRole('checkbox', { name: 'Capture to TAMS for Open Replay' }))
    fireEvent.click(panel().getByRole('button', { name: 'Save replay capture' }))
    expect((await panel().findByRole('alert')).textContent).toMatch(/Choose a TAMS connection/)
    expect(put).not.toHaveBeenCalled()
  })

  it('shows a 400 from the backend inline', async () => {
    vi.spyOn(tamsCaptureApi, 'get').mockResolvedValue(view())
    vi.spyOn(tamsCaptureApi, 'put').mockRejectedValue(new ApiError('TAMS connection not found', 400))
    renderModal(production())
    fireEvent.click(await panel().findByRole('button', { name: 'Save replay capture' }))
    expect((await panel().findByRole('alert')).textContent).toBe('TAMS connection not found')
  })

  it('DELETEs the settings on Reset and reloads', async () => {
    const get = vi.spyOn(tamsCaptureApi, 'get')
      .mockResolvedValueOnce(view())
      .mockResolvedValue(view({ settings: { ...view().settings, enabled: false, connectionId: null } }))
    const remove = vi.spyOn(tamsCaptureApi, 'remove').mockResolvedValue(undefined)
    renderModal(production())
    fireEvent.click(await panel().findByRole('button', { name: 'Reset' }))
    await waitFor(() => expect(remove).toHaveBeenCalledWith('prod-1a2b'))
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2))
    await waitFor(() => expect((panel().getByRole('checkbox', { name: 'Capture to TAMS for Open Replay' }) as HTMLInputElement).checked).toBe(false))
  })

  it('says settings apply from the next activation while live, with status and the PGM indicator', async () => {
    vi.spyOn(tamsCaptureApi, 'get').mockResolvedValue(view({
      status: { state: 'degraded', reason: null, segmentMs: 1000, connectionId: 'tamsconn-1', flows: [flow({ state: 'starting' })] },
    }))
    renderModal(production({ status: 'active' }))
    expect(await panel().findByText('Degraded')).toBeTruthy()
    expect(panel().getByRole('status', { name: 'PGM replay capture: Starting' }).getAttribute('data-tone')).toBe('amber')
    expect(panel().getByText(TAMS_CAPTURE_NEXT_ACTIVATION)).toBeTruthy()
  })
})

describe('Replay toggle per source (§8.3)', () => {
  it('sits next to Record and PUTs .../sources/:mixerInput/capture, mirrored in the store', async () => {
    vi.spyOn(tamsCaptureApi, 'get').mockResolvedValue(view())
    const put = vi.spyOn(productionsApi, 'setSourceCapture').mockResolvedValue({
      mixerInput: 'video_in_0', sourceId: 'cam-1', capture: true, appliesFrom: 'next-activation',
      currentlyCapturing: false, captureEnabled: true, capturedVia: 'video_in_0', _rev: '2-a',
    })
    renderModal(production())
    expect(screen.getByRole('checkbox', { name: 'Record Cam 1' })).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Replay Cam 1' }))
    await waitFor(() => expect(put).toHaveBeenCalledWith('prod-1a2b', 'video_in_0', true))
    await waitFor(() => expect(useProductionsStore.getState().productions[0]!.sources[0]!.capture).toBe(true))
  })

  it('shows the live state of a captured source from the polled status', async () => {
    vi.spyOn(tamsCaptureApi, 'get').mockResolvedValue(view({
      status: {
        state: 'degraded', reason: null, segmentMs: 1000, connectionId: 'tamsconn-1',
        flows: [flow(), flow({ role: 'iso', sourceId: 'cam-1', mixerInput: 'video_in_0', state: 'error', lastError: 'storage full' })],
      },
    }))
    renderModal(production({ status: 'active', sources: [{ sourceId: 'cam-1', mixerInput: 'video_in_0', capture: true }] }))
    const indicator = await screen.findByRole('status', { name: 'Cam 1 replay capture: Error' })
    expect(indicator.getAttribute('data-tone')).toBe('red')
    expect(indicator.getAttribute('title')).toContain('storage full')
  })
})

describe('useTamsCapture polling (§3.4)', () => {
  it('polls every 5 s while live and stops when not', async () => {
    vi.useFakeTimers()
    const get = vi.spyOn(tamsCaptureApi, 'get').mockResolvedValue(view())
    const { rerender, unmount } = renderHook(({ poll }) => useTamsCapture('prod-1a2b', poll), { initialProps: { poll: true } })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(get).toHaveBeenCalledTimes(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(TAMS_CAPTURE_POLL_MS) })
    expect(get).toHaveBeenCalledTimes(2)
    await act(async () => { await vi.advanceTimersByTimeAsync(TAMS_CAPTURE_POLL_MS) })
    expect(get).toHaveBeenCalledTimes(3)
    rerender({ poll: false })
    await act(async () => { await vi.advanceTimersByTimeAsync(TAMS_CAPTURE_POLL_MS * 3) })
    expect(get).toHaveBeenCalledTimes(3)
    unmount()
  })

  it('never overlaps a poll that is still running', async () => {
    vi.useFakeTimers()
    let resolve: (v: TamsCaptureView) => void = () => {}
    const get = vi.spyOn(tamsCaptureApi, 'get').mockImplementation(() => new Promise((r) => { resolve = r }))
    renderHook(() => useTamsCapture('prod-1a2b', true))
    await act(async () => { await vi.advanceTimersByTimeAsync(TAMS_CAPTURE_POLL_MS * 2) })
    expect(get).toHaveBeenCalledTimes(1)
    await act(async () => { resolve(view()); await vi.advanceTimersByTimeAsync(TAMS_CAPTURE_POLL_MS) })
    expect(get).toHaveBeenCalledTimes(2)
  })
})
