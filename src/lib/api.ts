export { BASE } from './base.js'
import { BASE } from './base.js'
import { authenticateWithOpenLive, getApiToken } from './sat.js'
import type { ActivationWarning } from './activation-warnings.js'
import type { ConfigFile } from './configFile'
import type { ConfigImportApplyRequest, ConfigImportApplyResult, ConfigImportPlan } from './configImport'
import { parseOutputErrors, readActivationError } from './production-ended'
import { parseMultiviewGrid, type MultiviewGrid } from './controller-grid'

// Paths that manage their own error toasts — skip global handler
const SILENT_PATHS = ['/api/v1/status', '/api/v1/reconnect']

interface RequestOptions extends RequestInit {
  // Status codes to treat as success (no toast, no throw). Useful for idempotent deletes.
  silentStatuses?: number[]
  /**
   * Skip the global api-error toast and only throw. For dialogs that show the
   * backend message inline themselves, so it is not displayed twice (studio#216
   * items 5 and 6).
   */
  quiet?: boolean
}

/**
 * Thrown by `request()` for any non-ok response. Carries the HTTP `status` so
 * callers can distinguish failures by cause instead of collapsing them into a
 * single message:
 *  - a 409 (on-air guard) from a 5xx server error (studio#154);
 *  - a feature-gated 503 (e.g. guest calling disabled, recordings' object
 *    storage unavailable) from a real database outage — the latter assumption
 *    previously swallowed the backend's real `error` message (studio#153).
 */
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    /** Parsed JSON error body, when the backend sent one (e.g. 409 `references`). */
    public readonly body?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

async function request<T>(path: string, init?: RequestOptions): Promise<T> {
  await authenticateWithOpenLive()
  const token = await getApiToken()
  const authHeaders: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {}
  const contentHeaders: Record<string, string> = init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}

  const { silentStatuses, quiet, ...fetchInit } = init ?? {}
  const res = await fetch(`${BASE}${path}`, {
    headers: { ...contentHeaders, ...authHeaders },
    ...fetchInit,
  })
  if (!res.ok) {
    if (silentStatuses?.includes(res.status)) return undefined as T
    const err: unknown = await res.json().catch(() => ({ error: res.statusText }))
    const message = (err as { error?: string } | null)?.error ?? res.statusText
    // Real DB/Strom outages are surfaced by the dedicated `/api/v1/status`
    // polling in `useConnectionCheck`/`ConnectionStatus` (which is why that
    // path — and `/api/v1/reconnect`, which manages the same toast — is
    // silent here). A 503 on any *other* path is a feature-gated response
    // (guest calling disabled, object storage unavailable, ...), not a
    // connection issue, so it gets the same non-persistent api-error toast as
    // any other failure, carrying the backend's real message.
    if (!quiet && !SILENT_PATHS.includes(path)) {
      const { useToastStore } = await import('../store/toast.store')
      const { upsertToastByTag } = useToastStore.getState()
      const { isInitialCheckDone } = await import('../hooks/useConnectionCheck')
      if (isInitialCheckDone()) {
        upsertToastByTag('api-error', message, 'error', { persistent: false })
      }
    }
    throw new ApiError(message, res.status, err)
  }
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

export type StreamType = 'srt' | 'efp' | 'whip' | 'test1' | 'test2' | 'html' | 'clip'

/**
 * Authenticated-HTML-source material, mirroring the accepted spec
 * (`open-live` `docs/specs/authenticated-html-sources.md`, backend PR #332).
 *
 * IMPORTANT contract notes — do not invent fields:
 *  - `header.value` is **write-only**: it is accepted on PATCH, encrypted at
 *    rest, and NEVER returned by the API. On read the backend echoes only
 *    `header.valueSet` (whether a value is stored).
 *  - `profile` material is server-issued and gated (Design C); its provisioning
 *    endpoint returns `501` in v1, so Studio does not drive it here.
 *
 * The live-cookie-forwarding design (issue #129's original sketch, "Design A")
 * was **rejected outright** by the spec — there is no `/session` endpoint and no
 * cookie is ever forwarded. See the header-credential (Design B) flow instead.
 */
export interface HtmlSourceAuth {
  mode: 'header' | 'profile'
  header?: {
    name: string
    /** Read-only echo: whether a credential value is stored. Value never returned. */
    valueSet?: boolean
  }
  profile?: {
    profileId: string
    status: 'unprovisioned' | 'provisioned' | 'expired'
    lastProvisionedAt?: string
  }
}

/** Write-only `auth` payload for PATCH — `header.value` accepted, never echoed back. */
export interface HtmlSourceAuthInput {
  mode: 'header' | 'profile'
  header?: {
    name: string
    /** Write-only: sent once, encrypted at rest server-side. Empty string clears it. */
    value?: string
  }
}

export interface ApiSource {
  id: string
  name: string
  address: string
  streamType: StreamType
  status: 'active' | 'inactive'
  liveCamera?: boolean
  latency?: number
  /** 0-based audio elementary-stream index (SRT/EFP only); absent means 0 (ADR-006). */
  audioStreamIndex?: number
  /**
   * Multi-track audio (open-live#681, OL-91): the 0-based audio streams this
   * source brings into a production, in strip order, one mixer channel each.
   * 1–8 entries, no repeats; several only for `srt`. Absent means one track,
   * `audioStreamIndex` (else 0). Never sent together with `audioStreamIndex`.
   */
  audioTracks?: number[]
  /** Optional strip label per `audioTracks` entry (same length, max 64 chars each). */
  audioTrackLabels?: string[]
  /** Derived SRT dial-in address (SRT/EFP sources, newer backends only). */
  connect?: SrtConnect
  /**
   * Id of the Gateway (open-live `GatewayDoc._id`) that registered this source,
   * if any. Present only on gateway-owned sources; the gateway recreates these
   * each heartbeat, so Studio locks Edit/Delete for them (open-live #263).
   */
  gatewayId?: string
  /**
   * Authenticated-HTML-source material (open-live #332). Present only on
   * `streamType: 'html'` sources that have been configured. `header.value` is
   * never present here — the API masks it to `header.valueSet`.
   */
  auth?: HtmlSourceAuth
  /** The last on-demand source check (open-live#738), read-only; absent = not checked since it was last live. */
  lastCheck?: SourceCheckSummary
}

export interface ProductionSourceAssignment {
  sourceId: string
  mixerInput: string
  /**
   * Present ⇒ this mixer input is a guest slot: a reserved return-feed input a
   * guest invite can target (open-live#381 item 1). Absent ⇒ an ordinary
   * source assignment. `synced` mirrors the backend's `ReturnFeedInput`
   * (`program-minus` default); v1 only ever sets `lowLatency: false`.
   */
  returnFeed?: { synced: 'program' | 'program-minus'; lowLatency?: boolean }
  /**
   * Record this input to its own files beside the program recording (OL-32,
   * open-live `docs/specs/iso-input-recording.md` §2.1). Absent = `off`; the
   * backend stores `off` as absent. Read at activation, so a change applies
   * from the next activation. Toggle it with `productionsApi.setSourceRecord`:
   * `POST .../sources` has replace semantics, so an assignment sent without
   * `record` turns recording off for that input.
   */
  record?: InputRecordMode
}

/** `ProductionSourceAssignment.record` values Studio sends (`passthrough` is reserved and refused in v1). */
export type InputRecordMode = 'off' | 'transcode'

/** Response of `PUT /api/v1/productions/:id/sources/:mixerInput/record` (OL-32 §2.3, `SourceRecordResult`). */
export interface SourceRecordResult {
  mixerInput: string
  sourceId: string
  record: InputRecordMode
  /** Always `next-activation` in v1: a running production keeps recording what it was activated with. */
  appliesFrom: 'next-activation'
  /** Whether the running activation records this input. `false` when the production is not live. */
  currentlyRecording: boolean
  /** `false` with `record: 'transcode'` means the next activation records nothing for this input (`input-recording-no-output`). */
  recordingOutputAssigned: boolean
  _rev: string
}

/** `reason` of a refused `record` setting (OL-32 `InputRecordingError`). */
export type InputRecordingErrorReason = 'record-mode-unsupported' | 'record-source-unsupported' | 'record-cap-reached'

/** One input the running activation records to its own files (`ProductionDoc.inputRecordings`, OL-32 §2.6). */
export interface InputRecordingState {
  /** Stored assignment key, never the compacted Strom pad. */
  mixerInput: string
  sourceId: string
  /** The multiviewer label at activation. */
  sourceName: string
  streamType: 'whip' | 'srt' | 'efp'
}

export interface ProductionGraphicAssignment {
  graphicId: string
  dskInput: string
}

/**
 * `recording` archives the programme to object storage while the production is
 * active (open-live #41, #534). Its storage target is `connectionId` (absent or
 * `"default"` = the instance's env storage).
 *
 * `tams` writes the production's chosen feeds to a TAMS gateway (OL-82/OL-83,
 * open-live `docs/specs/tams-storage-output.md` §3.2). Its
 * `connectionId` is a `kind: 'tams'` storage connection; which feeds go to it
 * is the production assignment's `feeds`.
 */
export type OutputType = 'mpegtssrt' | 'efpsrt' | 'whep' | 'rtmp' | 'recording' | 'tams'

/**
 * RTMP multi-destination platform presets (open-live epic #319, spec
 * `docs/specs/rtmp-multi-destination.md`, RESOLVED Decision 1). For the three
 * named presets the operator supplies ONLY a stream key — the backend resolves
 * the ingest URL from a static server-side table. `custom` carries an
 * operator-supplied `rtmp(s)://` ingest URL, scheme/SSRF-validated server-side.
 */
export type RtmpPlatform = 'youtube' | 'twitch' | 'facebook' | 'custom'

/**
 * Derived, never-persisted output health (open-live issue #255), computed on
 * read from the owning production's live flow state. An output of a running
 * production reads `healthy`, or `degraded` when one of its parts has an
 * `outputErrors` entry (open-live#701). Never present on a `tams` output.
 */
export type OutputStatus = 'healthy' | 'degraded' | 'down' | 'unknown'

/**
 * One output part (an output, the program recording, one input recording or
 * one TAMS flow) that reported a Strom PipelineError while the production
 * keeps running (open-live#701, spec output-failure-reporting.md §3.1).
 * One entry per `(outputId, mixerInput)` per activation. Read through
 * `parseOutputErrors` (src/lib/production-ended.ts), which skips malformed entries.
 */
export interface OutputError {
  /** The output's id; `'__whep__'` for the virtual WHEP output. */
  outputId: string
  outputType: OutputType
  /** The output's name at activation. */
  outputName: string
  /** `null` = the program feed; else the stored mixer input, e.g. `'video_in_3'`. */
  mixerInput: string | null
  /** The input's source; `null` for the program feed. */
  sourceId: string | null
  /** Multiview label at activation; `null` for the program feed. */
  sourceName: string | null
  /**
   * `'error'`: Strom reported a PipelineError from this part (it may have
   * recovered). `'stopped'`: reserved for the Eyevinn/strom#1423 follow-up, not
   * sent yet. An unknown value is read as `'error'`.
   */
  state: 'error' | 'stopped'
  /** First error for this part in this activation (ISO 8601 UTC). Stable: the notice identity. */
  firstAt: string
  /** Newest error for this part (ISO 8601 UTC). */
  lastAt: string
  /** PipelineErrors attributed to this part in this activation (>= 1). */
  count: number
  /** Newest error text, secrets scrubbed by the backend, at most 500 characters. */
  error: string
}

/**
 * RTMP destination material as RETURNED by the API. The stream key is NEVER
 * present here — it is write-only. On read the backend echoes only
 * `streamKeySet` (whether a key is stored), alongside the resolved `ingestUrl`
 * (key-free) and the `platform`. Do NOT add a `streamKey` field to this read
 * shape — that is the credential-to-browser anti-pattern of studio#10.
 */
export interface RtmpDestination {
  platform: RtmpPlatform
  /** Resolved ingest URL, WITHOUT the stream key. Preset URLs come from the backend table. */
  ingestUrl: string
  /** Read-only echo: whether a stream key is stored. The key itself is never returned. */
  streamKeySet: boolean
}

/**
 * Write-only RTMP payload for create/patch. `streamKey` is sent once (on
 * create, or to replace on patch) and never echoed back; an empty string clears
 * the stored key; omitting it leaves the stored key untouched. `ingestUrl` is
 * honoured only for `platform: 'custom'` — named presets resolve it server-side.
 */
export interface RtmpDestinationInput {
  platform: RtmpPlatform
  /** Write-only: sent on create/replace, encrypted at rest, never returned. `''` clears it. */
  streamKey?: string
  /** Custom platform only: the operator-supplied `rtmp(s)://` ingest URL. */
  ingestUrl?: string
}

/**
 * Read-only dial-in address the backend derives for an SRT source or output
 * (open-live `lib/srt-connect.ts`). For a relay address (`source: 'srt-relay'`)
 * `uri` is `srt://<relay public host:port>?streamid=<id>`, or null with a
 * `reason` while the relay's public address is unknown. Never carries the
 * passphrase.
 */
export interface SrtConnect {
  uri: string | null
  host: string | null
  port: number | null
  /** The SRT mode the outside party uses. */
  mode: 'caller' | 'listener'
  source: 'authored-host' | 'srt-public-host' | 'strom-host' | 'srt-relay' | 'unknown'
  /** Relay addresses only: the stream ID the outside party uses. */
  streamid?: string
  /** Relay addresses only: the relay's name, `default` when the address has no `@<relay>`. */
  relay?: string
  /** Present only when `uri` is null: why the backend cannot give the address. */
  reason?: SrtConnectReason
  /**
   * The mode this address needs cannot work on this Strom (server-info
   * `srt.modes`). Reported, never enforced: the address is stored and resolved.
   */
  warning?: SrtConnectWarning
}

/**
 * Why `SrtConnect.uri` is null. `srt-relay-not-configured`: Strom reports no
 * relay. `srt-relay-unknown`: Strom has no relay of the address's name.
 * `srt-relay-unreachable`: Strom could not be asked, so it is unknown.
 * Newer backends may add reasons; treat unknown ones as "not known".
 */
export type SrtConnectReason =
  | 'srt-host-not-configured'
  | 'srt-host-not-loopback-reachable'
  | 'strom-url-not-parseable'
  | 'srt-relay-not-configured'
  | 'srt-relay-unknown'
  | 'srt-relay-unreachable'
  | 'srt-relay-public-unknown'
  | (string & {})

/**
 * Why an SRT address may not work on this Strom (`SrtConnect.warning`).
 * `srt-port-outside-strom-ports`: a listener port outside Strom's `srt.ports`.
 */
export type SrtConnectWarning =
  | 'srt-listener-unsupported'
  | 'srt-rendezvous-unsupported'
  | 'srt-port-outside-strom-ports'
  | (string & {})

/**
 * 422 body for a relay address naming a relay Strom definitely does not have
 * (POST/PATCH of sources and outputs). `relays` lists the names Strom has.
 */
export interface SrtRelayErrorBody {
  error: string
  statusCode: number
  code: 'srt-relay-not-configured' | 'srt-relay-unknown'
  relays: string[]
}

export interface ApiOutput {
  id: string
  name: string
  outputType: OutputType
  url?: string
  /** Derived SRT dial-in address (SRT outputs only). */
  connect?: SrtConnect
  /** RTMP destination material (rtmp outputs only). Stream key masked to `streamKeySet`. */
  rtmp?: RtmpDestination
  /** Derived health, present on list/get responses (open-live #255). */
  status?: OutputStatus
  /**
   * Storage connection of a `recording` output (open-live #520). Absent or
   * `"default"` means the instance default storage. On a `tams` output it is
   * always present: the `kind: 'tams'` connection it writes to.
   */
  connectionId?: string
  /** `tams` only: the stored writing settings; an absent field is the instance default. */
  tams?: TamsOutputSettings
  /** `tams` only: the settings with every default filled in. */
  tamsEffective?: TamsEffectiveSettings
  /** `tams` only: the ADR-015 delay-behind-live budget for `tamsEffective.segmentMs`. */
  expectedDelayMs?: TamsDelayRange
  /** `tams` only, on a `PATCH` response: `next-activation` while a production using it is active. */
  appliesFrom?: TamsAppliesFrom
  createdAt: string
  updatedAt: string
}

/**
 * What a multi-feed output (`tams`) writes for one production (open-live
 * `docs/specs/tams-storage-output.md` §3.3). Source ids, not mixer inputs: a
 * ticked source stays ticked when it moves to another pad.
 */
export interface OutputFeeds {
  program: boolean
  /** Source ids (a `SourceDoc` id or a built-in id such as `Whip`). */
  sources: string[]
}

/**
 * The program flag of a `recording` output assignment (OL-86, open-live#673):
 * `program: false` records only the inputs set to `record`. Stored only when
 * false, so an assignment without `feeds` records program.
 */
export interface ProgramFeeds {
  program: boolean
}

export interface ProductionOutputAssignment {
  outputId: string
  /**
   * `OutputFeeds` on a `tams` assignment, always with the defaults filled in
   * (program on, no sources); `ProgramFeeds` on a `recording` one, absent =
   * program recorded. Absent on every other output type.
   */
  feeds?: OutputFeeds | ProgramFeeds
}


export interface ApiProduction {
  id: string
  name: string
  status: 'active' | 'inactive' | 'activating' | 'ended'
  sources: ProductionSourceAssignment[]
  graphicAssignments?: ProductionGraphicAssignment[]
  outputAssignments?: ProductionOutputAssignment[]
  whepOutputUrls?: Array<{ outputId: string; url: string }>
  stromFlowId?: string
  whepEndpoint?: string
  pgmWhepEndpoint?: string
  whipEndpoints?: Array<{ mixerInput: string; url: string }>
  values?: Record<string, string | number | boolean>
  airTime?: string
  deletionWarnings?: Array<{ type: 'source' | 'graphic' | 'output'; name: string }>
  autoDeactivated?: boolean
  subscriberCount?: number
  /** Unix ms timestamp when this production will be auto-deactivated due to idle. Set by backend watchdog. */
  idleExpiresAt?: number
  /** Negotiated input resolutions from Strom, indexed by mixer input position. Null = caps not yet negotiated. */
  inputResolutions?: Array<{ width: number; height: number } | null>
  /** Non-blocking problems detected at activation (e.g. recording with no audio). Cleared on the next activation. */
  activationWarnings?: ActivationWarning[]
  /** Outcome of the latest deactivate that had a recording to upload (open-live #534). */
  lastRecordingUpload?: RecordingUploadSummary
  /** Inputs the running activation records to their own files (OL-32). Set on activate, cleared on deactivate. */
  inputRecordings?: InputRecordingState[]
  /** Which Strom block records in the running activation (OL-32a). */
  recorderType?: 'liverecorder' | 'recorder'
  /**
   * Why the production reached `status: 'ended'` (open-live#255), e.g.
   * `'deactivated'`, `'idle'`, `'flow-lost'` or `'flow-error'` (open-live#697). Cleared on activate.
   */
  endedReason?: string
  /** Last media-pipeline error when `endedReason` is `'flow-error'` (open-live#697). */
  endedError?: string
  /**
   * Why the last activation failed, short and scrubbed (studio#394). Optional:
   * an older backend does not send it; `normalizeProduction` reads it with `readActivationError`.
   */
  activationError?: string
  /**
   * Output parts of the running activation that reported a pipeline error
   * (open-live#701). The backend sends it only while `active` and non-empty.
   */
  outputErrors?: OutputError[]
  /**
   * When the current run went on air (ISO 8601 UTC), set by the server
   * (open-live#748, spec ol-115-control-room.md §2.1). Present only while
   * `active`; absent on an older open-live, which then shows no duration.
   */
  startedAt?: string
  /**
   * The multiviewer's tile grid of the running activation (OL-121,
   * open-live#735). Absent while not active or not read yet; `null` when Strom
   * reports none (older Strom) or one that does not match the built mixer.
   * Malformed grids are normalised to `null`.
   */
  multiviewGrid?: MultiviewGrid | null
}

export interface ProductionConfig {
  _id: string
  name: string
  values: Record<string, string | number | boolean>
  createdAt: string
  updatedAt: string
}

type RawProduction = {
  _id: string
  name: string
  status: 'active' | 'inactive' | 'activating' | 'ended'
  sources: ProductionSourceAssignment[]
  graphicAssignments?: ProductionGraphicAssignment[]
  outputAssignments?: ProductionOutputAssignment[]
  whepOutputUrls?: Array<{ outputId: string; url: string }>
  stromFlowId?: string
  whepEndpoint?: string
  pgmWhepEndpoint?: string
  whipEndpoints?: Array<{ mixerInput: string; url: string }>
  values?: Record<string, string | number | boolean>
  airTime?: string
  deletionWarnings?: Array<{ type: 'source' | 'graphic' | 'output'; name: string }>
  autoDeactivated?: boolean
  subscriberCount?: number
  idleExpiresAt?: number
  inputResolutions?: Array<{ width: number; height: number } | null>
  activationWarnings?: ActivationWarning[]
  lastRecordingUpload?: RecordingUploadSummary
  inputRecordings?: InputRecordingState[]
  recorderType?: 'liverecorder' | 'recorder'
  endedReason?: string
  endedError?: string
  activationError?: unknown
  outputErrors?: unknown
  startedAt?: unknown
  multiviewGrid?: unknown
}

function normalizeProduction(d: RawProduction): ApiProduction {
  return {
    id: d._id,
    name: d.name,
    status: d.status,
    sources: d.sources ?? [],
    graphicAssignments: d.graphicAssignments ?? [],
    outputAssignments: d.outputAssignments ?? [],
    whepOutputUrls: d.whepOutputUrls,
    stromFlowId: d.stromFlowId,
    whepEndpoint: d.whepEndpoint,
    pgmWhepEndpoint: d.pgmWhepEndpoint,
    whipEndpoints: d.whipEndpoints,
    values: d.values,
    airTime: d.airTime,
    deletionWarnings: d.deletionWarnings,
    autoDeactivated: d.autoDeactivated,
    subscriberCount: d.subscriberCount,
    idleExpiresAt: d.idleExpiresAt,
    inputResolutions: d.inputResolutions,
    activationWarnings: d.activationWarnings,
    lastRecordingUpload: d.lastRecordingUpload,
    inputRecordings: d.inputRecordings,
    recorderType: d.recorderType,
    endedReason: typeof d.endedReason === 'string' ? d.endedReason : undefined,
    endedError: typeof d.endedError === 'string' ? d.endedError : undefined,
    activationError: readActivationError(d),
    outputErrors: parseOutputErrors(d) ?? undefined,
    startedAt: d.status === 'active' && typeof d.startedAt === 'string' && Number.isFinite(Date.parse(d.startedAt)) ? d.startedAt : undefined,
    multiviewGrid: d.multiviewGrid === undefined ? undefined : parseMultiviewGrid(d.multiviewGrid),
  }
}

export const productionsApi = {
  list: () =>
    request<RawProduction[]>('/api/v1/productions')
      .then((docs) => docs.map(normalizeProduction)),

  get: (id: string) =>
    request<RawProduction>(`/api/v1/productions/${encodeURIComponent(id)}`)
      .then(normalizeProduction),

  create: (body: { name: string }) =>
    request<RawProduction>('/api/v1/productions', {
      method: 'POST',
      body: JSON.stringify(body),
    }).then(normalizeProduction),

  update: (id: string, body: { name?: string; values?: Record<string, string | number | boolean>; airTime?: string | null }) =>
    request<RawProduction>(`/api/v1/productions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }).then(normalizeProduction),

  activate: (id: string) =>
    request<RawProduction>(`/api/v1/productions/${encodeURIComponent(id)}/activate`, { method: 'POST' })
      .then(normalizeProduction),

  deactivate: (id: string) =>
    request<RawProduction>(`/api/v1/productions/${encodeURIComponent(id)}/deactivate`, { method: 'POST' })
      .then(normalizeProduction),

  remove: (id: string) =>
    request<void>(`/api/v1/productions/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  assignSource: (id: string, body: ProductionSourceAssignment) =>
    request<ProductionSourceAssignment & { _rev: string }>(`/api/v1/productions/${encodeURIComponent(id)}/sources`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  /**
   * Sets or clears `record` on one assignment without touching the rest of it
   * (OL-32 §2.3). Quiet: the Record toggle shows refusals (400
   * `record-mode-unsupported` / `record-source-unsupported`, 409
   * `record-cap-reached`) inline.
   */
  setSourceRecord: (id: string, mixerInput: string, record: InputRecordMode) =>
    request<SourceRecordResult>(
      `/api/v1/productions/${encodeURIComponent(id)}/sources/${encodeURIComponent(mixerInput)}/record`,
      { method: 'PUT', body: JSON.stringify({ record }), quiet: true },
    ),

  unassignSource: (id: string, mixerInput: string) =>
    request<void>(`/api/v1/productions/${encodeURIComponent(id)}/sources/${encodeURIComponent(mixerInput)}`, { method: 'DELETE', silentStatuses: [404] }),

  assignGraphic: (id: string, body: ProductionGraphicAssignment) =>
    request<ProductionGraphicAssignment & { _rev: string }>(`/api/v1/productions/${encodeURIComponent(id)}/graphics`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  unassignGraphic: (id: string, dskInput: string) =>
    request<void>(`/api/v1/productions/${encodeURIComponent(id)}/graphics/${encodeURIComponent(dskInput)}`, { method: 'DELETE' }),

  /**
   * `quiet`: the production output slot shows the refusal inline (for example
   * the `409` "Only one TAMS output can be assigned to a production").
   */
  assignOutput: (id: string, outputId: string, opts?: { quiet?: boolean }) =>
    request<ProductionOutputAssignment & { _rev: string }>(`/api/v1/productions/${encodeURIComponent(id)}/outputs`, {
      method: 'POST',
      body: JSON.stringify({ outputId }),
      quiet: opts?.quiet,
    }),

  /**
   * Changes the feeds of a `tams` output assignment (OL-82 §3.3), or the
   * program flag of a `recording` one (`{ program }` only, OL-86); an omitted
   * field keeps its stored value. Read at activation. Quiet: the record
   * checkboxes show a failure inline.
   */
  setOutputFeeds: (id: string, outputId: string, feeds: Partial<OutputFeeds>) =>
    request<OutputFeedsResult>(
      `/api/v1/productions/${encodeURIComponent(id)}/outputs/${encodeURIComponent(outputId)}`,
      { method: 'PATCH', body: JSON.stringify({ feeds }), quiet: true },
    ),

  /** TAMS capture status of the production's `tams` output (OL-82 §3.4). Quiet: polled. */
  tamsStatus: (id: string) =>
    request<TamsStatusView>(`/api/v1/productions/${encodeURIComponent(id)}/tams-status`, { quiet: true }),

  unassignOutput: (id: string, outputId: string) =>
    request<void>(`/api/v1/productions/${encodeURIComponent(id)}/outputs/${encodeURIComponent(outputId)}`, { method: 'DELETE' }),
}

/** One audio elementary stream reported by `GET /api/v1/sources/:id/audio-streams`. */
export interface AudioStreamInfo {
  index: number
  codec?: string
  channels?: number
  language?: string
}

/**
 * The audio streams a source sent when it was last live (open-live#736, PR
 * #741), or that a `sending` source check read (#738). Re-saved only when the
 * list changes, so it may be stale if the feed changed since. Removed when the
 * source's address or stream type changes.
 */
export interface SavedAudioStreams {
  streams: AudioStreamInfo[]
  /** ISO-8601 time the list was read. */
  readAt: string
}

/** Response of `GET /api/v1/sources/:id/audio-streams` (open-live ADR-006 Decision 3). */
export type AudioStreamsResponse =
  | { selectedIndex: number; discovery: 'available'; streams: AudioStreamInfo[] }
  | {
    selectedIndex: number
    discovery: 'unavailable'
    reason?: 'no-live-flow' | 'strom-probe-unsupported'
    streams: null
    /** Present only when a list was saved from an earlier live read (open-live#736). */
    saved?: SavedAudioStreams
  }

// --------------- Source check (open-live#738, spec docs/specs/source-check.md) ---------------

/** First decoded video stream of a source check (`SourceCheckVideo`). */
export interface SourceCheckVideo {
  width: number
  height: number
  /** GStreamer fraction as in the caps (`"50/1"`, `"30000/1001"`); null when variable or not stated. */
  framerate: string | null
  interlaced: boolean
}

/** Why a check found the source `unreachable`. */
export type SourceCheckUnreachableReason =
  | 'no-connection' | 'no-media' | 'flow-failed' | 'strom-cannot-receive' | 'address-not-allowed' | 'passphrase-unreadable'

/** Why a check did not run (`busy`): so that no production is disturbed. */
export type SourceCheckBusyReason = 'live' | 'address-in-use' | 'checking' | 'check-limit' | 'production-starting'

/** How Strom reached the source during the check. */
export type SourceCheckMode = 'caller' | 'listener' | 'rendezvous' | 'relay'

interface SourceCheckBase {
  sourceId: string
  checkedAt: string
  durationMs: number
}

/** `200` answer of `POST /api/v1/sources/:id/check`, discriminated by `result` (`SourceCheckResult`). */
export type SourceCheckResult =
  | (SourceCheckBase & {
    result: 'sending'
    mode: SourceCheckMode
    /** null = the feed has no video (sound only). */
    video: SourceCheckVideo | null
    /** Same numbering as `GET .../audio-streams`; empty = no sound. */
    audioStreams: AudioStreamInfo[]
    cleanup: 'done' | 'pending'
  })
  | (SourceCheckBase & { result: 'waiting-for-connection'; mode: SourceCheckMode; cleanup: 'done' | 'pending' })
  | (SourceCheckBase & {
    result: 'unreachable'
    mode: SourceCheckMode
    reason: SourceCheckUnreachableReason
    /** Only for `flow-failed` and `strom-cannot-receive`. */
    detail?: string
    cleanup: 'done' | 'pending'
  })
  | (SourceCheckBase & { result: 'unsupported-type'; streamType: StreamType })
  | (SourceCheckBase & { result: 'busy'; reason: SourceCheckBusyReason; productionId?: string; otherSourceId?: string })

/**
 * What the source keeps of its last check (`Source.lastCheck`, read-only).
 * Written after `sending`, `waiting-for-connection` or `unreachable`; removed
 * when the address or stream type changes and when the source has been live
 * since. Studio lists a source under "Things to check" when it has one whose
 * `result` is not `sending` (spec §3).
 */
export interface SourceCheckSummary {
  result: 'sending' | 'waiting-for-connection' | 'unreachable'
  /** Only for `unreachable`. */
  reason?: SourceCheckUnreachableReason
  /** Only for `sending`; null = the feed has no video. */
  video?: SourceCheckVideo | null
  checkedAt: string
}

export const sourcesApi = {
  list: () =>
    request<ApiSource[]>('/api/v1/sources'),
  audioStreams: (id: string) =>
    request<AudioStreamsResponse>(`/api/v1/sources/${encodeURIComponent(id)}/audio-streams`),

  /**
   * Check a saved source that is not live (open-live#738): opens it for a few
   * seconds and answers within 15 s. Every outcome is a 200 with a `result`;
   * 404 (no such source), 429 (20 checks a minute) and 503 are errors. Quiet:
   * the Check button shows the answer, and a failure, inline.
   */
  check: (id: string) =>
    request<SourceCheckResult>(`/api/v1/sources/${encodeURIComponent(id)}/check`, { method: 'POST', body: '{}', quiet: true }),

  create: (body: Omit<ApiSource, 'id' | 'connect'>, opts?: { quiet?: boolean }) =>
    request<ApiSource>('/api/v1/sources', {
      method: 'POST',
      body: JSON.stringify(body),
      ...(opts?.quiet ? { quiet: true } : {}),
    }),

  /**
   * `auth` here is the write-only input shape (`HtmlSourceAuthInput`), not the
   * masked read shape on `ApiSource` — this lets a caller merge an interactive
   * credential into the same PATCH as `name`/`address`/`latency` in one round
   * trip (studio#154), matching the single non-strict `SourcePatch` surface on
   * `PATCH /api/v1/sources/:id`.
   */
  update: (id: string, body: Partial<Omit<ApiSource, 'id' | 'auth' | 'connect'>> & { auth?: HtmlSourceAuthInput }, opts?: { quiet?: boolean }) =>
    request<ApiSource>(`/api/v1/sources/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      ...(opts?.quiet ? { quiet: true } : {}),
    }),

  /**
   * Set/replace the authenticated-HTML-source `auth` object (Design B — header
   * credential). Hits the real `PATCH /api/v1/sources/:id` surface that backend
   * PR #332 extended. `header.value` is write-only; the response masks it to
   * `header.valueSet`. `409` if the source is in an active production.
   */
  updateAuth: (id: string, auth: HtmlSourceAuthInput) =>
    request<ApiSource>(`/api/v1/sources/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ auth }),
    }),

  /**
   * Rotate or clear the stored header credential (open-live #332,
   * `POST /api/v1/sources/:id/auth/rotate`). Send a new value, or an empty
   * string / no value to clear it. Mirrors the gateway-token rotate (ADR-001).
   */
  rotateAuth: (id: string, value?: string) =>
    request<ApiSource>(`/api/v1/sources/${encodeURIComponent(id)}/auth/rotate`, {
      method: 'POST',
      body: JSON.stringify(value !== undefined ? { value } : {}),
    }),

  remove: (id: string) =>
    request<void>(`/api/v1/sources/${encodeURIComponent(id)}`, { method: 'DELETE' }),
}

// --------------- Gateway types (open-live #263, OL-5/OL-6 Studio Gateways Phase 1) ---------------

/**
 * Gateway health, derived compute-on-read on the backend from the last heartbeat.
 * Matches the open-live `GatewayHealth` vocabulary exactly — there is deliberately
 * no `degraded` value.
 */
export type GatewayHealth = 'healthy' | 'down' | 'unknown'

/** Strom FlowState vocabulary reported per gateway input (open-live `GatewayInputFlowState`). */
export type GatewayInputFlowState = 'idle' | 'playing' | 'paused'

export interface GatewayUplink {
  bitrateKbps: number
  rtt_ms: number
  dropped: number
}

export interface GatewayInputStatus {
  inputId: string
  name: string
  flowState: GatewayInputFlowState
  /** References the Open Live source (`ApiSource.id`) this input registered, if any. */
  sourceId: string | null
  uplink: GatewayUplink | null
}

/**
 * A venue gateway box as returned by `GET /api/v1/gateways`. The snapshot fields
 * (`host`, `stromVersion`, `deviceCount`, `streamingCount`, `inputs`) reflect the
 * last heartbeat and are absent until the first heartbeat arrives.
 */
export interface ApiGateway {
  id: string
  name: string
  health: GatewayHealth
  lastSeenAt: string | null
  host?: string
  stromVersion?: string
  deviceCount?: number
  streamingCount?: number
  inputs?: GatewayInputStatus[]
  createdAt: string
  updatedAt: string
}

export const gatewaysApi = {
  list: () =>
    request<ApiGateway[]>('/api/v1/gateways'),

  get: (id: string) =>
    request<ApiGateway>(`/api/v1/gateways/${encodeURIComponent(id)}`),
}

// --------------- Macro types ---------------

export interface ApiMacroAction {
  type: 'CUT' | 'TRANSITION' | 'TAKE' | 'GRAPHIC_ON' | 'GRAPHIC_OFF' | 'DSK_TOGGLE'
  sourceId?: string
  transitionType?: string
  durationMs?: number
  overlayId?: string
  layer?: number
  visible?: boolean
}

export interface ApiMacro {
  id: string
  slot: number
  label: string
  color: string
  actions: ApiMacroAction[]
}

export interface ApiAudioElement {
  id: string
  blockId: string
  elementId: string
  label: string
  mixerInput: string | null
  /**
   * 0-based audio stream this channel carries (open-live#681): an `audioTracks`
   * entry, else the source's `audioStreamIndex` (or 0). `null` for `main` and
   * for a channel no source resolves to. Optional: older backends omit it.
   */
  track?: number | null
  /** Track part of `label` for a source with `audioTracks`; `null` otherwise. */
  trackLabel?: string | null
}

export const macrosApi = {
  list: (productionId: string) =>
    request<ApiMacro[]>(`/api/v1/productions/${encodeURIComponent(productionId)}/macros`),

  create: (productionId: string, body: Omit<ApiMacro, 'id'>) =>
    request<ApiMacro>(`/api/v1/productions/${encodeURIComponent(productionId)}/macros`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  update: (productionId: string, macroId: string, body: Partial<Omit<ApiMacro, 'id'>>) =>
    request<ApiMacro>(`/api/v1/productions/${encodeURIComponent(productionId)}/macros/${encodeURIComponent(macroId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  remove: (productionId: string, macroId: string) =>
    request<void>(`/api/v1/productions/${encodeURIComponent(productionId)}/macros/${encodeURIComponent(macroId)}`, { method: 'DELETE' }),
}

export const audioApi = {
  discoverElements: (productionId: string) =>
    request<ApiAudioElement[]>(`/api/v1/productions/${encodeURIComponent(productionId)}/audio`),

  getElement: (productionId: string, elementId: string) =>
    request<{ element_id: string; properties: Record<string, unknown> }>(
      `/api/v1/productions/${encodeURIComponent(productionId)}/audio/${encodeURIComponent(elementId)}`,
    ),

  /** Processing state for a channel ('chN') or 'main' — every valid stage, defaults overlaid (OL-25). */
  getProcessing: (productionId: string, elementId: string) =>
    request<{ element_id: string; processing: Record<string, unknown> }>(
      `/api/v1/productions/${encodeURIComponent(productionId)}/audio/${encodeURIComponent(elementId)}/processing`,
      { quiet: true },
    ),

  updateElement: (productionId: string, elementId: string, body: { property: string; value: unknown }) =>
    request<{ element_id: string; properties: Record<string, unknown> }>(
      `/api/v1/productions/${encodeURIComponent(productionId)}/audio/${encodeURIComponent(elementId)}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),
}

export const iceServersApi = {
  get: () =>
    request<{ iceServers: RTCIceServer[] }>('/api/v1/ice-servers'),
}

// --------------- Guest calling (epic open-live#208, studio#138, studio#163) ---
//
// Operator-facing surface of the guest-calling feature. Shapes are verified
// directly against the `Eyevinn/open-live` backend source (not just the spec):
// guest slots (open-live#381, PR#389 — `src/routes/productions.ts` `ReturnFeedInput`
// and `src/routes/guests.ts` `guestSlotAssignment`), the guest page + `muted` on
// `GUEST_STATE` (open-live#382, PR#388 — `src/routes/guests.ts` `sessionToApi` /
// `broadcastGuestState`), and invite tokens scoped to guest routes
// (open-live#380, PR#384). A guest slot is a `ProductionSourceAssignment`
// carrying `returnFeed` — invites must target one via `mixerInput`.

/**
 * Lifecycle state of a guest. Superset of the persisted `GuestSessionDoc.state`
 * (which omits `invited`) and the `GUEST_STATE` WS event's `state` (which adds
 * it). `previewing`/`on-air` are derived server-side from the vision mixer's
 * PVW/PGM contribution for the guest's mixer input.
 */
export type GuestState = 'invited' | 'joined' | 'previewing' | 'on-air' | 'left' | 'error'

/** Synced return-feed modes a crew member can switch a guest between (v1). */
export type ReturnMode = 'program' | 'program-minus'

export interface GuestInvite {
  id: string
  productionId: string
  label?: string
  /** Mixer input the guest will occupy; allocated on join when absent. */
  mixerInput?: string
  expiresAt: string
  createdAt?: string
  updatedAt?: string
  /**
   * Shareable join link. Returned on the create (201) response. The backend
   * stores only a token hash and cannot rebuild the link, so `GET` list
   * responses may omit it — render a copy affordance only when present.
   */
  joinUrl?: string
  /** Raw invite token — returned on create only, never echoed by `GET`. */
  token?: string
}

export interface GuestSession {
  id: string
  productionId: string
  inviteId: string
  mixerInput: string
  state: GuestState
  intercomLineId?: string
  /**
   * Mic-mute state reported by the guest page (open-live#382, issue #382).
   * The backend always projects this field (default `false`), so it is never
   * absent on a `GET .../guests` list entry.
   */
  muted: boolean
  createdAt?: string
  updatedAt?: string
}

export const guestsApi = {
  listInvites: (productionId: string) =>
    request<GuestInvite[]>(`/api/v1/productions/${encodeURIComponent(productionId)}/guests/invites`),

  /**
   * `mixerInput` must target a declared guest slot (a source assignment
   * carrying `returnFeed`, open-live#381 item 2) — the backend rejects a
   * create with no slot, or one that is not a guest slot on this production,
   * with a 400.
   */
  createInvite: (productionId: string, body: { label?: string; expiresInS?: number; mixerInput: string }) =>
    request<GuestInvite>(`/api/v1/productions/${encodeURIComponent(productionId)}/guests/invites`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  revokeInvite: (productionId: string, inviteId: string) =>
    request<void>(
      `/api/v1/productions/${encodeURIComponent(productionId)}/guests/invites/${encodeURIComponent(inviteId)}`,
      { method: 'DELETE', silentStatuses: [404] },
    ),

  listGuests: (productionId: string) =>
    request<GuestSession[]>(`/api/v1/productions/${encodeURIComponent(productionId)}/guests`),

  /** Kick a joined guest (removes their session; the WHIP source is torn down). */
  kickGuest: (productionId: string, guestId: string) =>
    request<void>(
      `/api/v1/productions/${encodeURIComponent(productionId)}/guests/${encodeURIComponent(guestId)}`,
      { method: 'DELETE', silentStatuses: [404] },
    ),
}

export interface ApiStatus {
  db: boolean
  strom: boolean
}

export const statusApi = {
  get: () => request<ApiStatus>('/api/v1/status'),
  reconnect: () => request<{ ok: boolean; db: boolean; strom: boolean }>('/api/v1/reconnect', { method: 'POST' }),
}

/** What the backend says about its Strom. Older backends report only `stromHost`. */
export interface ServerInfo {
  stromHost: string
  /**
   * SRT listener ports this instance reserved on the shared Strom; null unless
   * `srtPortState` is `reserved`. An explicit list, not a range: Strom's pool
   * can have holes, so these are not necessarily contiguous.
   */
  srtPorts?: number[] | null
  /** `pending` means no ports are held yet; `unsupported`/`disabled` mean any port goes. */
  srtPortState?: 'reserved' | 'pending' | 'unsupported' | 'disabled'
  /**
   * What SRT can do on this Strom (Strom `GET /api/capabilities`, cached by the
   * backend). Absent on older backends, which the studio reads as `unknown`.
   */
  srt?: SrtCapabilities
  /**
   * Input-recording limit (OL-89, open-live#677): `maxInputs` is the most
   * inputs one production may record to S3 (`record: 'transcode'`), 0-16,
   * default 8; 0 means input recording is turned off. Absent on older
   * backends, where the studio learns it from a `record-cap-reached` refusal.
   */
  recording?: { maxInputs: number }
}

/** One SRT relay Strom can use. `default` needs no `@` in an address. */
export interface SrtRelayEndpoint {
  name: string
  /** The relay's public host:port, as the outside party dials it. */
  public: string
}

/**
 * `server-info.srt`. `state`: `ok` when Strom answered the last check;
 * `unsupported` (an older Strom) and `unknown` (no answer yet) report every
 * mode and no relay; `unreachable` reports the last known values.
 */
export interface SrtCapabilities {
  state: 'ok' | 'unsupported' | 'unreachable' | 'unknown'
  modes: { listener: boolean; caller: boolean; rendezvous: boolean }
  /** `default` first; empty when no relay is configured or known. */
  relays: SrtRelayEndpoint[]
  inboundReachable: boolean | null
  /** Strom's STROM_PORTS spans; null for any port. Not the legacy `srtPorts`. */
  ports: Array<{ first: number; last: number }> | null
}

export const serverInfoApi = {
  get: () => request<ServerInfo>('/api/v1/server-info'),
}

export const productionConfigsApi = {
  list: () =>
    request<ProductionConfig[]>('/api/v1/production-configs'),

  create: (body: { name: string; values: Record<string, string | number | boolean> }) =>
    request<ProductionConfig>('/api/v1/production-configs', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  update: (id: string, body: { name?: string; values?: Record<string, string | number | boolean> }) =>
    request<ProductionConfig>(`/api/v1/production-configs/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  remove: (id: string) =>
    request<void>(`/api/v1/production-configs/${encodeURIComponent(id)}`, { method: 'DELETE' }),
}

export interface ApiGraphic {
  id: string
  name: string
  url: string
  createdAt: string
  updatedAt: string
}

export const graphicsApi = {
  list: () =>
    request<ApiGraphic[]>('/api/v1/graphics'),

  create: (body: { name: string; url: string }) =>
    request<ApiGraphic>('/api/v1/graphics', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  update: (id: string, body: { name?: string; url?: string }) =>
    request<ApiGraphic>(`/api/v1/graphics/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  remove: (id: string) =>
    request<void>(`/api/v1/graphics/${encodeURIComponent(id)}`, { method: 'DELETE' }),
}

/**
 * `POST /api/v1/outputs` body. `connectionId` is valid on a `recording` output
 * and required on a `tams` one; `tams` only on a `tams` output (an absent
 * field there is the instance default).
 */
export interface OutputCreateInput {
  name: string
  outputType: OutputType
  url?: string
  rtmp?: RtmpDestinationInput
  connectionId?: string
  tams?: TamsOutputSettings
}

/**
 * `PATCH /api/v1/outputs/:id` body. `connectionId` re-points a `recording` or
 * `tams` output. `tams`: an omitted field keeps, `null` returns it to the
 * instance default.
 */
export interface OutputPatchInput {
  name?: string
  url?: string
  rtmp?: RtmpDestinationInput
  connectionId?: string
  tams?: TamsOutputSettingsPatch
}

export const outputsApi = {
  list: () =>
    request<ApiOutput[]>('/api/v1/outputs'),

  // Quiet: the New/Edit Output dialogs show the backend message inline, so it
  // is not shown a second time as a toast (studio#216 item 18).
  create: (body: OutputCreateInput) =>
    request<ApiOutput>('/api/v1/outputs', {
      method: 'POST',
      body: JSON.stringify(body),
      quiet: true,
    }),

  update: (id: string, body: OutputPatchInput) =>
    request<ApiOutput>(`/api/v1/outputs/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      quiet: true,
    }),

  remove: (id: string) =>
    request<void>(`/api/v1/outputs/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  /**
   * Instance defaults, allowed ranges and Strom capability for a `tams` output
   * form (OL-82 §3.2). Quiet: the Outputs dialog falls back to no placeholders.
   */
  tamsDefaults: () =>
    request<TamsDefaultsView>('/api/v1/outputs/tams-defaults', { quiet: true }),

  /**
   * Set an RTMP output's stream key and nothing else (the PATCH keeps the
   * platform and ingest URL when `rtmp` carries only `streamKey`). Used after a
   * config restore (studio#266). 409 while the output is live.
   */
  setStreamKey: (id: string, streamKey: string) =>
    request<ApiOutput>(`/api/v1/outputs/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ rtmp: { streamKey } }),
      quiet: true,
    }),
}

// --------------- Storage connection types (open-live #520, OL-21) ---------------

/** Advisory role of a storage connection; Studio filters pickers by it. */
export type StorageConnectionRole = 'clip' | 'recording' | 'both'

/** Id of the synthetic, read-only env-derived connection. */
export const DEFAULT_STORAGE_CONNECTION_ID = 'default'

/** What a storage connection is (OL-82 §3.1). Immutable after create. */
export type StorageConnectionKind = 's3' | 'tams'

/**
 * An S3 storage connection as returned by `GET /api/v1/storage-connections`.
 * The secret key is write-only and NEVER returned; only `secretKeySet` is
 * echoed. The synthetic `default` entry carries `isDefault: true` and null
 * timestamps. `kind` is always `s3` in a response; it is optional here because
 * the backend reads an absent `kind` as `s3` too.
 */
export interface ApiS3StorageConnection {
  id: string
  kind?: 's3'
  name: string
  endpoint: string
  region: string
  useSsl: boolean
  defaultBucket?: string
  role: StorageConnectionRole
  accessKey: string
  secretKeySet: boolean
  isDefault?: boolean
  createdAt: string | null
  updatedAt: string | null
}

/** `osc`: open-live mints an OSC service access token; `static`: an optional bearer token. */
export type TamsAuthMode = 'osc' | 'static'

/**
 * A TAMS gateway storage connection (OL-82 §3.1). The token is write-only:
 * no response carries it, only `tokenSet`. Has no role, endpoint or bucket.
 */
export interface ApiTamsStorageConnection {
  id: string
  kind: 'tams'
  name: string
  /** Normalised gateway base URL (no trailing slash). Not secret. */
  gatewayUrl: string
  authMode: TamsAuthMode
  /**
   * No longer returned since open-live#672 (OL-84): the mode always follows
   * the gateway URL. Kept optional only for responses from an older backend.
   */
  modeOverridden?: boolean
  /** `osc` only. */
  oscServiceId?: string
  tokenSet: boolean
  /** Never set on a `tams` connection; present so `c.isDefault` reads on the union. */
  isDefault?: undefined
  createdAt: string | null
  updatedAt: string | null
}

/** Any storage connection, discriminated by `kind` (absent = `s3`). */
export type ApiStorageConnection = ApiS3StorageConnection | ApiTamsStorageConnection

/** True for an S3 connection (including the synthetic `default` and a kind-less one). */
export function isS3Connection(c: ApiStorageConnection): c is ApiS3StorageConnection {
  return c.kind !== 'tams'
}

export function isTamsConnection(c: ApiStorageConnection): c is ApiTamsStorageConnection {
  return c.kind === 'tams'
}

/** `POST` body of an S3 connection. `secretKey` is write-only: sent once, encrypted server-side. */
export interface StorageConnectionCreateInput {
  kind?: 's3'
  name: string
  endpoint: string
  accessKey: string
  secretKey: string
  region?: string
  useSsl?: boolean
  defaultBucket?: string
  role?: StorageConnectionRole
}

/** `PATCH` body of an S3 connection. Omitting `secretKey` keeps the stored secret. */
export type StorageConnectionPatchInput = Partial<StorageConnectionCreateInput>

/** `POST` body of a TAMS connection. `authMode` omitted = detected from the URL host by the backend. */
export interface TamsStorageCreateInput {
  kind: 'tams'
  name: string
  gatewayUrl: string
  authMode?: TamsAuthMode
  /** `osc` only. */
  oscServiceId?: string
  /** `static` only; write-only. */
  token?: string
}

/** `PATCH` body of a TAMS connection: any subset. `token: null` clears the stored token. */
export interface TamsStoragePatchInput {
  name?: string
  gatewayUrl?: string
  authMode?: TamsAuthMode
  oscServiceId?: string
  token?: string | null
}

/** Stage at which a TAMS `POST /:id/test` stopped. */
export type TamsTestStage = 'credential' | 'connect' | 'auth' | 'response'

/** TAMS `POST /:id/test` result (always HTTP 200). */
export type TamsConnectionTestResult =
  | { ok: true; stage: 'done'; latencyMs: number; gateway: { eventStreamMechanisms: string[] } }
  | { ok: false; stage: TamsTestStage; error: string }

/** Structured probe result of `POST /:id/test` (always HTTP 200). */
export interface StorageConnectionTestResult {
  checkedFrom: 'open-live'
  reachable: boolean
  auth: 'ok' | 'failed' | 'forbidden'
  bucket: 'found' | 'not-found' | 'unchecked'
  canList: boolean
  message: string
  note?: string
}

/**
 * `GET /:id/capacity` (open-live #613, spec §2.8a; always HTTP 200 except 404
 * for an unknown id). Free space comes from the MinIO admin API; any upstream
 * failure is a classified `unavailable` result. `estimatedMinutes` assumes
 * `referenceBitrateKbps` (the Enc PGM default).
 */
export type ApiStorageCapacity =
  | {
      status: 'available'
      totalBytes: number
      freeBytes: number
      scope: 'server' | 'bucket-quota'
      referenceBitrateKbps: number
      estimatedMinutes: number
      checkedAt: string
    }
  | {
      status: 'unavailable'
      reason: 'forbidden' | 'not-supported' | 'unreachable'
      checkedAt: string
    }

/** 409 body of `DELETE` while the connection is still referenced. */
export interface StorageConnectionReferences {
  sources: number
  outputs: number
  recordings: number
}

/** One object in a `GET /:id/objects` page. `name` is the last key segment. */
export interface StorageObject {
  key: string
  name: string
  size: number
  /** ISO timestamp from the object store; may be '' if the store omitted it. */
  lastModified: string
}

/** A sub-folder (common prefix, ending in `/`) in a `GET /:id/objects` page. */
export interface StorageFolder {
  prefix: string
}

/**
 * One delimiter-scoped level of a bucket (open-live spec §2.8). `cursor` is
 * opaque and absent on the last page.
 */
export interface StorageListPage {
  bucket: string
  prefix: string
  folders: StorageFolder[]
  objects: StorageObject[]
  cursor?: string
}

/** Query of `GET /:id/objects`. `bucket` is required when the connection has no `defaultBucket`. */
export interface StorageListQuery {
  prefix?: string
  cursor?: string
  bucket?: string
  maxKeys?: number
}

// All calls surface their errors inline in the Storage tab, so
// they are `quiet` (no global toast) and the message is shown exactly once.
export const storageConnectionsApi = {
  // Quiet: the Storage tab and the clip picker show a failed load inline.
  // `kind` filters server-side (the `default` entry counts as `s3`).
  list: (kind?: StorageConnectionKind) =>
    request<ApiStorageConnection[]>(
      kind ? `/api/v1/storage-connections?kind=${kind}` : '/api/v1/storage-connections',
      { quiet: true },
    ),

  get: (id: string) =>
    request<ApiStorageConnection>(`/api/v1/storage-connections/${encodeURIComponent(id)}`),

  create: (body: StorageConnectionCreateInput | TamsStorageCreateInput) =>
    request<ApiStorageConnection>('/api/v1/storage-connections', {
      method: 'POST',
      body: JSON.stringify(body),
      quiet: true,
    }),

  update: (id: string, body: StorageConnectionPatchInput | TamsStoragePatchInput) =>
    request<ApiStorageConnection>(`/api/v1/storage-connections/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      quiet: true,
    }),

  remove: (id: string) =>
    request<void>(`/api/v1/storage-connections/${encodeURIComponent(id)}`, { method: 'DELETE', quiet: true }),

  // Free space + recording-minutes estimate (studio#245). Quiet: each Storage
  // row shows its own capacity line, and a failed request is shown there.
  capacity: (id: string) =>
    request<ApiStorageCapacity>(`/api/v1/storage-connections/${encodeURIComponent(id)}/capacity`, { quiet: true }),

  test: (id: string, bucket?: string) =>
    request<StorageConnectionTestResult>(`/api/v1/storage-connections/${encodeURIComponent(id)}/test`, {
      method: 'POST',
      body: JSON.stringify({ from: 'open-live', ...(bucket ? { bucket } : {}) }),
      quiet: true,
    }),

  /** Probe of a TAMS connection: credential, then `GET <gatewayUrl>/service`. The body must be empty. */
  testTams: (id: string) =>
    request<TamsConnectionTestResult>(`/api/v1/storage-connections/${encodeURIComponent(id)}/test`, {
      method: 'POST',
      body: JSON.stringify({}),
      quiet: true,
    }),

  // Read-only listing for the bucket browser (studio#218). Quiet: the browser
  // modal shows the 403/404/502 message inline with a Retry.
  listObjects: (id: string, query: StorageListQuery) => {
    const params = new URLSearchParams()
    if (query.prefix) params.set('prefix', query.prefix)
    if (query.cursor) params.set('cursor', query.cursor)
    if (query.bucket) params.set('bucket', query.bucket)
    if (query.maxKeys !== undefined) params.set('maxKeys', String(query.maxKeys))
    const qs = params.toString()
    return request<StorageListPage>(
      `/api/v1/storage-connections/${encodeURIComponent(id)}/objects${qs ? `?${qs}` : ''}`,
      { quiet: true },
    )
  },
}

// --------------- Intercom connection (open-live #617/#618, OL-47; studio#254) ---------------
// Shapes mirror open-live `docs/specs/intercom-connection.md` §2. The manager
// API key and WHIP key are write-only: no response ever carries them, only
// `tokenSet` / `whipKeySet`.

/** Auth mode of the manager connection; decided by the backend, never by Studio. */
export type IntercomConnectionMode = 'osc' | 'direct'

/** Which configuration is in effect. */
export type IntercomConnectionSource = 'stored' | 'env' | 'none'

/** Where the OSC PAT used for the SAT exchange comes from (`osc` mode only). */
export type IntercomPatSource = 'OscAccessToken' | 'INTERCOM_MANAGER_TOKEN'

/** `GET /api/v1/intercom-connection` (and the `PUT` response). */
export interface ApiIntercomConnectionStatus {
  source: IntercomConnectionSource
  configured: boolean
  /** Normalised manager base URL (ends in `/api/v1`), or null. Not secret. */
  url: string | null
  mode: IntercomConnectionMode | null
  modeOverridden: boolean
  tokenSet: boolean
  whipKeySet: boolean
  patSource: IntercomPatSource | null
  oscPatSet: boolean
  /** Plain-language reason the connection is not usable, else null. */
  problem: string | null
  updatedAt: string | null
}

/**
 * `PUT` body. `mode` is an advanced override Studio does not send (the backend
 * infers it from the host). Omitting `apiKey`/`whipKey` keeps the stored one
 * for the same manager origin; `whipKey: null` clears it.
 */
export interface IntercomConnectionInput {
  url: string
  mode?: IntercomConnectionMode
  apiKey?: string
  whipKey?: string | null
}

/** `POST /test` body: unsaved values, or `{}` to test the connection in effect. */
export interface IntercomConnectionTestInput {
  url?: string
  mode?: IntercomConnectionMode
  apiKey?: string
  whipKey?: string
}

export type IntercomTestStatus =
  | 'ok'
  | 'unreachable'
  | 'auth-failed'
  | 'sat-exchange-failed'
  | 'missing-credential'
  | 'unexpected-response'
  | 'not-configured'

/**
 * Structured probe result of `POST /test` (HTTP 200 for any probe that ran).
 * `not-configured` carries only `ok`, `status`, `message` and `source`, so the
 * other fields are optional.
 */
export interface IntercomConnectionTestResult {
  ok: boolean
  status: IntercomTestStatus
  message: string
  httpStatus?: number
  mode?: IntercomConnectionMode
  patSource?: IntercomPatSource | null
  url?: string
  whipKey?: 'not-verifiable' | 'not-set' | 'not-used'
  source: 'unsaved' | IntercomConnectionSource
}

// All calls are `quiet`: the Setup Intercom tab shows every error inline once.
export const intercomConnectionApi = {
  get: () =>
    request<ApiIntercomConnectionStatus>('/api/v1/intercom-connection', { quiet: true }),

  set: (body: IntercomConnectionInput) =>
    request<ApiIntercomConnectionStatus>('/api/v1/intercom-connection', {
      method: 'PUT',
      body: JSON.stringify(body),
      quiet: true,
    }),

  clear: () =>
    request<void>('/api/v1/intercom-connection', { method: 'DELETE', quiet: true }),

  test: (body: IntercomConnectionTestInput) =>
    request<IntercomConnectionTestResult>('/api/v1/intercom-connection/test', {
      method: 'POST',
      body: JSON.stringify(body),
      quiet: true,
    }),
}

// ─── TAMS output and TAMS capture status (OL-82/OL-83) ───────────────────────
// Shapes mirror open-live `src/routes/outputs.ts` (`toTamsApi`,
// `GET /outputs/tams-defaults`), `src/routes/tams-status.ts` and
// `src/lib/tams-capture.ts` on main; spec `docs/specs/tams-storage-output.md`
// §3.2 to §3.4.

/** `OutputDoc.tams`: what is stored; an absent field is the instance default. */
export interface TamsOutputSettings {
  segmentMs?: number
  /** 0 = keep everything; else 30 to 2 592 000 s (rolling buffer). */
  retentionS?: number
}

/** `PATCH` form of {@link TamsOutputSettings}: `null` returns a field to the instance default. */
export type TamsOutputSettingsPatch = { [K in keyof TamsOutputSettings]?: TamsOutputSettings[K] | null }

/** {@link TamsOutputSettings} with every default filled in. */
export interface TamsEffectiveSettings {
  segmentMs: number
  retentionS: number
}

export interface TamsDelayRange {
  low: number
  high: number
}

export type TamsAppliesFrom = 'now' | 'next-activation'

/** Whether this Strom can capture to TAMS (`builtin.tams_output` with `tams_key`). */
export interface TamsCapability {
  state: 'ok' | 'missing' | 'unknown'
  reason?: string | null
}

/** `GET /api/v1/outputs/tams-defaults`. */
export interface TamsDefaultsView {
  defaults: {
    segmentMs: number
    retentionS: number
    /** At most this many sources are captured per production. */
    maxInputs: number
  }
  ranges: {
    segmentMs: [number, number]
    retentionS: [number, number]
  }
  capability: TamsCapability
}

/** `PATCH /api/v1/productions/:id/outputs/:outputId` response. */
export interface OutputFeedsResult {
  outputId: string
  /** The stored `tams` feeds, or the effective `{ program }` of a `recording` assignment. */
  feeds: OutputFeeds | ProgramFeeds
  appliesFrom: TamsAppliesFrom
}

/** `off` | `unavailable` (asked for, not built) | `capturing` (every flow writing) | `degraded`. */
export type TamsCaptureState = 'off' | 'unavailable' | 'capturing' | 'degraded'

/** Per captured flow. */
export type TamsCaptureFlowState = 'starting' | 'writing' | 'stalled' | 'error'

export interface TamsCaptureFlowStatus {
  role: 'pgm' | 'iso'
  /** Source id of an `iso` flow; null for `pgm`. */
  sourceId: string | null
  /** Pad an `iso` flow is captured through; null for `pgm`. */
  mixerInput: string | null
  tamsKey: string
  label: string
  tamsFlowId: string | null
  lastSegmentEnd: string | null
  lastSegmentAt: string | null
  state: TamsCaptureFlowState
  /** The newest `TamsError` text while `state` is `error`, else null. */
  lastError: string | null
}

/** `GET /api/v1/productions/:id/tams-status` (OL-82 §3.4). */
export interface TamsStatusView {
  /** Null (with `feeds` and `settings`) when no `tams` output is assigned. */
  outputId: string | null
  feeds: OutputFeeds | null
  settings: (TamsEffectiveSettings & { connectionId: string | null }) | null
  defaults: { segmentMs: number; retentionS: number; maxInputs: number }
  expectedDelayMs: TamsDelayRange
  capability: TamsCapability
  status: {
    state: TamsCaptureState
    reason: string | null
    segmentMs: number | null
    connectionId: string | null
    outputId: string | null
    flows: TamsCaptureFlowStatus[]
  }
}

// ─── Recordings (open-live #42, #534, #550; studio#220, #229) ─────────────────
// List, read and delete. Shapes mirror open-live `src/routes/recordings.ts` and
// `src/db/types.ts` (`RecordingDoc`, `RecordingUploadSummary`) on main — do not
// add fields the backend does not return.

/** Why a recording has no `playbackUrl` / `downloadUrl` (open-live #534). */
export type PlaybackUnavailableReason =
  | 'connection-missing'
  | 'connection-no-bucket'
  | 'storage-not-configured'
  | 'bucket-mismatch'
  | 'signing-failed'

/**
 * One recording as returned by `GET /api/v1/recordings[/:id]` and
 * `GET /api/v1/productions/:id/recordings`. `playbackUrl` and `downloadUrl` are
 * presigned on every read and expire after `RECORDING_PRESIGN_TTL_S`, so Studio
 * never reuses a listed URL for playback; when neither could be signed,
 * `playbackUnavailable` says why instead.
 */
export interface ApiRecording {
  id: string
  productionId: string
  outputId?: string
  /** Storage connection the file was written to; absent = the instance default. */
  connectionId?: string
  bucket: string
  key: string
  sizeBytes?: number
  /** Media duration from the MP4 header; absent when unreadable. */
  durationMs?: number
  startedAt: string
  endedAt?: string
  createdAt: string
  updatedAt: string
  playbackUrl?: string
  downloadUrl?: string
  playbackUnavailable?: PlaybackUnavailableReason
  /** The activation (Strom flow id) that recorded this part. Absent on older recordings. */
  activationId?: string
  /** Part number from the file name's `_%05d` suffix, from 0. */
  partIndex?: number
  /**
   * `RecordingKind`: program recording or one input's own recording (OL-32). Read absent as
   * `program`; other values may be added later and must be tolerated.
   */
  kind?: string
  /** Input recordings only: stored assignment key (e.g. `video_in_2`). */
  mixerInput?: string
  /** Input recordings only: the recorded source (`Whip` for a WHIP input). */
  sourceId?: string
  /** Input recordings only: the multiviewer label at activation (a snapshot). */
  sourceName?: string
  /** Input recordings only: the source's type at activation. */
  streamType?: 'whip' | 'srt' | 'efp'
  /** WHIP inputs only: guest sessions on this input that overlap the part. */
  guests?: Array<{ inviteId: string; label?: string; joinedAt: string; leftAt?: string }>
  /** The first of `guests` with a label. */
  guestLabel?: string
  recorderType?: 'liverecorder' | 'recorder'
  startedAtSource?: 'strom' | 'event' | 'chained' | 'filename'
}

export type RecordingKind = 'program' | 'input'

/** Exact-match filters of the recordings list endpoints (OL-32 §2.4), combined with AND. */
export interface RecordingListFilters {
  activationId?: string
  kind?: RecordingKind
  /** `^video_in_\d{1,2}$`; implies `kind=input`. */
  mixerInput?: string
  sourceId?: string
}

function recordingQuery(filters: RecordingListFilters | undefined): string {
  if (!filters) return ''
  const params = new URLSearchParams()
  if (filters.activationId) params.set('activationId', filters.activationId)
  if (filters.kind) params.set('kind', filters.kind)
  if (filters.mixerInput) params.set('mixerInput', filters.mixerInput)
  if (filters.sourceId) params.set('sourceId', filters.sourceId)
  const qs = params.toString()
  return qs ? `?${qs}` : ''
}

/**
 * `reason` of a failed `DELETE /api/v1/recordings/:id` (open-live #550). 409:
 * the storage target cannot be resolved (same names as `playbackUnavailable`);
 * 502: the object store refused (`storage-denied`) or failed the delete.
 */
export type RecordingDeleteReason =
  | 'connection-missing'
  | 'connection-no-bucket'
  | 'storage-not-configured'
  | 'bucket-mismatch'
  | 'storage-denied'
  | 'storage-failed'

/** Why a deactivate's recording upload uploaded nothing or stopped early (open-live #534). */
export type RecordingUploadReason =
  | 'no-storage-target'
  | 'connection-not-found'
  | 'connection-no-bucket'
  | 'auth-error'
  | 'upload-error'

/** `ProductionDoc.lastRecordingUpload`: outcome of the latest deactivate that had a recording. */
export interface RecordingUploadSummary {
  finishedAt: string
  outputId?: string
  connectionId?: string
  bucket?: string
  uploaded: number
  /** Files that failed; they stay on Strom for the next sweep. */
  failed: Array<{ file: string; error: string }>
  reason?: RecordingUploadReason
  message?: string
}

// Quiet: the Recordings tab and the player show every failure inline (with a
// Retry / Reload link), so the global toast would show it a second time.
export const recordingsApi = {
  list: (filters?: RecordingListFilters) =>
    request<ApiRecording[]>(`/api/v1/recordings${recordingQuery(filters)}`, { quiet: true }),

  listForProduction: (productionId: string, filters?: RecordingListFilters) =>
    request<ApiRecording[]>(
      `/api/v1/productions/${encodeURIComponent(productionId)}/recordings${recordingQuery(filters)}`,
      { quiet: true },
    ),

  /** Fetches one recording with freshly signed URLs. */
  get: (id: string) => request<ApiRecording>(`/api/v1/recordings/${encodeURIComponent(id)}`, { quiet: true }),

  /**
   * Deletes the stored object and the list entry (open-live #550). 204 on
   * success; on 404/409/502/503 it throws an `ApiError` whose `body.reason`
   * (409, 502) says why. The recording stays listed on every error.
   */
  delete: (id: string) =>
    request<void>(`/api/v1/recordings/${encodeURIComponent(id)}`, { method: 'DELETE', quiet: true }),
}

/**
 * Config file export (open-live#640, OL-78a). The body is the file itself;
 * see `@/lib/configFile`. `quiet`: the save dialogs show the error inline.
 */
export const configFileApi = {
  /** `query` from `sectionsQuery()`; 400 on an empty or unknown section list, 503 on a DB read failure. */
  exportIo: (query: string) =>
    request<ConfigFile>(`/api/v1/config/export?${query}`, { quiet: true }),

  /** 404 when the production does not exist, 503 on a DB read failure. */
  exportProduction: (productionId: string) =>
    request<ConfigFile>(`/api/v1/productions/${encodeURIComponent(productionId)}/config/export`, { quiet: true }),

  /**
   * Dry run of a restore (open-live#638, OL-78b). Changes nothing. 400 when the
   * file is not an Open Live config file or is from a newer schema version
   * (the message names both); 503 on a DB read failure.
   */
  planImport: (file: ConfigFile) =>
    request<ConfigImportPlan>('/api/v1/config/import/plan', { method: 'POST', body: JSON.stringify(file), quiet: true }),

  /**
   * Restore, all or nothing (open-live#639, OL-78c). 400/404/409/422/503:
   * nothing changed. 500: the rollback could not undo every write.
   */
  applyImport: (body: ConfigImportApplyRequest) =>
    request<ConfigImportApplyResult>('/api/v1/config/import/apply', { method: 'POST', body: JSON.stringify(body), quiet: true }),
}
