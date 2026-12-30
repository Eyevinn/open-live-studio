/**
 * Production stopped on a failure (studio#294, backend open-live#697 / #696).
 *
 * The backend ends a production with `endedReason: 'flow-error'` when its
 * Strom flow stops on its own, and with `'flow-lost'` when Strom no longer has
 * the flow. `PRODUCTION_DEACTIVATED` carries `{ endedReason, error? }`, and
 * `GET /productions/:id` returns `status: 'ended'`, `endedReason` and
 * `endedError`; `flow-lost` has no error text. Every field is optional so the
 * Studio keeps working against a backend that does not send them yet.
 */
import type { Production, ProductionStatus } from '@/store/productions.store'
import type { OutputError, OutputType } from '@/lib/api'

/** `endedReason` the backend sets when the media pipeline stopped on an error. */
export const FLOW_ERROR_REASON = 'flow-error'
/** `endedReason` the backend sets when the mixer no longer has the flow. */
export const FLOW_LOST_REASON = 'flow-lost'

export const FLOW_ERROR_TITLE = 'Production stopped on an error'
export const FLOW_ERROR_MESSAGE =
  'The media pipeline stopped because of an error. Program output and recording have stopped. Restart the production to go back on air.'
export const FLOW_LOST_TITLE = 'Production stopped: mixer setup lost'
export const FLOW_LOST_MESSAGE =
  'The mixer no longer has the setup for this production. Program output and recording have stopped. Restart the production to go back on air.'

function isFailureReason(reason: string | undefined): boolean {
  return reason === FLOW_ERROR_REASON || reason === FLOW_LOST_REASON
}

/**
 * Why the production was deactivated out from under this client:
 * `'idle'` = idle-timeout auto-deactivation, `'error'` = the production
 * stopped on a failure, `'external'` = deactivated by another user / other cause.
 */
export type DeactivationKind = 'idle' | 'external' | 'error'

export interface ProductionDeactivation {
  kind: DeactivationKind
  /** `endedReason` as sent, when it is a string. */
  endedReason?: string
  /** Error detail; only set for `kind: 'error'`. */
  error?: string
}

/** Reads a `PRODUCTION_DEACTIVATED` frame. Never throws on unknown fields. */
export function parseProductionDeactivated(msg: Record<string, unknown>): ProductionDeactivation {
  const reasonField = msg['endedReason'] ?? msg['reason']
  const endedReason = typeof reasonField === 'string' && reasonField !== '' ? reasonField : undefined
  if (isFailureReason(endedReason)) {
    const error = typeof msg['error'] === 'string' && msg['error'].trim() !== '' ? msg['error'] : undefined
    return { kind: 'error', endedReason, error }
  }
  // Attribute an idle auto-timeout correctly (#130): never "another user".
  const isIdle = endedReason === 'idle' || msg['autoDeactivated'] === true
  return { kind: isIdle ? 'idle' : 'external', endedReason }
}

const PRODUCTION_STATUSES: readonly ProductionStatus[] = ['active', 'inactive', 'activating', 'ended']

export function isProductionStatus(value: unknown): value is ProductionStatus {
  return typeof value === 'string' && (PRODUCTION_STATUSES as readonly string[]).includes(value)
}

/**
 * Reads the `status` of a `PRODUCTION_STATUS` frame for `productionId`. Null
 * for a frame for another production or with an unknown status.
 */
export function parseProductionStatus(msg: Record<string, unknown>, productionId: string): ProductionStatus | null {
  if (typeof msg['productionId'] === 'string' && msg['productionId'] !== productionId) return null
  return isProductionStatus(msg['status']) ? msg['status'] : null
}

/** True when the production is not running because of a failure. */
export function isStoppedOnError(p: Pick<Production, 'status' | 'endedReason'> | undefined): boolean {
  if (!p) return false
  return p.status !== 'active' && p.status !== 'activating' && isFailureReason(p.endedReason)
}

const OUTPUT_TYPES: readonly OutputType[] = ['mpegtssrt', 'efpsrt', 'whep', 'rtmp', 'recording', 'tams']

function nullableString(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null
  return typeof value === 'string' ? value : undefined
}

/** One `outputErrors` entry, or null when it is malformed. */
function parseOutputError(value: unknown): OutputError | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const e = value as Record<string, unknown>
  const { outputId, outputType, outputName, firstAt } = e
  if (typeof outputId !== 'string' || outputId === '') return null
  if (typeof outputType !== 'string' || !(OUTPUT_TYPES as readonly string[]).includes(outputType)) return null
  if (typeof outputName !== 'string') return null
  // firstAt is the notice identity and its time: it must be a real timestamp.
  if (typeof firstAt !== 'string' || Number.isNaN(Date.parse(firstAt))) return null
  const mixerInput = nullableString(e['mixerInput'])
  const sourceId = nullableString(e['sourceId'])
  const sourceName = nullableString(e['sourceName'])
  if (mixerInput === undefined || sourceId === undefined || sourceName === undefined) return null
  return {
    outputId,
    outputType: outputType as OutputType,
    outputName,
    mixerInput,
    sourceId,
    sourceName,
    // Spec §3.1: clients read an unknown state as 'error'.
    state: e['state'] === 'stopped' ? 'stopped' : 'error',
    firstAt,
    lastAt: typeof e['lastAt'] === 'string' ? e['lastAt'] : firstAt,
    count: typeof e['count'] === 'number' && Number.isFinite(e['count']) ? e['count'] : 1,
    error: typeof e['error'] === 'string' ? e['error'] : '',
  }
}

/**
 * Reads `outputErrors` from a `PRODUCTION_STATUS` frame or a production REST
 * body (open-live#701, spec output-failure-reporting.md §7). Never throws:
 * malformed entries are skipped, and a repeated `(outputId, mixerInput)` keeps
 * its first entry. `null` when the field is absent or not an array, so a
 * caller can tell "none" (`[]`) from "not sent" (an older backend).
 */
export function parseOutputErrors(msg: Record<string, unknown>): OutputError[] | null {
  const raw = msg['outputErrors']
  if (!Array.isArray(raw)) return null
  const seen = new Set<string>()
  const errors: OutputError[] = []
  for (const item of raw) {
    const entry = parseOutputError(item)
    if (!entry) continue
    const key = `${entry.outputId}\n${entry.mixerInput ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    errors.push(entry)
  }
  return errors
}

/**
 * Reads the optional `activationError` of a production body: why the last
 * activation failed. Forward-compatible (studio#394): undefined for an older
 * backend that does not send it, or for a blank or non-string value.
 */
export function readActivationError(body: unknown): string | undefined {
  if (body === null || typeof body !== 'object') return undefined
  const value = (body as Record<string, unknown>)['activationError']
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}
