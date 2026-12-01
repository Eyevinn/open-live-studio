// ─── Replay capture to TAMS (studio#272, OL-81 ticket 6) ─────────────────────
// Pure helpers behind the production "Replay capture (TAMS)" panel, the
// per-source Replay toggle and the live per-flow indicators, kept out of the
// components so they are unit-testable. Contract: open-live
// `docs/openapi.yaml` (`TamsCaptureView`, `TamsCaptureSettingsInput`,
// `SourceCaptureResult`) and spec `docs/specs/tams-capture.md` §3.2-§3.4,
// §4.3, §4.5 and §8.2-§8.3.
import {
  ApiError,
  type ProductionSourceAssignment,
  type TamsCaptureContainer,
  type TamsCaptureFlowState,
  type TamsCaptureFlowStatus,
  type TamsCaptureSettings,
  type TamsCaptureSettingsInput,
  type TamsCaptureState,
  type TamsCaptureView,
} from '@/lib/api'

/** Studio polls `GET .../tams-capture` this often while the panel is open on a live production (§3.4). */
export const TAMS_CAPTURE_POLL_MS = 5000

export const SEGMENT_MS_MIN = 200
export const SEGMENT_MS_MAX = 10_000
export const RETENTION_S_MIN = 30
export const RETENTION_S_MAX = 2_592_000
export const BITRATE_KBPS_MIN = 500
export const BITRATE_KBPS_MAX = 50_000

/** Shown when `capability.state` is `missing` (§8.2). */
export const TAMS_CAPABILITY_MISSING =
  'This Strom cannot capture to TAMS yet (needs a release after v0.8.4).'

/** Settings and per-source flags are read at activation. */
export const TAMS_CAPTURE_NEXT_ACTIVATION = 'Applies from the next activation.'

/** A source flagged for capture while the production's capture is off. */
export const CAPTURE_DISABLED_NOTE =
  'Replay capture is off for this production; turn it on under “Replay capture (TAMS)”.'

export const TAMS_CONTAINER_LABELS: Record<TamsCaptureContainer, string> = {
  mpegts: 'MPEG-TS',
  mp4: 'MP4',
}

export const TAMS_CAPTURE_STATE_LABELS: Record<TamsCaptureState, string> = {
  off: 'Off',
  unavailable: 'Unavailable',
  capturing: 'Capturing',
  degraded: 'Degraded',
}

// ─── Capture tags (ADR-015 A12 / A14, spec §4.5) ─────────────────────────────

/** Tag names have no dot (A14): the gateway reads a dot in `tag.<name>` as a field path. */
export const TAMS_TAG_PRODUCTION = 'openlive-production'
export const TAMS_TAG_ROLE = 'openlive-role'

/**
 * The tags that select a production's captured sources in Open Replay. Both
 * are needed (A12): the program flow carries the production tag too, with
 * `openlive-role=pgm`.
 */
export function captureTags(productionId: string): { production: string; role: string } {
  return {
    production: `${TAMS_TAG_PRODUCTION}=${productionId}`,
    role: `${TAMS_TAG_ROLE}=iso`,
  }
}

// ─── Settings form ───────────────────────────────────────────────────────────

/** Numeric fields are strings so a cleared field means "back to the instance default". */
export interface TamsCaptureForm {
  enabled: boolean
  /** Empty = none chosen. */
  connectionId: string
  program: boolean
  /** Empty = instance default. */
  segmentMs: string
  /** Off = `retentionS: 0` (keep everything). */
  rollingBuffer: boolean
  /** Seconds, used while `rollingBuffer` is on. */
  retentionS: string
  container: TamsCaptureContainer
  /** Empty = instance default. */
  videoBitrateKbps: string
}

/** Seeds the form from the effective settings of a `GET`/`PUT` response. */
export function formFromTamsCapture(settings: TamsCaptureSettings): TamsCaptureForm {
  return {
    enabled: settings.enabled,
    connectionId: settings.connectionId ?? '',
    program: settings.program,
    segmentMs: String(settings.segmentMs),
    rollingBuffer: settings.retentionS > 0,
    retentionS: settings.retentionS > 0 ? String(settings.retentionS) : '',
    container: settings.container,
    videoBitrateKbps: String(settings.videoBitrateKbps),
  }
}

/** Integer in `[min, max]` parsed from a form field, or null. */
function intInRange(raw: string, min: number, max: number): number | null {
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const n = Number(trimmed)
  return n >= min && n <= max ? n : null
}

/** Validates the form for Save. Returns an error string or null. */
export function validateTamsCaptureForm(form: TamsCaptureForm): string | null {
  if (form.enabled && !form.connectionId) return 'Choose a TAMS connection to turn replay capture on'
  if (form.segmentMs.trim() && intInRange(form.segmentMs, SEGMENT_MS_MIN, SEGMENT_MS_MAX) === null) {
    return `Segment length must be a whole number of ms from ${SEGMENT_MS_MIN} to ${SEGMENT_MS_MAX}`
  }
  if (form.rollingBuffer && intInRange(form.retentionS, RETENTION_S_MIN, RETENTION_S_MAX) === null) {
    return `Rolling buffer must be a whole number of seconds from ${RETENTION_S_MIN} to ${RETENTION_S_MAX} (30 days)`
  }
  if (form.videoBitrateKbps.trim() && intInRange(form.videoBitrateKbps, BITRATE_KBPS_MIN, BITRATE_KBPS_MAX) === null) {
    return `Capture bitrate must be a whole number of kbps from ${BITRATE_KBPS_MIN} to ${BITRATE_KBPS_MAX}`
  }
  return null
}

/**
 * Builds the `PUT` body with `enabled` and only the fields that changed from
 * `current` (the effective settings), so an untouched default is not pinned.
 * A cleared numeric field is sent as `null` (back to the instance default).
 * Call only on a form that passed {@link validateTamsCaptureForm}.
 */
export function buildTamsCaptureInput(form: TamsCaptureForm, current: TamsCaptureSettings): TamsCaptureSettingsInput {
  const body: TamsCaptureSettingsInput = { enabled: form.enabled }
  const connectionId = form.connectionId || null
  if (connectionId !== current.connectionId) body.connectionId = connectionId
  if (form.program !== current.program) body.program = form.program
  if (form.container !== current.container) body.container = form.container

  const numeric = (raw: string, stored: number): number | null | undefined => {
    const trimmed = raw.trim()
    if (!trimmed) return null
    const n = Number(trimmed)
    return n === stored ? undefined : n
  }
  const segmentMs = numeric(form.segmentMs, current.segmentMs)
  if (segmentMs !== undefined) body.segmentMs = segmentMs
  const bitrate = numeric(form.videoBitrateKbps, current.videoBitrateKbps)
  if (bitrate !== undefined) body.videoBitrateKbps = bitrate

  const retentionS = form.rollingBuffer ? Number(form.retentionS.trim()) : 0
  if (retentionS !== current.retentionS) body.retentionS = retentionS
  return body
}

/** Expected replay delay behind live for segment length `segmentMs` (ADR-015 latency budget, §3.2). */
export function expectedDelayMs(segmentMs: number): { low: number; high: number } {
  const m = Math.min(Math.max(segmentMs + 400, 800), 3000)
  return { low: segmentMs + 100 + m, high: 2 * segmentMs + 300 + m }
}

/**
 * "Expected replay delay ≈ 2.5 to 3.7 s" for the segment length in the form:
 * the backend's `expectedDelayMs` while the form shows the saved value, else
 * the same budget computed for the typed (or default) value. Null while the
 * typed value is invalid.
 */
export function expectedDelayText(form: TamsCaptureForm, view: TamsCaptureView): string | null {
  const typed = form.segmentMs.trim()
  const segmentMs = typed ? intInRange(typed, SEGMENT_MS_MIN, SEGMENT_MS_MAX) : (view.defaults.segmentMs ?? null)
  if (segmentMs === null) return null
  const fromServer = segmentMs === view.settings.segmentMs
    && typeof view.expectedDelayMs.low === 'number' && typeof view.expectedDelayMs.high === 'number'
  const { low, high } = fromServer
    ? { low: view.expectedDelayMs.low as number, high: view.expectedDelayMs.high as number }
    : expectedDelayMs(segmentMs)
  return `Expected replay delay ≈ ${(low / 1000).toFixed(1)} to ${(high / 1000).toFixed(1)} s`
}

// ─── Live per-flow indicators (§8.3) ─────────────────────────────────────────

export type FlowIndicatorTone = 'green' | 'amber' | 'red'

const FLOW_STATE_LABELS: Record<TamsCaptureFlowState, string> = {
  writing: 'Writing',
  starting: 'Starting',
  stalled: 'Stalled',
  error: 'Error',
}

/** Green writing, amber starting/stalled, red error (tooltip: `lastError`). */
export function flowIndicator(flow: TamsCaptureFlowStatus): { tone: FlowIndicatorTone; label: string; title: string } {
  const tone: FlowIndicatorTone = flow.state === 'writing' ? 'green' : flow.state === 'error' ? 'red' : 'amber'
  const label = FLOW_STATE_LABELS[flow.state]
  const title = flow.state === 'error' && flow.lastError ? `Replay capture error: ${flow.lastError}` : `Replay capture: ${label.toLowerCase()}`
  return { tone, label, title }
}

/** The program flow, if one is captured. */
export function pgmFlow(flows: readonly TamsCaptureFlowStatus[] | undefined): TamsCaptureFlowStatus | undefined {
  return flows?.find((f) => f.role === 'pgm')
}

/** The input flow captured through stored pad `mixerInput`, if any. */
export function inputFlow(flows: readonly TamsCaptureFlowStatus[] | undefined, mixerInput: string): TamsCaptureFlowStatus | undefined {
  return flows?.find((f) => f.role === 'iso' && f.mixerInput === mixerInput)
}

// ─── Per-source flag (§3.3, §4.3) ────────────────────────────────────────────

function padIndex(mixerInput: string): number {
  return parseInt(/(\d+)$/.exec(mixerInput)?.[1] ?? '0', 10)
}

/**
 * The stored pad that captures the source on `mixerInput` after
 * de-duplication (§4.3: one flow per source, lowest flagged stored pad wins),
 * mirroring the backend's `capturedVia`. Null when that pad is not flagged.
 */
export function capturedVia(sources: readonly ProductionSourceAssignment[], mixerInput: string): string | null {
  const own = sources.find((s) => s.mixerInput === mixerInput)
  if (!own?.capture) return null
  const flagged = sources
    .filter((s) => s.capture && s.sourceId === own.sourceId)
    .sort((a, b) => padIndex(a.mixerInput) - padIndex(b.mixerInput))
  return flagged[0]?.mixerInput ?? mixerInput
}

/** "captured via video_in_N" when another pad captures this source (§8.3), else null. */
export function capturedViaNote(via: string | null, mixerInput: string): string | null {
  return via && via !== mixerInput ? `captured via ${via}` : null
}

/** Inline message for a failed `PUT .../sources/:mixerInput/capture`. */
export function sourceCaptureErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 404) return 'This input is no longer assigned. Reopen the production options.'
    return `Could not save Replay: ${err.message}`
  }
  return 'Could not save Replay: request failed.'
}
