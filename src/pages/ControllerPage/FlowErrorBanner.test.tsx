// @vitest-environment jsdom
/**
 * Stopped-on-error banner and LIVE (studio#294, backend open-live#697): a
 * `PRODUCTION_DEACTIVATED` with `endedReason: 'flow-error'` shows a persistent
 * banner and turns LIVE off; a production loaded as ended/flow-error over REST
 * shows the same banner; re-activation clears it; an idle deactivation keeps
 * the idle message and shows no banner.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'

vi.mock('@/lib/sat', () => ({
  getApiToken: vi.fn(() => Promise.resolve(undefined)),
  wsAuthProtocols: vi.fn(() => undefined),
}))
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...actual,
    productionsApi: { ...actual.productionsApi, activate: vi.fn(), get: vi.fn() },
  }
})

import { productionsApi, type ApiProduction } from '@/lib/api'
import { useControllerWs } from '@/hooks/useControllerWs'
import { useProductionStore } from '@/store/production.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useIsOnAir } from '@/store/programClock.store'
import { FlowErrorBanner } from './FlowErrorBanner'

class FakeWebSocket {
  static readonly OPEN = 1
  static instances: FakeWebSocket[] = []
  readyState = 0
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  onerror: (() => void) | null = null
  constructor(public url: string) { FakeWebSocket.instances.push(this) }
  send() {}
  close() { this.readyState = 3 }
  open() { this.readyState = 1; this.onopen?.() }
  receive(msg: Record<string, unknown>) { this.onmessage?.({ data: JSON.stringify(msg) }) }
}

const ONE_HOUR_AGO = new Date(Date.now() - 60 * 60 * 1000).toISOString()

function production(overrides: Partial<Production> = {}): Production {
  return {
    id: 'p1',
    name: 'Show',
    status: 'active',
    sources: [],
    graphicAssignments: [],
    outputAssignments: [],
    airTime: ONE_HOUR_AGO,
    stromFlowId: 'flow-1',
    ...overrides,
  }
}

async function connect(): Promise<FakeWebSocket> {
  renderHook(() => useControllerWs('p1'))
  await vi.waitFor(() => expect(FakeWebSocket.instances.length).toBe(1))
  const ws = FakeWebSocket.instances[0]!
  act(() => ws.open())
  return ws
}

beforeEach(() => {
  FakeWebSocket.instances = []
  vi.stubGlobal('WebSocket', FakeWebSocket)
  useProductionsStore.setState({ productions: [production()], pendingStatus: {} })
  useProductionStore.getState().setActiveProduction('p1')
  useProductionStore.getState().setDeactivatedExternally(false)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.mocked(productionsApi.activate).mockReset()
})

describe('PRODUCTION_DEACTIVATED with endedReason flow-error', () => {
  it('shows the persistent banner with the error and turns LIVE off', async () => {
    const onAir = renderHook(() => useIsOnAir())
    expect(onAir.result.current).toBe(true)
    render(<FlowErrorBanner productionId="p1" />)
    expect(screen.queryByTestId('flow-error-banner')).toBeNull()

    const ws = await connect()
    act(() => ws.receive({ type: 'PRODUCTION_DEACTIVATED', endedReason: 'flow-error', error: 'videomixer: internal data stream error' }))

    const banner = screen.getByTestId('flow-error-banner')
    expect(banner.textContent).toContain('Production stopped on an error')
    expect(banner.textContent).toContain('Program output and recording have stopped')
    expect(banner.textContent).toContain('videomixer: internal data stream error')
    expect(onAir.result.current).toBe(false)
    // The operator stays in the controller: no navigate-away / "deactivated by another user".
    expect(useProductionStore.getState().deactivatedExternally).toBe(false)
    expect(useProductionStore.getState().deactivationReason).toBe('error')
    expect(useProductionsStore.getState().productions[0]?.status).toBe('ended')
  })

  it('still shows the banner without error detail', async () => {
    render(<FlowErrorBanner productionId="p1" />)
    const ws = await connect()
    act(() => ws.receive({ type: 'PRODUCTION_DEACTIVATED', endedReason: 'flow-error' }))

    expect(screen.getByTestId('flow-error-banner').textContent).not.toContain('Error:')
  })
})

describe('PRODUCTION_DEACTIVATED with endedReason flow-lost', () => {
  it('shows the lost-setup banner and keeps the operator in place', async () => {
    render(<FlowErrorBanner productionId="p1" />)
    const ws = await connect()
    act(() => ws.receive({ type: 'PRODUCTION_DEACTIVATED', endedReason: 'flow-lost' }))

    const banner = screen.getByTestId('flow-error-banner')
    expect(banner.textContent).toContain('Production stopped: mixer setup lost')
    expect(banner.textContent).toContain('The mixer no longer has the setup for this production')
    expect(banner.textContent).not.toContain('because of an error')
    expect(banner.textContent).not.toContain('Error:')
    expect(screen.getByRole('button', { name: 'Restart' })).toBeTruthy()
    expect(useProductionStore.getState().deactivatedExternally).toBe(false)
    expect(useProductionsStore.getState().productions[0]?.status).toBe('ended')
  })

  it('shows the same banner in a window that only has the REST data', () => {
    useProductionsStore.setState({
      productions: [production({ status: 'ended', endedReason: 'flow-lost', stromFlowId: undefined })],
    })
    render(<FlowErrorBanner productionId="p1" />)

    expect(screen.getByTestId('flow-error-banner').textContent).toContain('mixer setup lost')
  })
})

describe('flow-lost after an earlier flow-error', () => {
  it('does not show the earlier error', () => {
    useProductionStore.getState().setDeactivated('error', 'boom')
    useProductionsStore.setState({ productions: [production({ status: 'ended', endedReason: 'flow-lost', stromFlowId: undefined })] })
    render(<FlowErrorBanner productionId="p1" />)

    expect(screen.getByTestId('flow-error-banner').textContent).not.toContain('boom')
  })
})

describe('idle deactivation', () => {
  it('keeps the idle message path and shows no error banner', async () => {
    render(<FlowErrorBanner productionId="p1" />)
    const ws = await connect()
    act(() => ws.receive({ type: 'PRODUCTION_DEACTIVATED', endedReason: 'idle' }))

    expect(screen.queryByTestId('flow-error-banner')).toBeNull()
    expect(useProductionStore.getState().deactivatedExternally).toBe(true)
    expect(useProductionStore.getState().deactivationReason).toBe('idle')
  })
})

describe('a window opened after the failure', () => {
  it('shows the banner from the REST data', () => {
    useProductionsStore.setState({
      productions: [production({ status: 'ended', endedReason: 'flow-error', endedError: 'srtsrc: connection lost', stromFlowId: undefined })],
    })
    render(<FlowErrorBanner productionId="p1" />)

    expect(screen.getByTestId('flow-error-banner').textContent).toContain('srtsrc: connection lost')
    expect(renderHook(() => useIsOnAir()).result.current).toBe(false)
  })

  it('does not show it for an ended production that was deactivated normally', () => {
    useProductionsStore.setState({ productions: [production({ status: 'ended', endedReason: 'deactivated' })] })
    render(<FlowErrorBanner productionId="p1" />)

    expect(screen.queryByTestId('flow-error-banner')).toBeNull()
  })
})

describe('re-activation', () => {
  it('Restart activates the production and clears the banner', async () => {
    useProductionsStore.setState({
      productions: [production({ status: 'ended', endedReason: 'flow-error', endedError: 'boom', stromFlowId: undefined })],
    })
    const active: ApiProduction = { id: 'p1', name: 'Show', status: 'active', sources: [] }
    vi.mocked(productionsApi.activate).mockResolvedValue(active)
    render(<FlowErrorBanner productionId="p1" />)

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Restart' })) })

    expect(productionsApi.activate).toHaveBeenCalledWith('p1')
    expect(screen.queryByTestId('flow-error-banner')).toBeNull()
    expect(useProductionsStore.getState().productions[0]?.endedReason).toBeUndefined()
  })

  it('clears it when another window re-activates (PRODUCTION_STATUS active)', async () => {
    vi.mocked(productionsApi.get).mockResolvedValue({ id: 'p1', name: 'Show', status: 'active', sources: [] })
    render(<FlowErrorBanner productionId="p1" />)
    const ws = await connect()
    act(() => ws.receive({ type: 'PRODUCTION_DEACTIVATED', endedReason: 'flow-error', error: 'boom' }))
    expect(screen.getByTestId('flow-error-banner')).toBeTruthy()

    act(() => ws.receive({ type: 'PRODUCTION_STATUS', productionId: 'p1', status: 'active' }))

    expect(screen.queryByTestId('flow-error-banner')).toBeNull()
    expect(useProductionsStore.getState().productions[0]?.status).toBe('active')
  })

  it('keeps the banner and reports the failure when Restart is refused', async () => {
    useProductionsStore.setState({
      productions: [production({ status: 'ended', endedReason: 'flow-error', stromFlowId: undefined })],
    })
    vi.mocked(productionsApi.activate).mockRejectedValue(new Error('Strom unreachable'))
    render(<FlowErrorBanner productionId="p1" />)

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Restart' })) })

    expect(screen.getByTestId('flow-error-banner').textContent).toContain('Restart failed: Strom unreachable')
  })
})
