/**
 * Notices for output parts that failed while the production keeps running
 * (studio#296, open-live#701, spec output-failure-reporting.md §7).
 *
 * One persistent toast per `outputErrors` entry, tagged
 * `output-error:<outputId>:<mixerInput ?? 'program'>:<firstAt>`. Upserting by
 * tag means the connect snapshot and repeated frames never add a second one.
 * A notice the operator closes is remembered for this tab in `sessionStorage`
 * (no server state); a new activation has a new `firstAt`, so a new tag.
 */
import type { OutputError } from '@/lib/api'
import { useToastStore } from '@/store/toast.store'

export const OUTPUT_ERROR_TOAST_TAG = 'output-error'
const DISMISSED_STORAGE_KEY = 'openlive.dismissedOutputErrors'

export function outputErrorTag(e: Pick<OutputError, 'outputId' | 'mixerInput' | 'firstAt'>): string {
  return `${OUTPUT_ERROR_TOAST_TAG}:${e.outputId}:${e.mixerInput ?? 'program'}:${e.firstAt}`
}

/** Local `HH:MM` of an ISO timestamp. */
export function localHhMm(iso: string): string {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const STILL_RUNNING = 'The production is still running.'
const STAYS_OFF = 'It stays off until the production is restarted.'

/**
 * The operator-facing headline (spec §7 wording table). `state: 'error'` never
 * says "stopped", "failed" or "lost": the part may have recovered.
 */
export function outputErrorNotice(e: OutputError): string {
  const stopped = e.state === 'stopped'
  const at = localHhMm(e.firstAt)
  if (e.outputType === 'tams') {
    const feed = e.sourceName ?? (e.mixerInput === null ? 'program' : e.mixerInput)
    const subject = `TAMS capture '${e.outputName}' (${feed})`
    return stopped ? `${subject} has stopped. ${STAYS_OFF}` : `${subject} reported an error at ${at}. ${STILL_RUNNING}`
  }
  if (e.outputType === 'recording') {
    if (e.mixerInput === null) {
      const subject = `Recording '${e.outputName}'`
      return stopped ? `${subject} has stopped. ${STAYS_OFF}` : `${subject} reported an error at ${at}. ${STILL_RUNNING}`
    }
    const source = e.sourceName ?? e.mixerInput
    return stopped
      ? `Recording of '${source}' has stopped. ${STAYS_OFF}`
      : `Recording of '${source}' ('${e.outputName}') reported an error at ${at}. ${STILL_RUNNING}`
  }
  const subject = `Output '${e.outputName}'`
  return stopped ? `${subject} has stopped. ${STAYS_OFF}` : `${subject} reported an error at ${at}. ${STILL_RUNNING}`
}

function storage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

function readDismissed(): Set<string> {
  try {
    const raw = storage()?.getItem(DISMISSED_STORAGE_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === 'string') : [])
  } catch {
    return new Set()
  }
}

/** Remembers for this tab that the operator closed the notice with `tag`. */
export function dismissOutputErrorNotice(tag: string): void {
  const dismissed = readDismissed()
  dismissed.add(tag)
  try {
    storage()?.setItem(DISMISSED_STORAGE_KEY, JSON.stringify([...dismissed]))
  } catch {
    // Storage full or blocked: the notice is closed, it just may return on reload.
  }
}

/** Removes every output-error notice (they are persistent until removed). */
export function removeOutputErrorNotices(): void {
  const { toasts, removeToastsByTag } = useToastStore.getState()
  const tags = new Set(toasts.map((t) => t.tag).filter((tag) => tag?.startsWith(`${OUTPUT_ERROR_TOAST_TAG}:`)))
  for (const tag of tags) if (tag) removeToastsByTag(tag)
}

/**
 * Makes the output-error notices match `errors`, the full current list from
 * a frame: one notice per entry not closed in this tab, and every notice whose
 * entry is gone is removed. `[]` (e.g. after a stop) removes them all.
 */
export function syncOutputErrorNotices(errors: readonly OutputError[]): void {
  const { toasts, upsertToastByTag, removeToastsByTag } = useToastStore.getState()
  const dismissed = readDismissed()
  const current = new Set<string>()
  for (const e of errors) {
    const tag = outputErrorTag(e)
    current.add(tag)
    if (dismissed.has(tag)) continue
    upsertToastByTag(tag, outputErrorNotice(e), 'error', {
      persistent: true,
      detail: e.error || undefined,
      onDismiss: () => dismissOutputErrorNotice(tag),
    })
  }
  for (const t of toasts) {
    if (t.tag?.startsWith(`${OUTPUT_ERROR_TOAST_TAG}:`) && !current.has(t.tag)) removeToastsByTag(t.tag)
  }
}
