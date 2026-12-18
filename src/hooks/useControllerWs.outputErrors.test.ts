// @vitest-environment jsdom
/**
 * Output-failure notices from the controller WS (studio#296, open-live#701,
 * spec output-failure-reporting.md §7): one notice per failed part from
 * `PRODUCTION_STATUS.outputErrors`, no duplicates from the connect snapshot or
 * repeated frames, cleared on restart, nothing without an entry in the frame.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { useToastStore } from '@/store/toast.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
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
const FIRST_AT = '2026-12-17T14:32:05.120Z'
const YOUTUBE = {
  outputId: 'output-yt', outputType: 'rtmp', outputName: 'YouTube',
  mixerInput: null, sourceId: null, sourceName: null,
  state: 'error', firstAt: FIRST_AT, lastAt: FIRST_AT, count: 1,
  error: 'Could not write to resource. (rtmp://a.rtmp.youtube.com/[REDACTED])',
}
const CAM2_RECORDING = {
  ...YOUTUBE, outputId: 'output-rec', outputType: 'recording', outputName: 'Archive',
  mixerInput: 'video_in_2', sourceId: 'src-2', sourceName: 'Cam 2',
}

function status(outputErrors?: unknown[], st = 'active'): Record<string, unknown> {
  return {
    type: 'PRODUCTION_STATUS', productionId: PID, status: st, outputs: [],
    ...(outputErrors ? { outputErrors } : {}), ts: FIRST_AT,
  }
}

const notices = () => useToastStore.getState().toasts.filter((t) => t.tag?.startsWith('output-error:'))

async function connect(): Promise<FakeWebSocket> {
  renderHook(() => useControllerWs(PID))
  await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
  const ws = FakeWebSocket.instances[0]!
  act(() => ws.open())
  return ws
}

beforeEach(() => {
  FakeWebSocket.instances = []
  vi.stubGlobal('WebSocket', FakeWebSocket)
  sessionStorage.clear()
  useToastStore.setState({ toasts: [] })
  useProductionsStore.setState({
    productions: [{ id: PID, name: 'Show', status: 'active', sources: [], graphicAssignments: [], outputAssignments: [] } as Production],
  })
})

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('useControllerWs — output-failure notices', () => {
  it('shows one notice per failed part from the connect snapshot, and stores the entries', async () => {
    const ws = await connect()
    act(() => ws.receive(status([YOUTUBE, CAM2_RECORDING])))
    expect(notices()).toHaveLength(2)
    expect(notices().map((t) => t.message).join('\n')).toMatch(/Output 'YouTube' reported an error at \d\d:\d\d\. The production is still running\./)
    expect(notices().map((t) => t.message).join('\n')).toMatch(/Recording of 'Cam 2' \('Archive'\) reported an error/)
    expect(useProductionsStore.getState().productions[0]!.outputErrors?.map((e) => e.outputId)).toEqual(['output-yt', 'output-rec'])
  })

  it('does not duplicate a notice across the snapshot and repeated frames', async () => {
    const ws = await connect()
    act(() => ws.receive(status([YOUTUBE])))
    act(() => ws.receive(status([{ ...YOUTUBE, count: 5, lastAt: '2026-12-17T14:33:00.000Z' }])))
    act(() => ws.receive(status([YOUTUBE])))
    expect(notices()).toHaveLength(1)
  })

  it('clears the notices and the stored entries on restart', async () => {
    const ws = await connect()
    act(() => ws.receive(status([YOUTUBE, CAM2_RECORDING])))
    act(() => ws.receive({ type: 'PRODUCTION_DEACTIVATED', productionId: PID, endedReason: 'deactivated' }))
    expect(notices()).toHaveLength(0)
    expect(useProductionsStore.getState().productions[0]!.outputErrors).toBeUndefined()
    // The stop path's PRODUCTION_STATUS carries [] and keeps it that way.
    act(() => ws.receive(status([], 'ended')))
    expect(notices()).toHaveLength(0)
  })

  it('removes a notice when its entry leaves a later frame', async () => {
    const ws = await connect()
    act(() => ws.receive(status([YOUTUBE, CAM2_RECORDING])))
    act(() => ws.receive(status([CAM2_RECORDING])))
    expect(notices()).toHaveLength(1)
    expect(notices()[0]!.tag).toBe(`output-error:output-rec:video_in_2:${FIRST_AT}`)
  })

  it('shows nothing for a frame without outputErrors, a PipelineWarning or another production', async () => {
    const ws = await connect()
    act(() => ws.receive(status()))
    act(() => ws.receive({ type: 'PipelineWarning', productionId: PID, source: 'b-out-1a2b3c4d-x:rtmpsink', warning: 'slow' }))
    act(() => ws.receive({ ...status([YOUTUBE]), productionId: 'prod-other' }))
    act(() => ws.receive(status([])))
    expect(notices()).toHaveLength(0)
  })

  it('ignores malformed entries and keeps the good ones', async () => {
    const ws = await connect()
    act(() => ws.receive(status([null, { outputId: 'x' }, { ...YOUTUBE, firstAt: 'not a time' }, CAM2_RECORDING])))
    expect(notices()).toHaveLength(1)
    expect(notices()[0]!.tag).toBe(`output-error:output-rec:video_in_2:${FIRST_AT}`)
  })

  it('keeps a notice closed in this tab after a reconnect snapshot', async () => {
    const ws = await connect()
    act(() => ws.receive(status([YOUTUBE])))
    act(() => useToastStore.getState().dismissToast(notices()[0]!.id))
    act(() => ws.receive(status([YOUTUBE])))
    expect(notices()).toHaveLength(0)
  })

  it('removes the notices when the hook unmounts', async () => {
    const { unmount } = renderHook(() => useControllerWs(PID))
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
    const ws = FakeWebSocket.instances[0]!
    act(() => ws.open())
    act(() => ws.receive(status([YOUTUBE])))
    expect(notices()).toHaveLength(1)
    unmount()
    expect(notices()).toHaveLength(0)
  })
})
