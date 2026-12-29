import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import { devtools } from 'zustand/middleware'
import { sourcesApi, type ApiSource, type HtmlSourceAuth, type HtmlSourceAuthInput, type SourceCheckResult, type SourceCheckSummary, type SrtConnect, type StreamType } from '@/lib/api'
import { checkSummaryOf } from '@/lib/source-check'

export type SourceStatus = 'active' | 'inactive'

export interface Source {
  id: string
  name: string
  address: string
  streamType: StreamType
  status: SourceStatus
  color: string
  liveCamera?: boolean
  latency?: number
  /** 0-based audio stream index; absent means 0 (ADR-006). Applied for MPEG-TS/SRT only — EFP always uses the first stream (OL-45). */
  audioStreamIndex?: number
  /** Multi-track audio (OL-91): stream indexes in strip order; absent means one track (`audioStreamIndex`). SRT only. */
  audioTracks?: number[]
  /** Optional strip label per `audioTracks` entry. */
  audioTrackLabels?: string[]
  /** Id of the gateway that registered this source, if gateway-owned (open-live #263). */
  gatewayId?: string
  /** Read-only dial-in address derived by the backend (SRT/EFP sources). */
  connect?: SrtConnect
  /**
   * Authenticated-HTML-source material (open-live #332). The credential value is
   * never present — only `header.valueSet` echoes that one is stored.
   */
  auth?: HtmlSourceAuth
  /** The last on-demand source check (open-live#738); read-only, absent = not checked since it was last live. */
  lastCheck?: SourceCheckSummary
}

interface SourcesState {
  sources: Source[]
  lastFetchedAt: number
  isLoading: boolean
}

interface SourcesActions {
  fetchAll: () => Promise<void>
  refresh: () => Promise<void>
  /** Returns the created source so callers can chain a follow-up call (e.g. setting HTML auth right after create, studio#154). */
  /** `quiet` suppresses the global error toast, for callers that show the failure inline. */
  addSource: (source: Omit<Source, 'id'>, opts?: { quiet?: boolean }) => Promise<Source>
  removeSource: (id: string) => Promise<void>
  /**
   * `auth`, when passed, is merged into the same PATCH as the other fields
   * (studio#154) so e.g. an HTML source's interactive credential is not lost
   * when the operator uses the main Save instead of "Save Credential".
   *
   * `quiet` suppresses the global error toast, for callers that show the
   * failure inline themselves (the Edit Source dialog, studio#242).
   */
  updateSource: (id: string, fields: Partial<Pick<Source, 'name' | 'address' | 'latency' | 'audioStreamIndex' | 'audioTracks' | 'audioTrackLabels'>> & { auth?: HtmlSourceAuthInput }, opts?: { quiet?: boolean }) => Promise<void>
  updateStatus: (id: string, status: SourceStatus) => Promise<void>
  /**
   * Check a source that is not live (open-live#738, `POST .../check`) and keep
   * its `lastCheck` as the server does. Rejects with `ApiError` on 404/429/503.
   */
  checkSource: (id: string) => Promise<SourceCheckResult>
  /**
   * Set/replace the HTML-source header credential (Design B). The credential
   * value is write-only; the returned/stored source carries only `valueSet`.
   */
  updateSourceAuth: (id: string, auth: HtmlSourceAuthInput) => Promise<void>
  /** Rotate or (with no/empty value) clear the stored header credential. */
  rotateSourceAuth: (id: string, value?: string) => Promise<void>
}

const SOURCE_COLOR = '#27272a'

function fromApi(s: ApiSource): Source {
  return {
    id: s.id,
    name: s.name,
    address: s.address,
    streamType: s.streamType,
    status: s.status,
    color: SOURCE_COLOR,
    liveCamera: s.liveCamera,
    latency: s.latency,
    audioStreamIndex: s.audioStreamIndex,
    audioTracks: s.audioTracks,
    audioTrackLabels: s.audioTrackLabels,
    gatewayId: s.gatewayId,
    auth: s.auth,
    connect: s.connect,
    lastCheck: s.lastCheck,
  }
}

export const useSourcesStore = create<SourcesState & SourcesActions>()(
  devtools(
    immer((set) => ({
      sources: [],
      lastFetchedAt: Date.now(),
      isLoading: false,

      fetchAll: async () => {
        set((state) => { state.isLoading = true })
        try {
          const data = await sourcesApi.list()
          set((state) => {
            state.sources = data.map(fromApi)
            state.isLoading = false
            state.lastFetchedAt = Date.now()
          })
        } catch {
          set((state) => { state.isLoading = false })
        }
      },

      refresh: async () => {
        set((state) => { state.isLoading = true })
        try {
          const data = await sourcesApi.list()
          set((state) => {
            state.sources = data.map(fromApi)
            state.isLoading = false
            state.lastFetchedAt = Date.now()
          })
        } catch {
          set((state) => { state.isLoading = false })
        }
      },

      addSource: async (source, opts) => {
        // Strip the client-only `color` field before sending to the API.
        const { color, ...apiBody } = source
        void color
        const created = await (opts ? sourcesApi.create(apiBody, opts) : sourcesApi.create(apiBody))
        const mapped = fromApi(created)
        set((state) => { state.sources.push(mapped) })
        return mapped
      },

      removeSource: async (id) => {
        await sourcesApi.remove(id)
        set((state) => { state.sources = state.sources.filter((s) => s.id !== id) })
      },

      updateSource: async (id, fields, opts) => {
        // Only forward `opts` when given, so existing callers keep the 2-arg call.
        const updated = await (opts ? sourcesApi.update(id, fields, opts) : sourcesApi.update(id, fields))
        set((state) => {
          const source = state.sources.find((s) => s.id === id)
          if (source) {
            if (updated.name !== undefined) source.name = updated.name
            if (updated.address !== undefined) source.address = updated.address
            // Derived from the address, so it follows every address change.
            source.connect = updated.connect
            if (updated.latency !== undefined) source.latency = updated.latency
            if (updated.audioStreamIndex !== undefined) source.audioStreamIndex = updated.audioStreamIndex
            // The PATCH can clear these (an `audioStreamIndex` alone drops the
            // track list, `audioTracks` without labels drops the labels), so
            // mirror the echo as-is, absent included.
            source.audioTracks = updated.audioTracks
            source.audioTrackLabels = updated.audioTrackLabels
            // The endpoint always echoes the current `auth` (masked); keep the
            // store in sync even when this call didn't itself touch auth, since
            // a stale cached value would otherwise re-derive the wrong checkbox
            // state on reopen (studio#154).
            source.auth = updated.auth
            // A new address or stream type removes the last check (open-live#738).
            source.lastCheck = updated.lastCheck
          }
        })
      },

      checkSource: async (id) => {
        const result = await sourcesApi.check(id)
        // The server saves the summary after it replies; keep the same here so
        // "Things to check" follows at once instead of on the next list read.
        const summary = checkSummaryOf(result)
        if (summary) {
          set((state) => {
            const source = state.sources.find((s) => s.id === id)
            if (source) source.lastCheck = summary
          })
        }
        return result
      },

      updateStatus: async (id, status) => {
        const updated = await sourcesApi.update(id, { status })
        set((state) => {
          const source = state.sources.find((s) => s.id === id)
          if (source) source.status = updated.status
        })
      },

      updateSourceAuth: async (id, auth) => {
        // The response masks the credential to `header.valueSet`; we store that
        // masked `auth` object only — the raw value never re-enters the store.
        const updated = await sourcesApi.updateAuth(id, auth)
        set((state) => {
          const source = state.sources.find((s) => s.id === id)
          if (source) source.auth = updated.auth
        })
      },

      rotateSourceAuth: async (id, value) => {
        const updated = await sourcesApi.rotateAuth(id, value)
        set((state) => {
          const source = state.sources.find((s) => s.id === id)
          if (source) source.auth = updated.auth
        })
      },
    })),
    { name: 'sources', enabled: import.meta.env.DEV },
  ),
)
