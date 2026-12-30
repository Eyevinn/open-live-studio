import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import { devtools } from 'zustand/middleware'
import { productionsApi, type ApiProduction, type OutputError, type InputRecordMode, type InputRecordingState, type SourceRecordResult, type ProductionSourceAssignment, type OutputFeeds, type OutputFeedsResult, type ProductionGraphicAssignment, type ProductionOutputAssignment, type RecordingUploadSummary } from '@/lib/api'
import type { ActivationWarning } from '@/lib/activation-warnings'
import { isOutputFeeds } from '@/lib/outputFeeds'
import type { MultiviewGrid } from '@/lib/controller-grid'

/**
 * `ended` = ran a broadcast that has finished (open-live#255); like `inactive`
 * it is not running and can be activated again.
 */
export type ProductionStatus = 'active' | 'inactive' | 'activating' | 'ended'

/** How a production that stopped out from under this client ended. */
export interface ProductionEnd {
  endedReason?: string
  endedError?: string
}

const ACTIVATION_POLL_INTERVAL_MS = 1000
export const ACTIVATION_POLL_TIMEOUT_MS = 35000
// Minimum delay before retrying after a network error — prevents burst-recursion
// when errors resolve instantly (e.g. DNS NXDOMAIN returning immediately)
const ACTIVATION_POLL_ERROR_DELAY_MS = 2000

/**
 * An activation the backend accepted did not reach `active` (studio#394): it
 * went back to `inactive`/`ended`, or polling gave up after
 * `ACTIVATION_POLL_TIMEOUT_MS`. `reason` is the backend's `activationError`
 * when it sends one.
 */
export class ActivationFailedError extends Error {
  constructor(
    public readonly reason?: string,
    /** Polling gave up while the production still reported `activating`. */
    public readonly timedOut = false,
  ) {
    super(reason ?? (timedOut ? 'The production did not start in time' : 'The production did not start'))
    this.name = 'ActivationFailedError'
  }
}

export interface Production {
  id: string
  name: string
  status: ProductionStatus
  sources: ProductionSourceAssignment[]
  graphicAssignments: ProductionGraphicAssignment[]
  outputAssignments: ProductionOutputAssignment[]
  whepOutputUrls?: Array<{ outputId: string; url: string }>
  stromFlowId?: string
  whepEndpoint?: string
  pgmWhepEndpoint?: string
  whipEndpoints?: Array<{ mixerInput: string; url: string }>
  values?: Record<string, string | number | boolean>
  airTime?: string
  deletionWarnings?: Array<{ type: 'source' | 'graphic' | 'output'; name: string }>
  subscriberCount?: number
  autoDeactivated?: boolean
  idleExpiresAt?: number
  inputResolutions?: Array<{ width: number; height: number } | null>
  activationWarnings?: ActivationWarning[]
  lastRecordingUpload?: RecordingUploadSummary
  /** Inputs the running activation records to their own files (OL-32). */
  inputRecordings?: InputRecordingState[]
  /** Why the production ended, e.g. `'flow-error'` or `'flow-lost'` (studio#294). Cleared on activate. */
  endedReason?: string
  /** Media-pipeline error detail for `endedReason: 'flow-error'`. */
  endedError?: string
  /**
   * Output parts of the running activation that reported a pipeline error
   * (open-live#701). From the REST model and `PRODUCTION_STATUS`; cleared when
   * the production stops.
   */
  outputErrors?: OutputError[]
  /** When the current run went on air (open-live#748); only while `active`. */
  startedAt?: string
  /**
   * The multiviewer's tile grid of the running activation, from REST (OL-121).
   * The live `MULTIVIEW_GRID` frame in the production store takes over once it
   * arrives (see `useMultiviewGrid`). Cleared when the production stops.
   */
  multiviewGrid?: MultiviewGrid | null
}

interface ProductionsState {
  productions: Production[]
  isLoading: boolean
  lastFetchedAt: number
  /**
   * Activate/deactivate requests still in flight, by production id. Deactivate
   * can take tens of seconds (the backend uploads recordings first) while the
   * production still reports `active`, so the UI needs this to show progress
   * and to block a second, overlapping request.
   */
  pendingStatus: Record<string, 'activate' | 'deactivate'>
}

interface ProductionsActions {
  fetchAll: () => Promise<void>
  addProduction: (name: string) => Promise<void>
  removeProduction: (id: string) => Promise<void>
  updateStatus: (id: string, status: ProductionStatus) => Promise<void>
  /**
   * The production stopped out from under this client (`PRODUCTION_DEACTIVATED`).
   * With an `endedReason` it becomes `ended` and records why; without one it
   * becomes `inactive`, as before.
   */
  markInactive: (id: string, end?: ProductionEnd) => void
  /** Applies a `PRODUCTION_STATUS` frame's status without a REST round-trip. */
  applyStatus: (id: string, status: ProductionStatus) => void
  /** Applies a `PRODUCTION_STATUS` frame's `outputErrors` (the full current list). */
  applyOutputErrors: (id: string, errors: OutputError[]) => void
  updateName: (id: string, name: string) => Promise<void>
  updateValues: (id: string, values: Record<string, string | number | boolean>) => Promise<void>
  updateAirTime: (id: string, airTime: string | null) => Promise<void>
  assignSource: (id: string, assignment: ProductionSourceAssignment) => Promise<void>
  unassignSource: (id: string, mixerInput: string) => Promise<void>
  /**
   * Sets or clears `record` on one assignment (OL-32,
   * `PUT .../sources/:mixerInput/record`) and mirrors it on the stored
   * assignment. Rethrows on failure; the assignment is unchanged then.
   */
  setSourceRecord: (id: string, mixerInput: string, record: InputRecordMode) => Promise<SourceRecordResult>
  assignGraphic: (id: string, assignment: ProductionGraphicAssignment) => Promise<void>
  unassignGraphic: (id: string, dskInput: string) => Promise<void>
  /**
   * Assigns an output; a `tams` assignment comes back with its `feeds`
   * (defaults filled in), a `recording` one with its effective `{ program }`
   * (OL-86). Quiet: rethrows so the slot shows the refusal
   * (for example the one-TAMS `409`) inline.
   */
  assignOutput: (id: string, outputId: string) => Promise<void>
  /**
   * Changes the feeds of a `tams` assignment (OL-82 §3.3), or the program flag
   * of a `recording` one (OL-86), and mirrors the stored result. Rethrows on failure; the assignment is unchanged then.
   */
  setOutputFeeds: (id: string, outputId: string, feeds: Partial<OutputFeeds>) => Promise<OutputFeedsResult>
  unassignOutput: (id: string, outputId: string) => Promise<void>
  refreshOne: (id: string) => Promise<void>
}

function fromApi(p: ApiProduction): Production {
  return {
    id: p.id,
    name: p.name,
    status: p.status,
    sources: p.sources ?? [],
    graphicAssignments: p.graphicAssignments ?? [],
    outputAssignments: p.outputAssignments ?? [],
    whepOutputUrls: p.whepOutputUrls,
    stromFlowId: p.stromFlowId,
    whepEndpoint: p.whepEndpoint,
    pgmWhepEndpoint: p.pgmWhepEndpoint,
    whipEndpoints: p.whipEndpoints,
    values: p.values,
    airTime: p.airTime,
    deletionWarnings: p.deletionWarnings,
    subscriberCount: p.subscriberCount,
    autoDeactivated: p.autoDeactivated,
    idleExpiresAt: p.idleExpiresAt,
    inputResolutions: p.inputResolutions,
    activationWarnings: p.activationWarnings,
    lastRecordingUpload: p.lastRecordingUpload,
    inputRecordings: p.inputRecordings,
    endedReason: p.endedReason,
    endedError: p.endedError,
    outputErrors: p.outputErrors,
    startedAt: p.startedAt,
    multiviewGrid: p.multiviewGrid,
  }
}

/** Drops everything that only exists while a production runs. */
function clearRuntime(prod: Production): void {
  prod.stromFlowId = undefined
  prod.whepEndpoint = undefined
  prod.pgmWhepEndpoint = undefined
  prod.whipEndpoints = undefined
  prod.whepOutputUrls = undefined
  prod.inputRecordings = undefined
  prod.outputErrors = undefined
  prod.startedAt = undefined
  prod.multiviewGrid = undefined
}

/** Copies the lifecycle fields of a REST response onto the stored production. */
function applyEnded(prod: Production, updated: ApiProduction): void {
  // A (re)activation clears why the last run ended, matching the backend.
  if (updated.status === 'active' || updated.status === 'activating') {
    prod.endedReason = undefined
    prod.endedError = undefined
  } else {
    prod.endedReason = updated.endedReason
    prod.endedError = updated.endedError
  }
}

/**
 * Mirrors the backend's `withSourcesPruned` (open-live `lib/output-feeds.ts`):
 * every `feeds.sources` id no longer on any pad leaves the list, so a later
 * feeds PATCH is not built from a stale id (the backend answers 400 for it).
 */
function pruneFeedSources(prod: Pick<Production, 'sources' | 'outputAssignments'>): void {
  const assigned = new Set(prod.sources.map((s) => s.sourceId))
  for (const a of prod.outputAssignments) {
    // Only a `tams` assignment's feeds have sources; a recording's `{ program }` is left alone (OL-86).
    if (isOutputFeeds(a.feeds)) a.feeds.sources = a.feeds.sources.filter((id) => assigned.has(id))
  }
}

export const useProductionsStore = create<ProductionsState & ProductionsActions>()(
  devtools(
    immer((set, get) => ({
      productions: [],
      isLoading: false,
      lastFetchedAt: Date.now(),
      pendingStatus: {},

      fetchAll: async () => {
        set((state) => { state.isLoading = true })
        try {
          const data = await productionsApi.list()
          set((state) => {
            state.productions = data.map(fromApi)
            state.isLoading = false
            state.lastFetchedAt = Date.now()
          })
        } catch {
          set((state) => { state.isLoading = false })
        }
      },

      addProduction: async (name) => {
        const created = await productionsApi.create({ name })
        set((state) => { state.productions.push(fromApi(created)) })
      },

      removeProduction: async (id) => {
        await productionsApi.remove(id)
        set((state) => {
          state.productions = state.productions.filter((p) => p.id !== id)
        })
      },

      updateStatus: async (id, status) => {
        if (get().pendingStatus[id]) return
        set((state) => { state.pendingStatus[id] = status === 'active' ? 'activate' : 'deactivate' })
        try {
          const updated = await (status === 'active'
            ? productionsApi.activate(id)
            : productionsApi.deactivate(id))
          set((state) => {
            const prod = state.productions.find((p) => p.id === id)
            if (prod) {
              prod.status = updated.status
              prod.stromFlowId = updated.stromFlowId
              prod.whepEndpoint = updated.whepEndpoint
              prod.pgmWhepEndpoint = updated.pgmWhepEndpoint
              // Set on activate, cleared on deactivate (OL-32).
              prod.inputRecordings = updated.inputRecordings
              prod.startedAt = updated.startedAt
              if (updated.status === 'active') {
                prod.activationWarnings = updated.activationWarnings
                prod.multiviewGrid = updated.multiviewGrid
              }
              applyEnded(prod, updated)
              if (updated.status === 'inactive' || updated.status === 'ended') {
                prod.whipEndpoints = undefined
                prod.whepOutputUrls = undefined
              }
            }
          })

          // The last body seen for this request; null when polling timed out.
          let final: ApiProduction | null = updated
          if (updated.status === 'activating') {
            // Poll until status is no longer 'activating' or timeout is reached
            const deadline = Date.now() + ACTIVATION_POLL_TIMEOUT_MS
            const poll = async (): Promise<ApiProduction | null> => {
              if (Date.now() >= deadline) {
                // eslint-disable-next-line no-console -- surfaces activation polling timeout for diagnostics
                console.warn(`[productions] Activation polling timed out for production ${id}`)
                return null
              }
              await new Promise<void>((resolve) => setTimeout(resolve, ACTIVATION_POLL_INTERVAL_MS))
              try {
                const polled = await productionsApi.get(id)
                set((state) => {
                  const prod = state.productions.find((p) => p.id === id)
                  if (prod) {
                    prod.status = polled.status
                    prod.stromFlowId = polled.stromFlowId
                    prod.whepEndpoint = polled.whepEndpoint
                    prod.pgmWhepEndpoint = polled.pgmWhepEndpoint
                    prod.whipEndpoints = polled.whipEndpoints
                    prod.whepOutputUrls = polled.whepOutputUrls
                    prod.inputRecordings = polled.inputRecordings
                    prod.startedAt = polled.startedAt
                    if (polled.status === 'active') {
                      prod.activationWarnings = polled.activationWarnings
                      prod.multiviewGrid = polled.multiviewGrid
                    }
                    applyEnded(prod, polled)
                  }
                })
                return polled.status === 'activating' ? await poll() : polled
              } catch (err) {
                // eslint-disable-next-line no-console -- surfaces activation poll errors for diagnostics
                console.error(`[productions] Activation poll error for ${id}:`, err)
                // Wait before retrying to prevent burst-recursion on instant-failing errors
                await new Promise<void>((resolve) => setTimeout(resolve, ACTIVATION_POLL_ERROR_DELAY_MS))
                return await poll()
              }
            }
            final = await poll()
          }

          // An accepted activate that did not reach `active` is a failure, not
          // a success (studio#394): the caller must not treat it as running.
          if (status === 'active') {
            if (final === null) throw new ActivationFailedError(undefined, true)
            if (final.status === 'inactive' || final.status === 'ended') {
              throw new ActivationFailedError(final.activationError)
            }
          }
        } finally {
          set((state) => { delete state.pendingStatus[id] })
        }
      },

      markInactive: (id, end) => {
        set((state) => {
          const prod = state.productions.find((p) => p.id === id)
          if (prod) {
            prod.status = end?.endedReason ? 'ended' : 'inactive'
            prod.endedReason = end?.endedReason
            prod.endedError = end?.endedError
            clearRuntime(prod)
          }
        })
      },

      applyStatus: (id, status) => {
        const prod = get().productions.find((p) => p.id === id)
        if (!prod || prod.status === status) return
        set((state) => {
          const p = state.productions.find((x) => x.id === id)
          if (!p) return
          p.status = status
          if (status === 'active' || status === 'activating') {
            p.endedReason = undefined
            p.endedError = undefined
          } else {
            // Keep endedReason/endedError: PRODUCTION_DEACTIVATED carries them.
            clearRuntime(p)
          }
        })
        // Another window activated it: fetch the endpoints the frame lacks.
        if (status === 'active') void get().refreshOne(id).catch(() => {})
      },

      applyOutputErrors: (id, errors) => {
        set((state) => {
          const p = state.productions.find((x) => x.id === id)
          if (p) p.outputErrors = errors.length > 0 ? errors : undefined
        })
      },

      updateName: async (id, name) => {
        await productionsApi.update(id, { name })
        set((state) => {
          const prod = state.productions.find((p) => p.id === id)
          if (prod) prod.name = name
        })
      },

      updateValues: async (id, values) => {
        const updated = await productionsApi.update(id, { values })
        set((state) => {
          const prod = state.productions.find((p) => p.id === id)
          if (prod) prod.values = updated.values
        })
      },

      updateAirTime: async (id, airTime) => {
        await productionsApi.update(id, { airTime })
        set((state) => {
          const prod = state.productions.find((p) => p.id === id)
          if (prod) prod.airTime = airTime ?? undefined
        })
      },

      assignSource: async (id, assignment) => {
        await productionsApi.assignSource(id, assignment)
        set((state) => {
          const prod = state.productions.find((p) => p.id === id)
          if (!prod) return
          const existing = prod.sources.findIndex((s) => s.mixerInput === assignment.mixerInput)
          if (existing !== -1) {
            prod.sources[existing] = assignment
          } else {
            prod.sources.push(assignment)
          }
          pruneFeedSources(prod)
        })
      },

      unassignSource: async (id, mixerInput) => {
        await productionsApi.unassignSource(id, mixerInput)
        set((state) => {
          const prod = state.productions.find((p) => p.id === id)
          if (!prod) return
          prod.sources = prod.sources.filter((s) => s.mixerInput !== mixerInput)
          pruneFeedSources(prod)
        })
      },

      setSourceRecord: async (id, mixerInput, record) => {
        const result = await productionsApi.setSourceRecord(id, mixerInput, record)
        set((state) => {
          const assignment = state.productions.find((p) => p.id === id)?.sources.find((s) => s.mixerInput === mixerInput)
          if (!assignment) return
          // The backend stores `off` as absent (OL-32 §2.1).
          if (result.record === 'transcode') assignment.record = 'transcode'
          else delete assignment.record
        })
        return result
      },

      assignGraphic: async (id, assignment) => {
        await productionsApi.assignGraphic(id, assignment)
        set((state) => {
          const prod = state.productions.find((p) => p.id === id)
          if (!prod) return
          const existing = prod.graphicAssignments.findIndex((g) => g.dskInput === assignment.dskInput)
          if (existing !== -1) {
            prod.graphicAssignments[existing] = assignment
          } else {
            prod.graphicAssignments.push(assignment)
          }
        })
      },

      unassignGraphic: async (id, dskInput) => {
        await productionsApi.unassignGraphic(id, dskInput)
        set((state) => {
          const prod = state.productions.find((p) => p.id === id)
          if (prod) prod.graphicAssignments = prod.graphicAssignments.filter((g) => g.dskInput !== dskInput)
        })
      },

      assignOutput: async (id, outputId) => {
        const result = await productionsApi.assignOutput(id, outputId, { quiet: true })
        set((state) => {
          const prod = state.productions.find((p) => p.id === id)
          if (!prod) return
          if (!prod.outputAssignments.some((o) => o.outputId === outputId)) {
            prod.outputAssignments.push(result?.feeds ? { outputId, feeds: result.feeds } : { outputId })
          }
        })
      },

      setOutputFeeds: async (id, outputId, feeds) => {
        const result = await productionsApi.setOutputFeeds(id, outputId, feeds)
        set((state) => {
          const assignment = state.productions.find((p) => p.id === id)?.outputAssignments.find((o) => o.outputId === outputId)
          if (assignment && result.feeds) assignment.feeds = result.feeds
        })
        return result
      },

      unassignOutput: async (id, outputId) => {
        await productionsApi.unassignOutput(id, outputId)
        set((state) => {
          const prod = state.productions.find((p) => p.id === id)
          if (prod) prod.outputAssignments = prod.outputAssignments.filter((o) => o.outputId !== outputId)
        })
      },

      refreshOne: async (id) => {
        const updated = await productionsApi.get(id)
        set((state) => {
          const prod = state.productions.find((p) => p.id === id)
          if (!prod) return
          prod.inputResolutions = updated.inputResolutions
          // A window that missed the WS frame still learns the run ended (studio#294).
          if (updated.status !== prod.status && prod.status !== 'activating') {
            prod.status = updated.status
            if (updated.status !== 'active') clearRuntime(prod)
          }
          if (updated.status === 'active') {
            prod.stromFlowId = updated.stromFlowId
            prod.whepEndpoint = updated.whepEndpoint
            prod.pgmWhepEndpoint = updated.pgmWhepEndpoint
            prod.whipEndpoints = updated.whipEndpoints
            prod.whepOutputUrls = updated.whepOutputUrls
            prod.outputErrors = updated.outputErrors
            prod.startedAt = updated.startedAt
            prod.multiviewGrid = updated.multiviewGrid
          }
          applyEnded(prod, updated)
        })
      },
    })),
    { name: 'productions', enabled: import.meta.env.DEV },
  ),
)
