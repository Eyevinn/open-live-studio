// @vitest-environment jsdom
/**
 * `MULTIVIEW_GRID` from the controller WS (OL-121, open-live#735; OL-109b,
 * studio#335): the grid is stored for the new-look controller's buttons,
 * replaced by a later frame, and cleared by `grid: null`, a malformed grid or
 * the production stopping.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { useProductionStore } from '@/store/production.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import type { MultiviewGrid } from '@/lib/controller-grid'
import { useControllerWs } from './useControllerWs'

vi.mock('@/lib/sat', () => ({
  getApiToken: () => Promise.resolve(undefined),
  wsAuthProtocols: () => undefined,
}))

class FakeWebSocket {
  static readonly OPEN = 1
  static instances: FakeWebSocket[] = []
  readyState = 0
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor(public url: string) { FakeWebSocket.instances.push(this) }
  send(): void {}
  close(): void { this.readyState = 3 }
  open(): void { this.readyState = 1; this.onopen?.() }
  receive(frame: Record<string, unknown>): void { this.onmessage?.({ data: JSON.stringify(frame) }) }
}

const PID = 'prod-1'
const LARGE: MultiviewGrid = {
  layout: 'large', rows: 2, cols: 2, inputs: 3, pips: 1, order: 'inputs-then-pips',
  tiles: [
    { kind: 'input', mixerInput: 'video_in_0' },
    { kind: 'input', mixerInput: 'video_in_2' },
    { kind: 'input', mixerInput: null },
    { kind: 'pip', pip: 0 },
  ],
}
const STANDARD: MultiviewGrid = { ...LARGE, layout: 'standard', rows: 1, cols: 4 }

async function connect(): Promise<FakeWebSocket> {
  renderHook(() => useControllerWs(PID))
  await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
  const ws = FakeWebSocket.instances[0]!
  act(() => ws.open())
  return ws
}

const stored = () => useProductionStore.getState().multiviewGrid

beforeEach(() => {
  FakeWebSocket.instances = []
  vi.stubGlobal('WebSocket', FakeWebSocket)
  sessionStorage.clear()
  useProductionsStore.setState({
    productions: [{ id: PID, name: 'Show', status: 'active', sources: [], graphicAssignments: [], outputAssignments: [] } as Production],
  })
  useProductionStore.getState().setActiveProduction(PID)
})

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('useControllerWs — MULTIVIEW_GRID', () => {
  it('has no grid until a frame arrives, then stores it and follows a change', async () => {
    const ws = await connect()
    expect(stored()).toBeUndefined()
    act(() => ws.receive({ type: 'MULTIVIEW_GRID', grid: LARGE }))
    expect(stored()).toEqual(LARGE)
    act(() => ws.receive({ type: 'MULTIVIEW_GRID', grid: STANDARD }))
    expect(stored()).toEqual(STANDARD)
  })

  it('clears it on grid: null and treats a malformed grid as none', async () => {
    const ws = await connect()
    act(() => ws.receive({ type: 'MULTIVIEW_GRID', grid: LARGE }))
    act(() => ws.receive({ type: 'MULTIVIEW_GRID', grid: null }))
    expect(stored()).toBeNull()
    act(() => ws.receive({ type: 'MULTIVIEW_GRID', grid: LARGE }))
    act(() => ws.receive({ type: 'MULTIVIEW_GRID', grid: { ...LARGE, order: 'pips-then-inputs' } }))
    expect(stored()).toBeNull()
  })

  it('clears it when the production stops', async () => {
    const ws = await connect()
    act(() => ws.receive({ type: 'MULTIVIEW_GRID', grid: LARGE }))
    act(() => ws.receive({ type: 'PRODUCTION_DEACTIVATED', productionId: PID }))
    expect(stored()).toBeNull()
  })
})
