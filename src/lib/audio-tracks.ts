import type { AudioStreamInfo, StreamType } from '@/lib/api'
import { supportsAudioStreamSelection } from '@/lib/audio-stream-index'

/**
 * Multi-track audio in the source form (studio#286, OL-91b). Contract: open-live
 * `docs/openapi.yaml` (`SourceInput`/`SourcePatch`) and
 * `docs/specs/audio-stream-selection.md` §9 (open-live#681, #686):
 *
 * - `audioTracks: number[]`: 0-based stream indexes in strip order, 1–8
 *   entries, no repeats. Several entries only for `srt` (Studio does not offer
 *   track selection for `efp`, which always uses the first stream, OL-45).
 * - `audioTrackLabels: string[]`: optional, same length, at most 64 characters
 *   each. An empty entry shows as `A<index + 1>`.
 * - `audioStreamIndex` together with `audioTracks`/`audioTrackLabels` in one
 *   request is a 400. Sending `audioStreamIndex` alone clears the track list;
 *   sending `audioTracks` without `audioTrackLabels` clears the labels.
 * - Changing the track list while the source is in an activating or active
 *   production is a 409; labels-only edits (same list resent) are allowed.
 */

/** Most tracks one source can bring into the mixer (backend `MAX_AUDIO_TRACKS`). */
export const MAX_AUDIO_TRACKS = 8
/** Longest track label the backend accepts. */
export const MAX_AUDIO_TRACK_LABEL_LENGTH = 64

/** One row of the track editor, as typed/selected. */
export interface AudioTrackRow {
  /** The 0-based audio stream index, as the field's string value. */
  stream: string
  /** Optional strip label; empty shows as `A<index + 1>`. */
  label: string
}

/** The audio fields of a stored source the editor starts from. */
export interface StoredAudioTracks {
  audioStreamIndex?: number
  audioTracks?: number[]
  audioTrackLabels?: string[]
}

/** The audio part of a source create/PATCH body. Never both shapes at once. */
export type AudioTracksBody =
  | { audioStreamIndex?: number; audioTracks?: never; audioTrackLabels?: never }
  | { audioStreamIndex?: never; audioTracks: number[]; audioTrackLabels?: string[] }

export type AudioTracksResult =
  | { ok: true; body: AudioTracksBody }
  | { ok: false; error: string }

/** The stream list a source resolves to: `audioTracks ?? [audioStreamIndex ?? 0]` (spec §9.1). */
export function effectiveAudioTracks(stored: StoredAudioTracks): number[] {
  return stored.audioTracks ?? [stored.audioStreamIndex ?? 0]
}

/** The editor rows for a stored source: one per effective track, with its label. */
export function initialAudioTrackRows(stored: StoredAudioTracks): AudioTrackRow[] {
  return effectiveAudioTracks(stored).map((t, i) => ({
    stream: String(t),
    label: stored.audioTracks ? (stored.audioTrackLabels?.[i] ?? '') : '',
  }))
}

/**
 * A fresh row for "Add track": the first discovered stream not already chosen
 * (when `available` is given and one is left), else the lowest unused index.
 */
export function nextAudioTrackRow(rows: readonly AudioTrackRow[], available?: readonly number[]): AudioTrackRow {
  const used = new Set(rows.map((r) => Number(r.stream)))
  const free = available?.find((i) => !used.has(i))
  if (free !== undefined) return { stream: String(free), label: '' }
  let next = 0
  while (used.has(next)) next++
  return { stream: String(next), label: '' }
}

/** Move the row at `index` by `delta` (-1 up, +1 down); out-of-range moves are a no-op. */
export function moveAudioTrackRow(rows: readonly AudioTrackRow[], index: number, delta: -1 | 1): AudioTrackRow[] {
  const to = index + delta
  if (index < 0 || index >= rows.length || to < 0 || to >= rows.length) return [...rows]
  const next = [...rows]
  const [row] = next.splice(index, 1)
  next.splice(to, 0, row!)
  return next
}

/**
 * Parse and check the rows against the backend's rules, so a bad list is
 * caught inline instead of as a 400. Returns the streams and trimmed labels.
 */
export function parseAudioTrackRows(
  rows: readonly AudioTrackRow[],
): { ok: true; tracks: number[]; labels: string[] } | { ok: false; error: string } {
  if (rows.length === 0) return { ok: false, error: 'Choose at least one audio track.' }
  if (rows.length > MAX_AUDIO_TRACKS) return { ok: false, error: `Choose at most ${MAX_AUDIO_TRACKS} audio tracks.` }
  const tracks: number[] = []
  for (const r of rows) {
    const trimmed = r.stream.trim()
    const n = Number(trimmed)
    if (trimmed === '' || !Number.isInteger(n) || n < 0) {
      return { ok: false, error: 'Each audio track must be a whole stream number, 0 or greater.' }
    }
    tracks.push(n)
  }
  if (new Set(tracks).size !== tracks.length) return { ok: false, error: 'Each audio stream can be chosen only once.' }
  const labels = rows.map((r) => r.label.trim())
  if (labels.some((l) => l.length > MAX_AUDIO_TRACK_LABEL_LENGTH)) {
    return { ok: false, error: `Track labels can be at most ${MAX_AUDIO_TRACK_LABEL_LENGTH} characters.` }
  }
  return { ok: true, tracks, labels }
}

function sameList<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i])
}

/** The `audioTracks` body for a list, with labels only when at least one is set. */
function tracksBody(tracks: number[], labels: string[]): AudioTracksBody {
  return labels.some((l) => l !== '') ? { audioTracks: tracks, audioTrackLabels: labels } : { audioTracks: tracks }
}

/**
 * The audio part of the Edit Source PATCH for an MPEG-TS/SRT source.
 *
 * - Unchanged list and labels: nothing.
 * - One unlabelled track: the pre-OL-91 single `audioStreamIndex` (only when it
 *   changed), which also clears a stored track list. A source with one track
 *   therefore keeps exactly the shape and strip label it had before.
 * - Anything else: `audioTracks`, plus `audioTrackLabels` when any label is set
 *   (sending none clears stored labels). Never `audioStreamIndex` with them.
 */
export function editAudioTracksPatch(rows: readonly AudioTrackRow[], stored: StoredAudioTracks): AudioTracksResult {
  const parsed = parseAudioTrackRows(rows)
  if (!parsed.ok) return parsed
  const { tracks, labels } = parsed
  // parseAudioTrackRows guarantees at least one track.
  const first = tracks[0]!
  const single = tracks.length === 1 && labels[0] === ''
  if (stored.audioTracks === undefined) {
    if (single) {
      return { ok: true, body: first !== (stored.audioStreamIndex ?? 0) ? { audioStreamIndex: first } : {} }
    }
    return { ok: true, body: tracksBody(tracks, labels) }
  }
  const storedLabels = stored.audioTrackLabels ?? stored.audioTracks.map(() => '')
  if (sameList(tracks, stored.audioTracks) && sameList(labels, storedLabels)) return { ok: true, body: {} }
  if (single) return { ok: true, body: { audioStreamIndex: first } }
  return { ok: true, body: tracksBody(tracks, labels) }
}

/**
 * The audio part of the New Source body for an MPEG-TS/SRT source. Stream 0
 * (or a blank field) alone sends nothing (absent means 0, ADR-006); one other unlabelled stream
 * sends `audioStreamIndex`; anything else sends `audioTracks`.
 */
export function newAudioTracksBody(streamType: StreamType, rows: readonly AudioTrackRow[]): AudioTracksResult {
  if (!supportsAudioStreamSelection(streamType)) return { ok: true, body: {} }
  // One blank, unlabelled field means the default stream, as before (studio#244).
  const only = rows.length === 1 ? rows[0] : undefined
  if (only && only.stream.trim() === '' && only.label.trim() === '') return { ok: true, body: {} }
  const parsed = parseAudioTrackRows(rows)
  if (!parsed.ok) return parsed
  const { tracks, labels } = parsed
  const first = tracks[0]!
  if (tracks.length === 1 && labels[0] === '') {
    return { ok: true, body: first > 0 ? { audioStreamIndex: first } : {} }
  }
  return { ok: true, body: tracksBody(tracks, labels) }
}

/** Shown for the backend's track-list 409 and as the hint on a source that is live. */
export const AUDIO_TRACKS_LIVE_MESSAGE =
  'This source is in an activating or live production, so its audio tracks cannot be changed. Stop the production first.'

/**
 * Where an operator can see the streams an MPEG-TS/SRT source carries
 * (studio#290): the backend only lists them while the source is live in a
 * production, and Edit Source is locked then, so the list is on the row.
 */
export const AUDIO_STREAMS_WHERE_HINT =
  'The audio streams can only be listed while the source is live in a production: then use Audio streams on its row in the Sources list.'

/** The read-only Audio streams view: why the track selection cannot be changed there. */
export const AUDIO_STREAMS_LOCKED_NOTE =
  'Track selection cannot be changed while the source is in an active production. Note the stream numbers, stop the production, then use Edit Source.'

/** One discovered stream as `Stream 1 · aac · 2 ch · eng` (missing parts left out). */
export function audioStreamLabel(st: AudioStreamInfo): string {
  return [`Stream ${st.index}`, st.codec, st.channels != null ? `${st.channels} ch` : undefined, st.language]
    .filter(Boolean)
    .join(' · ')
}

/**
 * The inline message for a failed save when it is the backend's "Source audio
 * tracks cannot be changed while in use by active production" 409 (spec
 * §9.4.1), else `null`. Matched on the message, because the same endpoint also
 * 409s for other reasons (a held listener port, HTML auth, a playing clip).
 */
export function audioTracksConflictMessage(err: unknown): string | null {
  if (!(err instanceof Error) || (err as { status?: unknown }).status !== 409) return null
  return /audio tracks/i.test(err.message) ? AUDIO_TRACKS_LIVE_MESSAGE : null
}
