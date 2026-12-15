import type { ApiAudioElement } from '@/lib/api'

/**
 * Mixer strip grouping for multi-track sources (studio#286, OL-91b). Since
 * open-live#681 one source can take several audio mixer channels, so
 * `mixerInput` is no longer unique per strip: strips are keyed by `elementId`
 * and grouped by `mixerInput` (open-live `docs/specs/audio-stream-selection.md`
 * §9.3, `GET /api/v1/productions/{id}/audio` `track`/`trackLabel`).
 */

/** One source's strips, in the order the backend lists them (its track order). */
export interface AudioStripGroup {
  /** The shared `mixerInput`, or the element id for a strip without one. */
  key: string
  mixerInput: string | null
  /** Source name for the group header (the backend label without its ` · <track>` suffix). */
  sourceName: string
  strips: ApiAudioElement[]
  /** More than one strip: render as a group, each strip headed by its track label. */
  multiTrack: boolean
}

const LABEL_SEPARATOR = ' · '

/**
 * The source part of a strip label. The backend composes a track strip's label
 * as `<source name> · <track label>` and also returns `trackLabel`, so the
 * suffix is stripped only when it is exactly that.
 */
export function stripSourceName(el: Pick<ApiAudioElement, 'label' | 'trackLabel'>): string {
  const suffix = el.trackLabel != null ? `${LABEL_SEPARATOR}${el.trackLabel}` : null
  if (suffix && el.label.endsWith(suffix) && el.label.length > suffix.length) {
    return el.label.slice(0, -suffix.length)
  }
  return el.label
}

/** The short label shown on a strip inside a multi-track group. */
export function stripTrackLabel(el: Pick<ApiAudioElement, 'label' | 'track' | 'trackLabel'>): string {
  if (el.trackLabel != null && el.trackLabel !== '') return el.trackLabel
  if (el.track != null) return `A${el.track + 1}`
  return el.label
}

/**
 * Group input strips by `mixerInput`, keeping the first-appearance order of
 * each input and the backend's order within it, so all tracks of one source sit
 * next to each other even if the payload interleaves them. Strips without a
 * `mixerInput` stay on their own.
 */
export function groupAudioStrips(elements: readonly ApiAudioElement[]): AudioStripGroup[] {
  const groups: AudioStripGroup[] = []
  const byInput = new Map<string, AudioStripGroup>()
  for (const el of elements) {
    const existing = el.mixerInput !== null ? byInput.get(el.mixerInput) : undefined
    if (existing) {
      existing.strips.push(el)
      existing.multiTrack = true
      continue
    }
    const group: AudioStripGroup = {
      key: el.mixerInput ?? `element:${el.elementId}`,
      mixerInput: el.mixerInput,
      sourceName: stripSourceName(el),
      strips: [el],
      multiTrack: false,
    }
    groups.push(group)
    if (el.mixerInput !== null) byInput.set(el.mixerInput, group)
  }
  return groups
}
