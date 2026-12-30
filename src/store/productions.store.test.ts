import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiProduction, OutputFeeds } from '@/lib/api'

// Mock the API layer so the store under test never performs real network I/O.
// Each method is a vi.fn() whose behaviour is configured per test.
vi.mock('@/lib/api', () => ({
  productionsApi: {
    list: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    remove: vi.fn(),
    update: vi.fn(),
    activate: vi.fn(),
    deactivate: vi.fn(),
    assignSource: vi.fn(),
    unassignSource: vi.fn(),
    setSourceRecord: vi.fn(),
    assignGraphic: vi.fn(),
    unassignGraphic: vi.fn(),
    assignOutput: vi.fn(),
    unassignOutput: vi.fn(),
    setOutputFeeds: vi.fn(),
  },
}))

// Imported after the mock is registered.
import { productionsApi } from '@/lib/api'
import { ACTIVATION_POLL_TIMEOUT_MS, ActivationFailedError, useProductionsStore, type Production } from './productions.store'
import { audioStreamWarningsByInput, type ActivationWarning } from '@/lib/activation-warnings'
import type { MultiviewGrid } from '@/lib/controller-grid'

function makeProduction(overrides: Partial<Production> = {}): Production {
  return {
    id: 'p1',
    name: 'Show',
    status: 'inactive',
    sources: [],
    graphicAssignments: [],
    outputAssignments: [],
    ...overrides,
  }
}

function makeApiProduction(overrides: Partial<ApiProduction> = {}): ApiProduction {
  return {
    id: 'p1',
    name: 'Show',
    status: 'active',
    sources: [],
    graphicAssignments: [],
    outputAssignments: [],
    ...overrides,
  }
}

/** A promise plus its resolver, to hold an API call "in flight" for assertions. */
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const initialState = useProductionsStore.getState()

beforeEach(() => {
  vi.clearAllMocks()
  // Reset to a known store state with one inactive production.
  useProductionsStore.setState({
    productions: [makeProduction()],
    isLoading: false,
    pendingStatus: {},
    lastFetchedAt: 0,
  })
})

afterEach(() => {
  useProductionsStore.setState(initialState, true)
})

describe('useProductionsStore.updateStatus', () => {
  it('marks the production pending while an activate request is in flight', () => {
    const d = deferred<ApiProduction>()
    vi.mocked(productionsApi.activate).mockReturnValue(d.promise)

    void useProductionsStore.getState().updateStatus('p1', 'active')

    expect(useProductionsStore.getState().pendingStatus['p1']).toBe('activate')
    expect(productionsApi.activate).toHaveBeenCalledTimes(1)

    // Clean up the dangling promise so it does not leak into later tests.
    d.resolve(makeApiProduction({ status: 'active' }))
  })

  it('ignores a second request for the same production while one is in flight', async () => {
    const d = deferred<ApiProduction>()
    vi.mocked(productionsApi.activate).mockReturnValue(d.promise)

    const first = useProductionsStore.getState().updateStatus('p1', 'active')
    // Second call should short-circuit and not invoke the API again.
    await useProductionsStore.getState().updateStatus('p1', 'active')

    expect(productionsApi.activate).toHaveBeenCalledTimes(1)
    expect(useProductionsStore.getState().pendingStatus['p1']).toBe('activate')

    d.resolve(makeApiProduction({ status: 'active' }))
    await first
  })

  it('clears the pending flag and applies the new status on success', async () => {
    vi.mocked(productionsApi.activate).mockResolvedValue(
      makeApiProduction({ status: 'active', stromFlowId: 'flow-1' }),
    )

    await useProductionsStore.getState().updateStatus('p1', 'active')

    const state = useProductionsStore.getState()
    expect(state.pendingStatus['p1']).toBeUndefined()
    const prod = state.productions.find((p) => p.id === 'p1')
    expect(prod?.status).toBe('active')
    expect(prod?.stromFlowId).toBe('flow-1')
  })

  it('clears the pending flag when the request FAILS (not only on success)', async () => {
    vi.mocked(productionsApi.deactivate).mockRejectedValue(new Error('boom'))

    await expect(
      useProductionsStore.getState().updateStatus('p1', 'inactive'),
    ).rejects.toThrow('boom')

    expect(useProductionsStore.getState().pendingStatus['p1']).toBeUndefined()
  })

  it('allows a new request after a failed one has cleared the pending flag', async () => {
    vi.mocked(productionsApi.deactivate)
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(makeApiProduction({ status: 'inactive' }))

    await expect(
      useProductionsStore.getState().updateStatus('p1', 'inactive'),
    ).rejects.toThrow('boom')

    await useProductionsStore.getState().updateStatus('p1', 'inactive')

    expect(productionsApi.deactivate).toHaveBeenCalledTimes(2)
    expect(useProductionsStore.getState().productions.find((p) => p.id === 'p1')?.status).toBe(
      'inactive',
    )
  })

  it('tracks pending state per production, so a second production is not blocked', () => {
    useProductionsStore.setState({
      productions: [makeProduction({ id: 'p1' }), makeProduction({ id: 'p2' })],
      pendingStatus: {},
    })
    vi.mocked(productionsApi.activate).mockReturnValue(deferred<ApiProduction>().promise)

    void useProductionsStore.getState().updateStatus('p1', 'active')
    void useProductionsStore.getState().updateStatus('p2', 'active')

    expect(productionsApi.activate).toHaveBeenCalledTimes(2)
    expect(useProductionsStore.getState().pendingStatus).toEqual({
      p1: 'activate',
      p2: 'activate',
    })
  })
})

describe('useProductionsStore.updateStatus activation outcome (studio#394)', () => {
  // The poll-timeout path logs a warning; keep the test output quiet.
  let warnSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    vi.useFakeTimers()
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.useRealTimers()
    warnSpy.mockRestore()
  })

  /** Starts an activate the backend accepts with `activating`, and settles it. */
  async function activateAndSettle(ms = 5000) {
    vi.mocked(productionsApi.activate).mockResolvedValue(makeApiProduction({ status: 'activating' }))
    const result = useProductionsStore.getState().updateStatus('p1', 'active').then(
      () => ({ ok: true as const }),
      (err: unknown) => ({ ok: false as const, err }),
    )
    await vi.advanceTimersByTimeAsync(ms)
    return result
  }

  it('rejects with ActivationFailedError when activating goes back to inactive', async () => {
    vi.mocked(productionsApi.get).mockResolvedValue(makeApiProduction({ status: 'inactive' }))

    const result = await activateAndSettle()

    expect(result.ok).toBe(false)
    const err = !result.ok ? result.err : undefined
    expect(err).toBeInstanceOf(ActivationFailedError)
    expect((err as ActivationFailedError).reason).toBeUndefined()
    expect((err as ActivationFailedError).timedOut).toBe(false)
    const state = useProductionsStore.getState()
    expect(state.productions[0]?.status).toBe('inactive')
    expect(state.pendingStatus['p1']).toBeUndefined()
  })

  it('passes the backend activationError through as the reason', async () => {
    vi.mocked(productionsApi.get)
      .mockResolvedValueOnce(makeApiProduction({ status: 'activating' }))
      .mockResolvedValueOnce(makeApiProduction({ status: 'inactive', activationError: 'This Strom cannot run HTML sources (cefsrc missing)' }))

    const result = await activateAndSettle()

    expect(result.ok).toBe(false)
    const err = !result.ok ? result.err : undefined
    expect(err).toBeInstanceOf(ActivationFailedError)
    expect((err as ActivationFailedError).reason).toBe('This Strom cannot run HTML sources (cefsrc missing)')
    expect(productionsApi.get).toHaveBeenCalledTimes(2)
    expect(useProductionsStore.getState().pendingStatus['p1']).toBeUndefined()
  })

  it('rejects when activating ends as ended', async () => {
    vi.mocked(productionsApi.get).mockResolvedValue(makeApiProduction({ status: 'ended', endedReason: 'flow-error' }))

    const result = await activateAndSettle()

    expect(result.ok).toBe(false)
    expect(!result.ok && result.err).toBeInstanceOf(ActivationFailedError)
    expect(useProductionsStore.getState().pendingStatus['p1']).toBeUndefined()
  })

  it('rejects with a timed-out ActivationFailedError when polling times out', async () => {
    vi.mocked(productionsApi.get).mockResolvedValue(makeApiProduction({ status: 'activating' }))

    const result = await activateAndSettle(ACTIVATION_POLL_TIMEOUT_MS + 5000)

    expect(result.ok).toBe(false)
    const err = !result.ok ? result.err : undefined
    expect(err).toBeInstanceOf(ActivationFailedError)
    expect((err as ActivationFailedError).timedOut).toBe(true)
    expect(useProductionsStore.getState().pendingStatus['p1']).toBeUndefined()
  })

  it('resolves when activating reaches active', async () => {
    vi.mocked(productionsApi.get)
      .mockResolvedValueOnce(makeApiProduction({ status: 'activating' }))
      .mockResolvedValueOnce(makeApiProduction({ status: 'active', stromFlowId: 'flow-1' }))

    const result = await activateAndSettle()

    expect(result.ok).toBe(true)
    const state = useProductionsStore.getState()
    expect(state.productions[0]).toMatchObject({ status: 'active', stromFlowId: 'flow-1' })
    expect(state.pendingStatus['p1']).toBeUndefined()
  })

  it('does not treat a deactivate that ends inactive as a failure', async () => {
    useProductionsStore.setState({ productions: [makeProduction({ status: 'active' })] })
    vi.mocked(productionsApi.deactivate).mockResolvedValue(makeApiProduction({ status: 'inactive' }))

    await expect(useProductionsStore.getState().updateStatus('p1', 'inactive')).resolves.toBeUndefined()
  })
})

describe('useProductionsStore.markInactive', () => {
  it('resets status and clears endpoint fields synchronously', () => {
    useProductionsStore.setState({
      productions: [
        makeProduction({
          status: 'active',
          stromFlowId: 'flow-1',
          whepEndpoint: 'whep://x',
          whipEndpoints: [{ mixerInput: 'video_0', url: 'https://whip/x' }],
        }),
      ],
    })

    useProductionsStore.getState().markInactive('p1')

    const prod = useProductionsStore.getState().productions.find((p) => p.id === 'p1')
    expect(prod?.status).toBe('inactive')
    expect(prod?.stromFlowId).toBeUndefined()
    expect(prod?.whepEndpoint).toBeUndefined()
    expect(prod?.whipEndpoints).toBeUndefined()
  })
})

describe('useProductionsStore ended production (studio#294)', () => {
  it('markInactive with a flow-error end marks it ended and keeps the error', () => {
    useProductionsStore.setState({ productions: [makeProduction({ status: 'active', stromFlowId: 'flow-1', whepEndpoint: 'whep://x' })] })

    useProductionsStore.getState().markInactive('p1', { endedReason: 'flow-error', endedError: 'pipeline died' })

    const prod = useProductionsStore.getState().productions[0]
    expect(prod?.status).toBe('ended')
    expect(prod?.endedReason).toBe('flow-error')
    expect(prod?.endedError).toBe('pipeline died')
    expect(prod?.stromFlowId).toBeUndefined()
    expect(prod?.whepEndpoint).toBeUndefined()
  })

  it('fetchAll carries endedReason and endedError from REST', async () => {
    vi.mocked(productionsApi.list).mockResolvedValue([
      makeApiProduction({ status: 'ended', endedReason: 'flow-error', endedError: 'boom' }),
    ])

    await useProductionsStore.getState().fetchAll()

    const prod = useProductionsStore.getState().productions[0]
    expect(prod).toMatchObject({ status: 'ended', endedReason: 'flow-error', endedError: 'boom' })
  })

  it('activating clears endedReason and endedError', async () => {
    useProductionsStore.setState({
      productions: [makeProduction({ status: 'ended', endedReason: 'flow-error', endedError: 'boom' })],
    })
    vi.mocked(productionsApi.activate).mockResolvedValue(makeApiProduction({ status: 'active' }))

    await useProductionsStore.getState().updateStatus('p1', 'active')

    const prod = useProductionsStore.getState().productions[0]
    expect(prod?.status).toBe('active')
    expect(prod?.endedReason).toBeUndefined()
    expect(prod?.endedError).toBeUndefined()
  })

  it('a deactivate response of ended clears the runtime endpoints', async () => {
    useProductionsStore.setState({
      productions: [makeProduction({ status: 'active', whipEndpoints: [{ mixerInput: 'video_0', url: 'https://whip/x' }] })],
    })
    vi.mocked(productionsApi.deactivate).mockResolvedValue(makeApiProduction({ status: 'ended', endedReason: 'deactivated' }))

    await useProductionsStore.getState().updateStatus('p1', 'inactive')

    const prod = useProductionsStore.getState().productions[0]
    expect(prod?.status).toBe('ended')
    expect(prod?.whipEndpoints).toBeUndefined()
    expect(prod?.endedReason).toBe('deactivated')
  })

  it('applyStatus active clears the end and refetches the endpoints', async () => {
    useProductionsStore.setState({
      productions: [makeProduction({ status: 'ended', endedReason: 'flow-error', endedError: 'boom' })],
    })
    vi.mocked(productionsApi.get).mockResolvedValue(makeApiProduction({ status: 'active', whepEndpoint: 'whep://new' }))

    useProductionsStore.getState().applyStatus('p1', 'active')

    expect(useProductionsStore.getState().productions[0]).toMatchObject({ status: 'active', endedReason: undefined, endedError: undefined })
    await vi.waitFor(() => expect(useProductionsStore.getState().productions[0]?.whepEndpoint).toBe('whep://new'))
  })

  it('applyStatus ended keeps the end reason a PRODUCTION_DEACTIVATED already recorded', () => {
    useProductionsStore.setState({
      productions: [makeProduction({ status: 'ended', endedReason: 'flow-error', endedError: 'boom' })],
    })

    useProductionsStore.getState().applyStatus('p1', 'ended')

    expect(useProductionsStore.getState().productions[0]).toMatchObject({ status: 'ended', endedReason: 'flow-error', endedError: 'boom' })
  })
})

describe('useProductionsStore.fetchAll', () => {
  it('populates productions from the API and toggles isLoading', async () => {
    vi.mocked(productionsApi.list).mockResolvedValue([
      makeApiProduction({ id: 'a', name: 'A', status: 'inactive' }),
      makeApiProduction({ id: 'b', name: 'B', status: 'active' }),
    ])

    await useProductionsStore.getState().fetchAll()

    const state = useProductionsStore.getState()
    expect(state.isLoading).toBe(false)
    expect(state.productions.map((p) => p.id)).toEqual(['a', 'b'])
  })

  it('clears isLoading even when the list request throws', async () => {
    vi.mocked(productionsApi.list).mockRejectedValue(new Error('offline'))

    await useProductionsStore.getState().fetchAll()

    expect(useProductionsStore.getState().isLoading).toBe(false)
  })
})

describe('useProductionsStore activationWarnings (open-live#516)', () => {
  const noAudio: ActivationWarning = { type: 'recording-no-audio', message: 'Recording has no audio.' }
  const audioWarning = {
    type: 'audio-stream-not-applied',
    sourceId: 'src-cam-1',
    mixerInput: 'video_in_3',
    requestedIndex: 1,
    appliedIndex: 0,
    reason: 'stream-type-unsupported',
    message: 'Cam 1 (EFP): audio stream 2 was not applied, using stream 1.',
    unknownExtra: 42,
  } as ActivationWarning

  it('threads both warning variants through unchanged, extra fields included', async () => {
    vi.mocked(productionsApi.list).mockResolvedValue([
      makeApiProduction({ id: 'a', status: 'active', activationWarnings: [noAudio, audioWarning] }),
      makeApiProduction({ id: 'b', status: 'active' }),
    ])

    await useProductionsStore.getState().fetchAll()

    const [a, b] = useProductionsStore.getState().productions
    expect(a?.activationWarnings).toEqual([noAudio, audioWarning])
    expect(a?.activationWarnings?.map((w) => w.message)).toEqual([noAudio.message, audioWarning.message])
    expect(b?.activationWarnings).toBeUndefined()
    expect(audioStreamWarningsByInput(b).size).toBe(0)
  })

  it('clears the input indicator when the production is deactivated', async () => {
    vi.mocked(productionsApi.list).mockResolvedValue([
      makeApiProduction({ id: 'a', status: 'active', activationWarnings: [audioWarning] }),
    ])
    await useProductionsStore.getState().fetchAll()
    const prod = () => useProductionsStore.getState().productions.find((p) => p.id === 'a')
    expect([...audioStreamWarningsByInput(prod()).keys()]).toEqual(['video_in_3'])

    useProductionsStore.getState().markInactive('a')

    expect(audioStreamWarningsByInput(prod()).size).toBe(0)
  })
})

describe('setSourceRecord (OL-32, studio#233)', () => {
  const api = vi.mocked(productionsApi)
  const result = (record: 'off' | 'transcode') => ({
    mixerInput: 'video_in_1', sourceId: 'cam', record, appliesFrom: 'next-activation' as const,
    currentlyRecording: false, recordingOutputAssigned: true, _rev: '2-a',
  })

  beforeEach(() => {
    useProductionsStore.setState({
      productions: [makeProduction({ sources: [{ sourceId: 'cam', mixerInput: 'video_in_1' }, { sourceId: 'other', mixerInput: 'video_in_0' }] })],
    })
  })

  it('stores record on the assignment and returns the result', async () => {
    api.setSourceRecord.mockResolvedValueOnce(result('transcode'))
    await expect(useProductionsStore.getState().setSourceRecord('p1', 'video_in_1', 'transcode')).resolves.toEqual(result('transcode'))
    expect(api.setSourceRecord).toHaveBeenCalledWith('p1', 'video_in_1', 'transcode')
    const sources = useProductionsStore.getState().productions[0]!.sources
    expect(sources.find((s) => s.mixerInput === 'video_in_1')).toEqual({ sourceId: 'cam', mixerInput: 'video_in_1', record: 'transcode' })
    expect(sources.find((s) => s.mixerInput === 'video_in_0')).toEqual({ sourceId: 'other', mixerInput: 'video_in_0' })
  })

  it('stores off as an absent field', async () => {
    api.setSourceRecord.mockResolvedValueOnce(result('transcode')).mockResolvedValueOnce(result('off'))
    await useProductionsStore.getState().setSourceRecord('p1', 'video_in_1', 'transcode')
    await useProductionsStore.getState().setSourceRecord('p1', 'video_in_1', 'off')
    const a = useProductionsStore.getState().productions[0]!.sources.find((s) => s.mixerInput === 'video_in_1')!
    expect('record' in a).toBe(false)
  })

  it('leaves the assignment unchanged and rethrows on failure', async () => {
    api.setSourceRecord.mockRejectedValueOnce(new Error('409'))
    await expect(useProductionsStore.getState().setSourceRecord('p1', 'video_in_1', 'transcode')).rejects.toThrow('409')
    const a = useProductionsStore.getState().productions[0]!.sources.find((s) => s.mixerInput === 'video_in_1')!
    expect(a.record).toBeUndefined()
  })
})

describe('feeds.sources pruning on source changes (open-live withSourcesPruned)', () => {
  const api = vi.mocked(productionsApi)
  const assignment = (outputId: string, sources: string[]) => ({ outputId, feeds: { program: true, sources } })

  beforeEach(() => {
    useProductionsStore.setState({
      productions: [makeProduction({
        sources: [{ sourceId: 'src-a', mixerInput: 'video_in_0' }, { sourceId: 'src-c', mixerInput: 'video_in_1' }],
        outputAssignments: [assignment('o1', ['src-a', 'src-c'])],
      })],
    })
  })

  it('drops a feed source that a pad swap takes off its last pad', async () => {
    api.assignSource.mockResolvedValueOnce(undefined as never)
    await useProductionsStore.getState().assignSource('p1', { sourceId: 'src-b', mixerInput: 'video_in_0' })
    expect((useProductionsStore.getState().productions[0]!.outputAssignments[0]!.feeds as OutputFeeds).sources).toEqual(['src-c'])
  })

  it('keeps a feed source that is still on another pad', async () => {
    api.assignSource.mockResolvedValueOnce(undefined as never)
    await useProductionsStore.getState().assignSource('p1', { sourceId: 'src-b', mixerInput: 'video_in_0' })
    await useProductionsStore.getState().assignSource('p1', { sourceId: 'src-c', mixerInput: 'video_in_2' })
    api.unassignSource.mockResolvedValueOnce(undefined as never)
    await useProductionsStore.getState().unassignSource('p1', 'video_in_1')
    expect((useProductionsStore.getState().productions[0]!.outputAssignments[0]!.feeds as OutputFeeds).sources).toEqual(['src-c'])
  })

  it('drops a feed source when its pad is unassigned', async () => {
    api.unassignSource.mockResolvedValueOnce(undefined as never)
    await useProductionsStore.getState().unassignSource('p1', 'video_in_0')
    expect((useProductionsStore.getState().productions[0]!.outputAssignments[0]!.feeds as OutputFeeds).sources).toEqual(['src-c'])
  })

  it('a later feeds PATCH after a pad swap carries no stale id', async () => {
    api.assignSource.mockResolvedValueOnce(undefined as never)
    api.setOutputFeeds.mockResolvedValueOnce({ outputId: 'o1', feeds: { program: true, sources: ['src-c', 'src-b'] }, appliesFrom: 'next-activation' } as never)
    await useProductionsStore.getState().assignSource('p1', { sourceId: 'src-b', mixerInput: 'video_in_0' })
    const cur = useProductionsStore.getState().productions[0]!.outputAssignments[0]!.feeds as OutputFeeds
    await useProductionsStore.getState().setOutputFeeds('p1', 'o1', { sources: [...cur.sources, 'src-b'] })
    expect(api.setOutputFeeds).toHaveBeenCalledWith('p1', 'o1', { sources: ['src-c', 'src-b'] })
  })

  it("leaves a recording assignment's program flag alone (OL-86)", async () => {
    useProductionsStore.setState({
      productions: [makeProduction({
        sources: [{ sourceId: 'src-a', mixerInput: 'video_in_0' }],
        outputAssignments: [{ outputId: 'rec', feeds: { program: false } }, assignment('o1', ['src-a'])],
      })],
    })
    api.unassignSource.mockResolvedValueOnce(undefined as never)
    await useProductionsStore.getState().unassignSource('p1', 'video_in_0')
    const [rec, tams] = useProductionsStore.getState().productions[0]!.outputAssignments
    expect(rec!.feeds).toEqual({ program: false })
    expect(tams!.feeds).toEqual({ program: true, sources: [] })
  })

  it('mirrors the effective program flag of a recording assignment', async () => {
    useProductionsStore.setState({ productions: [makeProduction({ outputAssignments: [{ outputId: 'rec' }] })] })
    api.setOutputFeeds.mockResolvedValueOnce({ outputId: 'rec', feeds: { program: false }, appliesFrom: 'now' } as never)
    await useProductionsStore.getState().setOutputFeeds('p1', 'rec', { program: false })
    expect(api.setOutputFeeds).toHaveBeenCalledWith('p1', 'rec', { program: false })
    expect(useProductionsStore.getState().productions[0]!.outputAssignments[0]!.feeds).toEqual({ program: false })
  })
})

describe('useProductionsStore multiviewGrid (OL-121, studio#335)', () => {
  const grid: MultiviewGrid = {
    layout: 'large', rows: 1, cols: 3, inputs: 3, pips: 0, order: 'inputs-then-pips',
    tiles: [0, 1, 2].map((i) => ({ kind: 'input' as const, mixerInput: `video_in_${i}` })),
  }
  const prod = () => useProductionsStore.getState().productions.find((p) => p.id === 'p1')

  it('carries the grid from REST, refreshes it, and clears it when the production stops', async () => {
    vi.mocked(productionsApi.list).mockResolvedValue([makeApiProduction({ multiviewGrid: grid })])
    await useProductionsStore.getState().fetchAll()
    expect(prod()?.multiviewGrid).toEqual(grid)

    vi.mocked(productionsApi.get).mockResolvedValue(makeApiProduction({ multiviewGrid: null }))
    await useProductionsStore.getState().refreshOne('p1')
    expect(prod()?.multiviewGrid).toBeNull()

    vi.mocked(productionsApi.get).mockResolvedValue(makeApiProduction({ multiviewGrid: grid }))
    await useProductionsStore.getState().refreshOne('p1')
    useProductionsStore.getState().markInactive('p1')
    expect(prod()?.multiviewGrid).toBeUndefined()
  })

  it('takes the grid from the activate response', async () => {
    vi.mocked(productionsApi.activate).mockResolvedValue(makeApiProduction({ multiviewGrid: grid }))
    await useProductionsStore.getState().updateStatus('p1', 'active')
    expect(prod()?.multiviewGrid).toEqual(grid)
  })
})
