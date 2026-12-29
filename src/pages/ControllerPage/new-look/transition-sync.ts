import type { TransitionType } from '@/store/production.store'
import { TRANSITION_TYPES } from '../TransitionPanel'

/**
 * The chosen transition and duration are the same in every new-look window in
 * this browser (OL-114, #317): a change in one window is sent to the others
 * over this channel. A window that starts asks the others for theirs.
 * Browser-local UI state only; nothing is sent to the API or the controller WS.
 */
export const TRANSITION_CHANNEL = 'ol-studio-transition'

export type TransitionSyncMessage =
  | { type: 'transition'; transitionType: TransitionType; durationMs: number }
  | { type: 'query' }

function isTransitionType(value: unknown): value is TransitionType {
  return typeof value === 'string' && (TRANSITION_TYPES as readonly string[]).includes(value)
}

export function parseTransitionSyncMessage(data: unknown): TransitionSyncMessage | null {
  if (data === null || typeof data !== 'object') return null
  const m = data as Record<string, unknown>
  if (m.type === 'query') return { type: 'query' }
  if (
    m.type === 'transition' &&
    isTransitionType(m.transitionType) &&
    typeof m.durationMs === 'number' && Number.isFinite(m.durationMs) && m.durationMs >= 0
  ) {
    return { type: 'transition', transitionType: m.transitionType, durationMs: m.durationMs }
  }
  return null
}
