/**
 * Level meter values for the new-look audio strips (OL-126b, #377), on the same
 * scale and with the same zones as Classic's PPM meter (`AudioPanel.tsx`):
 * −60 dB at the bottom, 0 dB at the top, green to −18 dB, yellow to −6 dB,
 * red above. Pure helpers, so the bars, the peak line and the peak value can be
 * tested without a browser.
 */

/** Bottom and top of the meter, in dB (as Classic). */
export const METER_DB_MIN = -60
export const METER_DB_MAX = 0
/** Above this the meter (and the peak value) turns yellow. */
export const METER_YELLOW_DB = -18
/** Above this the meter (and the peak value) turns red. */
export const METER_RED_DB = -6

/** Bar width at the strip's minimum width, and at its maximum width (px). */
export const METER_BAR_MIN_PX = 7
export const METER_BAR_MAX_PX = 15
/** Space between the bars of a stereo meter (px). */
export const METER_BAR_GAP_PX = 1

export type MeterZone = 'green' | 'yellow' | 'red'

/** A level as a 0..1 position on the meter (Classic's `dbToRatio`). */
export function meterRatio(db: number): number {
  return Math.max(0, Math.min(1, (db - METER_DB_MIN) / (METER_DB_MAX - METER_DB_MIN)))
}

/** The zone a level is in: green up to −18 dB, yellow up to −6 dB, red above. */
export function meterZone(db: number): MeterZone {
  if (db > METER_RED_DB) return 'red'
  if (db > METER_YELLOW_DB) return 'yellow'
  return 'green'
}

export interface MeterBar {
  /** The lit part of the bar (dB): the peak of the last reading. */
  level: number
  /** The peak line (dB): the backend's falling hold, or the peak when there is none. */
  hold: number
}

/**
 * One bar per audio channel, as Classic draws them: the bar at `peak[i]` and
 * the peak line at `decay[i] ?? peak[i]`. Without a reading, `numChannels`
 * silent bars.
 */
export function meterBars(meter: { peak: readonly number[]; decay?: readonly number[] } | undefined, numChannels: number): MeterBar[] {
  if (!meter || meter.peak.length === 0) {
    return Array.from({ length: numChannels }, () => ({ level: METER_DB_MIN, hold: METER_DB_MIN }))
  }
  return meter.peak.map((peak, i) => ({ level: peak, hold: meter.decay?.[i] ?? peak }))
}

export interface PeakValue {
  /** The highest channel's peak with one decimal, or `−∞` when silent. */
  text: string
  /** `null` when silent. */
  zone: MeterZone | null
}

/** The peak value under a meter: the highest channel, coloured by zone; `−∞` when silent. */
export function peakValue(peak: readonly number[] | undefined): PeakValue {
  const db = peak && peak.length > 0 ? Math.max(...peak) : null
  if (db === null || !Number.isFinite(db) || db < METER_DB_MIN) return { text: '−∞', zone: null }
  return { text: db.toFixed(1), zone: meterZone(db) }
}
