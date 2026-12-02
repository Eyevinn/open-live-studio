// ─── TAMS output, feeds and capture status (OL-83, studio#276) ──────────────
// Pure helpers behind the "TAMS (Replay capture)" output type in the Outputs
// tab, the Feeds choice on a production's TAMS output slot and the per-feed
// capture indicators, kept out of the components so they are unit-tested.
// Contract: open-live `docs/specs/tams-storage-output.md` §3.2 to §3.4 and
// §8.3 to §8.5; shapes from open-live `src/routes/outputs.ts`,
// `src/routes/productions.ts` and `src/routes/tams-status.ts` on main.
import {
  ApiError,
  isTamsConnection,
  type ApiOutput,
  type ApiStorageConnection,
  type ApiTamsStorageConnection,
  type OutputCreateInput,
  type OutputFeeds,
  type OutputPatchInput,
  type ProductionSourceAssignment,
  type TamsCaptureFlowState,
  type TamsCaptureFlowStatus,
  type TamsContainer,
  type TamsDefaultsView,
  type TamsDelayRange,
  type TamsOutputSettings,
  type TamsOutputSettingsPatch,
} from '@/lib/api'

/** Label of the output type in the Outputs tab (§8.3). */
export const TAMS_OUTPUT_LABEL = 'TAMS (Replay capture)'

/** Why a second TAMS output is refused before the call (§8.4). */
export const ONE_TAMS_PER_PRODUCTION = 'Only one TAMS output is used per production.'

/** Shown when `capability.state` is `missing` (§8.3). */
export const TAMS_CAPABILITY_MISSING =
  'This Strom cannot capture to TAMS yet (needs a release after v0.8.4).'

/** Settings and feeds are read at activation (§3.2, §3.3). */
export const TAMS_NEXT_ACTIVATION = 'Applies from the next activation'

/** The TAMS storage picker has nothing to offer (§8.3). */
export const NO_TAMS_STORAGE = 'No TAMS storage'

/** Help text next to the segment length (from the removed OL-81 capture panel). */
export const TAMS_SEGMENT_HELP =
  'Shorter segments make clips available sooner in Open Replay but write more objects to the gateway.'

/** Studio polls `GET .../tams-status` this often while a live production has a TAMS output (§3.4). */
export const TAMS_STATUS_POLL_MS = 5000

/** Backend ranges (open-live `tams-capture.ts`), used until `tams-defaults` answers. */
export const SEGMENT_MS_RANGE: readonly [number, number] = [200, 10_000]
export const RETENTION_S_RANGE: readonly [number, number] = [30, 2_592_000]
export const BITRATE_KBPS_RANGE: readonly [number, number] = [500, 50_000]

export const TAMS_CONTAINER_LABELS: Record<TamsContainer, string> = {
  mpegts: 'MPEG-TS',
  mp4: 'MP4',
}

export function isTamsOutput(o: Pick<ApiOutput, 'outputType'> | undefined): boolean {
  return o?.outputType === 'tams'
}

// ─── Expected replay delay (§3.2) ───────────────────────────────────────────

/**
 * Expected replay delay behind live for segment length `segmentMs` (ADR-015
 * latency budget, spec §3.2): `M = clamp(S + 400, 800, 3000)`,
 * `low = S + 100 + M`, `high = 2·S + 300 + M`. Mirrors open-live
 * `expectedDelayMs` so the form can update as the value is typed.
 */
export function expectedDelayMs(segmentMs: number): TamsDelayRange {
  const m = Math.min(Math.max(segmentMs + 400, 800), 3000)
  return { low: segmentMs + 100 + m, high: 2 * segmentMs + 300 + m }
}

/** "Expected replay delay ≈ 2.5 to 3.7 s". */
export function expectedDelayText(range: TamsDelayRange): string {
  return `Expected replay delay ≈ ${(range.low / 1000).toFixed(1)} to ${(range.high / 1000).toFixed(1)} s`
}

// ─── Output form (§8.3) ─────────────────────────────────────────────────────

/** How the rolling buffer is set: instance default, keep everything (`0`), or seconds. */
export type RetentionChoice = 'default' | 'all' | 'seconds'

/**
 * The TAMS fields of the New/Edit Output dialog. Numeric fields are strings:
 * an empty one is the instance default (omitted on create, `null` on patch).
 */
export interface TamsOutputForm {
  /** Empty = none chosen. */
  connectionId: string
  segmentMs: string
  retention: RetentionChoice
  /** Seconds, used while `retention` is `seconds`. */
  retentionS: string
  /** Empty = instance default. */
  container: TamsContainer | ''
  videoBitrateKbps: string
}

export const emptyTamsOutputForm: TamsOutputForm = {
  connectionId: '',
  segmentMs: '',
  retention: 'default',
  retentionS: '',
  container: '',
  videoBitrateKbps: '',
}

/** Seeds the edit form from the stored settings (`tams`, not `tamsEffective`), so a default stays a default. */
export function formFromTamsOutput(o: Pick<ApiOutput, 'connectionId' | 'tams'>): TamsOutputForm {
  const t = o.tams ?? {}
  return {
    connectionId: o.connectionId ?? '',
    segmentMs: t.segmentMs !== undefined ? String(t.segmentMs) : '',
    retention: t.retentionS === undefined ? 'default' : t.retentionS === 0 ? 'all' : 'seconds',
    retentionS: t.retentionS ? String(t.retentionS) : '',
    container: t.container ?? '',
    videoBitrateKbps: t.videoBitrateKbps !== undefined ? String(t.videoBitrateKbps) : '',
  }
}

/** Integer in `[min, max]` parsed from a form field, or null. */
function intInRange(raw: string, [min, max]: readonly [number, number]): number | null {
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const n = Number(trimmed)
  return n >= min && n <= max ? n : null
}

/**
 * The segment length the delay is shown for: the typed value, else the
 * instance default. Null while the typed value is out of range (or the
 * default is not known yet).
 */
export function segmentForDelay(form: Pick<TamsOutputForm, 'segmentMs'>, defaultSegmentMs: number | undefined): number | null {
  if (!form.segmentMs.trim()) return defaultSegmentMs ?? null
  return intInRange(form.segmentMs, SEGMENT_MS_RANGE)
}

/** Ranges from `tams-defaults`, else the backend's built-in ones. */
function rangesOf(defaults: TamsDefaultsView | null | undefined) {
  return {
    segmentMs: defaults?.ranges.segmentMs ?? SEGMENT_MS_RANGE,
    retentionS: defaults?.ranges.retentionS ?? RETENTION_S_RANGE,
    videoBitrateKbps: defaults?.ranges.videoBitrateKbps ?? BITRATE_KBPS_RANGE,
  }
}

/** Validates the TAMS fields for Save. Returns an error string or null. */
export function validateTamsOutputForm(form: TamsOutputForm, defaults?: TamsDefaultsView | null): string | null {
  const r = rangesOf(defaults)
  if (!form.connectionId) return 'Choose a TAMS storage connection'
  if (form.segmentMs.trim() && intInRange(form.segmentMs, r.segmentMs) === null) {
    return `Segment length must be a whole number of ms from ${r.segmentMs[0]} to ${r.segmentMs[1]}`
  }
  if (form.retention === 'seconds' && intInRange(form.retentionS, r.retentionS) === null) {
    return `Rolling buffer must be a whole number of seconds from ${r.retentionS[0]} to ${r.retentionS[1]}`
  }
  if (form.videoBitrateKbps.trim() && intInRange(form.videoBitrateKbps, r.videoBitrateKbps) === null) {
    return `Video bitrate must be a whole number of kbps from ${r.videoBitrateKbps[0]} to ${r.videoBitrateKbps[1]}`
  }
  return null
}

/** The settings the form holds; an empty field is absent (= instance default). Call on a valid form. */
function settingsOf(form: TamsOutputForm): TamsOutputSettings {
  const out: TamsOutputSettings = {}
  if (form.segmentMs.trim()) out.segmentMs = Number(form.segmentMs.trim())
  if (form.retention === 'all') out.retentionS = 0
  else if (form.retention === 'seconds') out.retentionS = Number(form.retentionS.trim())
  if (form.container) out.container = form.container
  if (form.videoBitrateKbps.trim()) out.videoBitrateKbps = Number(form.videoBitrateKbps.trim())
  return out
}

/** `POST` body for a new TAMS output: empty fields are omitted (§8.3). */
export function tamsCreateInput(name: string, form: TamsOutputForm): OutputCreateInput {
  const tams = settingsOf(form)
  return {
    name: name.trim(),
    outputType: 'tams',
    connectionId: form.connectionId,
    ...(Object.keys(tams).length > 0 ? { tams } : {}),
  }
}

/**
 * `PATCH` body for an edited TAMS output with only what changed. A field
 * emptied by the operator is sent as `null` (back to the instance default,
 * §8.3); an unchanged one is not sent.
 */
export function tamsPatchInput(
  name: string,
  original: Pick<ApiOutput, 'name' | 'connectionId' | 'tams'>,
  form: TamsOutputForm,
): OutputPatchInput {
  const patch: OutputPatchInput = {}
  const trimmed = name.trim()
  if (trimmed !== original.name) patch.name = trimmed
  if (form.connectionId && form.connectionId !== original.connectionId) patch.connectionId = form.connectionId
  const next = settingsOf(form)
  const stored = original.tams ?? {}
  const tams: TamsOutputSettingsPatch = {}
  for (const key of ['segmentMs', 'retentionS', 'container', 'videoBitrateKbps'] as const) {
    if (next[key] === stored[key]) continue
    ;(tams as Record<string, unknown>)[key] = next[key] ?? null
  }
  if (Object.keys(tams).length > 0) patch.tams = tams
  return patch
}

/** The connections the TAMS storage picker offers: `kind: 'tams'` only. */
export function tamsPickerConnections(all: ApiStorageConnection[]): ApiTamsStorageConnection[] {
  return all.filter(isTamsConnection)
}

/** Storage shown on a TAMS output row: the connection name, or the dangling id. */
export function tamsStorageLabel(connectionId: string | undefined, all: ApiStorageConnection[]): string {
  if (!connectionId) return '(none)'
  return all.find((c) => c.id === connectionId)?.name ?? `Unknown connection (${connectionId})`
}

/** One-line summary of a TAMS output's effective settings for its row. */
export function tamsSettingsSummary(o: Pick<ApiOutput, 'tamsEffective'>): string | null {
  const e = o.tamsEffective
  if (!e) return null
  const buffer = e.retentionS === 0 ? 'keep all' : `buffer ${e.retentionS} s`
  return `${e.segmentMs} ms segments · ${buffer} · ${TAMS_CONTAINER_LABELS[e.container]} · ${e.videoBitrateKbps} kbps`
}

// ─── Production output slot (§8.4) ─────────────────────────────────────────

/**
 * Reason a production slot may not hold `candidateId` because of the one-TAMS
 * rule, or null. Mirrors `recordingSlotConflict`.
 */
export function tamsSlotConflict(
  slotIds: string[],
  slotIndex: number,
  candidateId: string,
  outputs: ApiOutput[],
): string | null {
  const candidate = outputs.find((o) => o.id === candidateId)
  if (!isTamsOutput(candidate)) return null
  const other = slotIds
    .map((id, i) => (i === slotIndex ? undefined : outputs.find((o) => o.id === id)))
    .find((o) => isTamsOutput(o))
  return other ? `${ONE_TAMS_PER_PRODUCTION} "${other.name}" is already assigned.` : null
}

/** The server's message for a refused assignment (for example the one-TAMS `409`). */
export function assignErrorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message
  return err instanceof Error ? err.message : 'Could not assign the output'
}

// ─── Feeds (§8.4) ───────────────────────────────────────────────────────────

/** One source checkbox of the Feeds choice. */
export interface FeedSourceOption {
  sourceId: string
  /** "Camera 2 (input 3)", or "Camera 2 (inputs 1, 3)" for a source on several pads. */
  label: string
  /** Shown for a source on several pads: only the lowest one is captured. */
  note: string | null
}

function padIndex(mixerInput: string): number {
  return parseInt(/(\d+)$/.exec(mixerInput)?.[1] ?? '0', 10)
}

/**
 * One option per **distinct** assigned source id, in the order of its lowest
 * pad (§8.4). `nameOf` gives the source's display name; `padLabel` the pad's
 * (default "input N", 1-based like the source slots).
 */
export function feedSourceOptions(
  assignments: readonly ProductionSourceAssignment[],
  nameOf: (sourceId: string) => string,
  padLabel: (mixerInput: string) => string = (p) => `input ${padIndex(p) + 1}`,
): FeedSourceOption[] {
  const pads = new Map<string, string[]>()
  for (const a of [...assignments].sort((x, y) => padIndex(x.mixerInput) - padIndex(y.mixerInput))) {
    if (!a.sourceId) continue
    const list = pads.get(a.sourceId) ?? []
    list.push(a.mixerInput)
    pads.set(a.sourceId, list)
  }
  return [...pads.entries()].map(([sourceId, list]) => {
    const labels = list.map(padLabel)
    const several = list.length > 1
    const where = several ? `inputs ${labels.map((l) => l.replace(/^input /, '')).join(', ')}` : labels[0]
    return {
      sourceId,
      label: `${nameOf(sourceId)} (${where})`,
      note: several ? 'lowest input is captured' : null,
    }
  })
}

/** `feeds.sources` with `sourceId` ticked or unticked; order kept, no duplicates. */
export function toggleFeedSource(sources: readonly string[], sourceId: string, checked: boolean): string[] {
  const without = sources.filter((id) => id !== sourceId)
  return checked ? [...without, sourceId] : without
}

/** "At most N sources are captured per production" (§8.4). */
export function maxInputsNote(maxInputs: number): string {
  return `At most ${maxInputs} sources are captured per production`
}

/**
 * True when the checkbox for `sourceId` is disabled by the `maxInputs` cap:
 * the cap is reached and this source is not one of the ticked ones.
 */
export function feedSourceCapped(feeds: OutputFeeds, sourceId: string, maxInputs: number | undefined): boolean {
  if (maxInputs === undefined) return false
  return !feeds.sources.includes(sourceId) && feeds.sources.length >= maxInputs
}

// ─── Per-feed status (§8.5) ─────────────────────────────────────────────────

/** A feed: the program, or one source id. */
export type FeedKey = { role: 'pgm' } | { role: 'iso'; sourceId: string }

/** The captured flow of a feed: `pgm` by role, a source by `role: 'iso'` and `sourceId`. */
export function flowForFeed(flows: readonly TamsCaptureFlowStatus[] | undefined, feed: FeedKey): TamsCaptureFlowStatus | undefined {
  if (feed.role === 'pgm') return flows?.find((f) => f.role === 'pgm')
  return flows?.find((f) => f.role === 'iso' && f.sourceId === feed.sourceId)
}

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

// ─── Open Replay tags (ADR-015 A12 / A14) ───────────────────────────────────

/**
 * The tags that select a production's captured sources in Open Replay. Tag
 * names have no dot (A14). Both are needed (A12): the program flow carries the
 * production tag too, with `openlive-role=pgm`.
 */
export function captureTags(productionId: string): { production: string; role: string } {
  return { production: `openlive-production=${productionId}`, role: 'openlive-role=iso' }
}
