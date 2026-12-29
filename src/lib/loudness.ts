/**
 * EBU R128 loudness on Main, shared by Classic's EBU meter and the new-look
 * loudness on Main (OL-111b, #338), so both looks use the same scale, limits
 * and true-peak warning.
 *
 * Strom relays `LOUDNESS_DATA` for Main only, and only when loudness is on for
 * the production (`ebu_main`). `momentary` is the last 400 ms, `shortterm` the
 * last 3 s, `integrated` the average since the last reset (LUFS). `true_peak`
 * is linear amplitude per audio channel, the highest since the last reset
 * (GStreamer `ebur128level`, `true-peak`); `LOUDNESS_RESET` starts it all again.
 */

/** Bottom and top of the loudness bar, in LUFS. */
export const LUFS_MIN = -60
export const LUFS_MAX = 0
/** EBU R128 broadcast target. */
export const LUFS_TARGET = -23

/** −1 dBTP as linear amplitude (10^(−1/20) ≈ 0.891). Above it, the peak can distort. */
export const TP_THRESHOLD = 0.891

/** A loudness as a 0..1 position on the bar. */
export function lufsToRatio(lufs: number): number {
  return Math.max(0, Math.min(1, (lufs - LUFS_MIN) / (LUFS_MAX - LUFS_MIN)))
}

/**
 * Where a loudness sits against the limits (Classic's integrated-readout
 * colours): above −20 too loud, −26 to −20 on target, −36 to −26 too quiet,
 * below −36 far too quiet. `none` when there is no reading yet.
 */
export type LoudnessStatus = 'none' | 'loud' | 'ok' | 'quiet' | 'veryQuiet'

export function loudnessStatus(lufs: number | undefined): LoudnessStatus {
  if (lufs === undefined || !Number.isFinite(lufs) || lufs < LUFS_MIN - 10) return 'none'
  if (lufs > -20) return 'loud'
  if (lufs >= -26) return 'ok'
  if (lufs >= -36) return 'quiet'
  return 'veryQuiet'
}

export const LOUDNESS_STATUS_TEXT: Record<LoudnessStatus, string> = {
  none: 'No sound yet',
  loud: 'Too loud',
  ok: 'On target',
  quiet: 'Too quiet',
  veryQuiet: 'Far too quiet',
}

/** The true peak has gone above −1 dBTP on any channel (Classic's peak warning). */
export function truePeakOver(truePeak: readonly number[] | undefined): boolean {
  return (truePeak ?? []).some((tp) => tp > TP_THRESHOLD)
}

/** The highest true peak over all channels in dBTP, or undefined with no reading or silence. */
export function highestTruePeakDbtp(truePeak: readonly number[] | undefined): number | undefined {
  if (!truePeak || truePeak.length === 0) return undefined
  const max = Math.max(...truePeak)
  if (!(max > 0)) return undefined
  return 20 * Math.log10(max)
}

/** A LUFS or dBTP value for display: one decimal, or "---" with no reading. */
export function formatLoudness(value: number | undefined): string {
  return value === undefined || !Number.isFinite(value) || value < LUFS_MIN - 10 ? '---' : value.toFixed(1)
}
