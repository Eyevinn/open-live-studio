/**
 * Production stopped on a media-pipeline error (studio#294, backend
 * open-live#697 / #696).
 *
 * When the backend sees a production's Strom flow stop on its own, it ends the
 * production with `endedReason: 'flow-error'`: `PRODUCTION_DEACTIVATED` carries
 * `{ endedReason: 'flow-error', error? }`, and `GET /productions/:id` returns
 * `status: 'ended'`, `endedReason` and `endedError`. Every field is optional so
 * the Studio keeps working against a backend that does not send them yet.
 */
import type { Production, ProductionStatus } from '@/store/productions.store'

/** `endedReason` the backend sets when the media pipeline stopped on an error. */
export const FLOW_ERROR_REASON = 'flow-error'

export const FLOW_ERROR_TITLE = 'Production stopped on an error'
export const FLOW_ERROR_MESSAGE =
  'The media pipeline stopped because of an error. Program output and recording have stopped. Restart the production to go back on air.'

/**
 * Why the production was deactivated out from under this client:
 * `'idle'` = idle-timeout auto-deactivation, `'error'` = the media pipeline
 * stopped on an error, `'external'` = deactivated by another user / other cause.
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
  if (endedReason === FLOW_ERROR_REASON) {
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

/** True when the production is not running because its media pipeline stopped on an error. */
export function isStoppedOnError(p: Pick<Production, 'status' | 'endedReason'> | undefined): boolean {
  if (!p) return false
  return p.status !== 'active' && p.status !== 'activating' && p.endedReason === FLOW_ERROR_REASON
}
