// ─── Source check in plain words (OL-120, studio#323) ─────────────────────────
// Contract: open-live `docs/specs/source-check.md` and `docs/openapi.yaml`
// (`POST /api/v1/sources/{id}/check`, `SourceCheckResult`,
// `SourceCheckSummary`; open-live#738, PR #746). Every check outcome is a 200
// with a `result`; 404/429/503 are errors. Pure and store-free, so the Check
// button, the Sources table and the ready check say the same thing.
import type {
  AudioStreamInfo, SourceCheckBusyReason, SourceCheckResult, SourceCheckSummary, SourceCheckUnreachableReason,
  SourceCheckVideo, StreamType,
} from '@/lib/api'
import { ApiError } from '@/lib/api'
import { audioStreamLabel } from '@/lib/audio-tracks'

/** `on` = sending, `warning` = checked and not sending, `off` = the check did not say. */
export type CheckTone = 'on' | 'warning' | 'off'

export interface CheckText {
  tone: CheckTone
  /** A few words: "Sending", "Waiting for the camera", … */
  title: string
  /** The rest, in a sentence or two. */
  detail?: string
}

/**
 * Source types with a Check button. The backend checks `srt` (MPEG-TS) and
 * answers `unsupported-type` for the rest; EFP is a camera feed that comes
 * later, so it gets the button and the "not supported yet" answer. WHIP,
 * web pages, clips and test pictures are never checked.
 */
export function canCheckSource(streamType: StreamType): boolean {
  return streamType === 'srt' || streamType === 'efp'
}

/** The longest a check takes (spec §2.5), for the waiting text. */
export const CHECK_MAX_SECONDS = 15

export const CHECKING_TEXT = `Checking… This takes up to ${CHECK_MAX_SECONDS} seconds.`

/** "50 fps", "29.97 fps"; null when the caps give no frame rate. */
export function formatFramerate(framerate: string | null): string | null {
  if (!framerate) return null
  const m = /^(\d+)\/(\d+)$/.exec(framerate.trim())
  if (!m) return null
  const num = Number(m[1])
  const den = Number(m[2])
  if (!num || !den) return null
  const fps = num / den
  return `${Number.isInteger(fps) ? fps : Number(fps.toFixed(2))} fps`
}

/** "1920×1080, 50 fps, interlaced", or "No picture (sound only)". */
export function formatVideo(video: SourceCheckVideo | null | undefined): string {
  if (!video) return 'No picture (sound only)'
  const fps = formatFramerate(video.framerate) ?? 'frame rate not known'
  return `${video.width}×${video.height}, ${fps}${video.interlaced ? ', interlaced' : ''}`
}

/** "2 audio tracks: Stream 0 · 2 ch, Stream 1 · 2 ch", or "no sound". */
export function formatTracks(streams: readonly AudioStreamInfo[]): string {
  if (streams.length === 0) return 'no sound'
  const n = streams.length
  return `${n} audio track${n === 1 ? '' : 's'}: ${streams.map(audioStreamLabel).join(', ')}`
}

const UNREACHABLE_TEXT: Record<SourceCheckUnreachableReason, string> = {
  'no-connection': 'Nothing came back from the camera. It may be off, or the address, passphrase or a firewall may be wrong.',
  'no-media': 'Data arrived, but no picture or sound could be read from it.',
  'flow-failed': 'The media server could not run the check.',
  'strom-cannot-receive': 'The media server cannot receive this kind of address.',
  'address-not-allowed': 'The address is not allowed. Edit the source and change it.',
  'passphrase-unreadable': 'The saved passphrase cannot be read. Edit the source and enter it again.',
}

const BUSY_TEXT: Record<SourceCheckBusyReason, (production: string) => string> = {
  live: (p) => `The source is in ${p}, which is running, so it was not checked.`,
  'address-in-use': (p) => `Another source with the same address is in ${p}, which is running, so this one was not checked.`,
  checking: () => 'This source is already being checked. Try again in a moment.',
  'check-limit': () => 'Too many sources are being checked right now. Try again in a moment.',
  'production-starting': (p) => `${p} started with this source, so the check was stopped.`,
}

/** Name of a production by id, for the busy texts. */
export type ProductionNameOf = (id: string) => string | undefined

/** The answer of a check, in plain words. */
export function checkResultText(result: SourceCheckResult, productionName?: ProductionNameOf): CheckText {
  switch (result.result) {
    case 'sending':
      return { tone: 'on', title: 'Sending', detail: `${formatVideo(result.video)}; ${formatTracks(result.audioStreams)}.` }
    case 'waiting-for-connection':
      return {
        tone: 'warning',
        title: 'Waiting for the camera',
        detail: 'Ready to receive, but nothing arrived. Check that the camera sends to the address to send to.',
      }
    case 'unreachable':
      return {
        tone: 'warning',
        title: 'Cannot be reached',
        detail: `${UNREACHABLE_TEXT[result.reason] ?? 'The check did not reach the source.'}${result.detail ? ` (${result.detail})` : ''}`,
      }
    case 'unsupported-type':
      return { tone: 'off', title: 'Not supported', detail: 'This type of source cannot be checked yet. Only SRT sources can.' }
    case 'busy': {
      const name = (result.productionId && productionName?.(result.productionId)) || 'a production'
      const text = BUSY_TEXT[result.reason]
      return { tone: 'off', title: 'Busy', detail: text ? text(name) : 'The source was not checked. Try again in a moment.' }
    }
  }
}

/** What the source kept of its last check (`lastCheck`), in plain words. */
export function lastCheckText(summary: SourceCheckSummary): CheckText {
  switch (summary.result) {
    case 'sending':
      return { tone: 'on', title: 'Sending', detail: `${formatVideo(summary.video)}.` }
    case 'waiting-for-connection':
      return { tone: 'warning', title: 'Waiting for the camera', detail: 'Nothing arrived at the address to send to.' }
    case 'unreachable':
      return {
        tone: 'warning',
        title: 'Cannot be reached',
        detail: summary.reason ? UNREACHABLE_TEXT[summary.reason] : undefined,
      }
  }
}

/** The `lastCheck` the server keeps for a result (spec §3); none for `busy` and `unsupported-type`. */
export function checkSummaryOf(result: SourceCheckResult): SourceCheckSummary | null {
  switch (result.result) {
    case 'sending':
      return { result: 'sending', video: result.video, checkedAt: result.checkedAt }
    case 'waiting-for-connection':
      return { result: 'waiting-for-connection', checkedAt: result.checkedAt }
    case 'unreachable':
      return { result: 'unreachable', reason: result.reason, checkedAt: result.checkedAt }
    default:
      return null
  }
}

/** Spec §3: a source goes under "Things to check" when it was checked and is not sending. Nothing else is compared. */
export function checkedNotSending(source: { lastCheck?: SourceCheckSummary }): boolean {
  return !!source.lastCheck && source.lastCheck.result !== 'sending'
}

/** "28 Dec 2026, 14:05" in the operator's locale; the ISO text itself if it cannot be read. */
export function formatCheckTime(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

/** A failed check request (not a check result), in plain words. */
export function checkErrorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 404) return 'This source no longer exists. Reload the page.'
    if (err.status === 429) return 'Too many checks in a short time. Wait a minute and try again.'
    if (err.status === 503) return `The check could not run${err.message ? `: ${err.message}` : ''}. Try again later.`
  }
  return `The check could not run${err instanceof Error && err.message ? `: ${err.message}` : ''}.`
}
