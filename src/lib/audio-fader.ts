/**
 * Audio fader taper and dB scale, shared by Classic's AudioPanel and the
 * new-look audio panel (OL-111a, #337) so both looks map a fader position to
 * the same Strom level and show the same dB marks.
 *
 * Broadcast log taper with +20 dB headroom (Strom volume_N range: 0–10).
 * UNITY_POS (0.875) is the 0 dB position — just below the top of travel.
 * Below unity: log curve (0 dB at UNITY_POS, -∞ at floor).
 * Above unity: also log (linear in dB), covering 0 → +20 dB in the top 12.5%.
 */

// MAX_VOL = 10.0 (+20 dB) — full Strom builtin.mixer volume_N range (0–10 linear amplitude).
// The UI fader deliberately covers 0 → +20 dB; the Strom developer confirmed the 0–10 range.
export const MAX_VOL = 10.0
export const UNITY_POS = 0.875 // fader position that maps to 0 dB (1.0 amplitude)

/**
 * dB-calibrated tick marks; pixel y = (1 − pos) × fader height.
 * Above unity: pos = UNITY_POS + log10(vol) × (1 − UNITY_POS), so:
 *   +20 dB (vol=10): pos = 1.000, +10 dB (vol≈3.16): pos = 0.9375
 * `db` is intentionally NOT named `label` to avoid shadowing strip `label` props.
 */
export const FADER_TICKS: ReadonlyArray<{ pos: number; db: string; major?: boolean; infinity?: boolean }> = [
  { pos: 1.0,       db: '+20', major: true },
  { pos: 0.9375,    db: '+10' },
  { pos: UNITY_POS, db: '0',   major: true },
  { pos: 0.656,     db: '-10' },
  { pos: 0.438,     db: '-20' },
  { pos: 0.219,     db: '-30' },
  { pos: 0,         db: '-∞',  major: true, infinity: true },
]

export function faderToVolume(pos: number): number {
  if (pos <= 0) return 0
  if (pos >= 1.0) return MAX_VOL
  if (pos >= UNITY_POS) {
    // Log-in-dB taper above unity: 0 dB (1.0) → +20 dB (10.0)
    return Math.pow(10, (pos - UNITY_POS) / (1.0 - UNITY_POS))
  }
  // Log taper below unity, scaled to [0, UNITY_POS]
  const normalPos = pos / UNITY_POS
  return Math.min(Math.pow(0.01, 1 - normalPos), 0.9999)
}

export function volumeToFader(vol: number): number {
  if (vol <= 0) return 0
  if (vol >= MAX_VOL) return 1.0
  if (vol >= 1.0) {
    // Log inverse above unity: vol ∈ [1, 10] → pos ∈ [UNITY_POS, 1.0]
    return UNITY_POS + Math.log10(vol) * (1.0 - UNITY_POS)
  }
  const normalPos = Math.max(0, 1 + Math.log10(vol) / 2)
  return normalPos * UNITY_POS
}

/** Snap a raw slider position to the ends, as Classic does (0.995 → 1, 0.005 → 0). */
export function snapFaderPos(faderPos: number): number {
  return faderPos >= 0.995 ? 1 : faderPos <= 0.005 ? 0 : faderPos
}

/** A linear level (0–10) as dB; 0 is −∞. */
export function volumeToDb(vol: number): number {
  return vol <= 0 ? -Infinity : 20 * Math.log10(vol)
}

/** A level for screen readers and readouts, e.g. "-6.0 dB", "+3.5 dB", "-∞ dB". */
export function formatVolumeDb(vol: number): string {
  const db = volumeToDb(vol)
  if (!Number.isFinite(db)) return '-∞ dB'
  const rounded = Math.round(db * 10) / 10
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)} dB`
}

// ── New-look fader cap (OL-126c, #378) ──────────────────────────────────────

/**
 * The new-look fader cap: the range input's thumb, 20 × 26 px (OL-135, #400).
 * Keep in step with the `.nl-fader` thumb sizes in src/index.css (a test checks).
 */
export const FADER_CAP_WIDTH_PX = 20
export const FADER_CAP_HEIGHT_PX = 26
/**
 * The cap's column: the slot and the dB marks across it, with the cap centred
 * on it. Wider than the cap, so the marks keep their width (OL-135, #400).
 */
export const FADER_COLUMN_WIDTH_PX = 26
/** Where the input (as wide as the cap) sits in the column, so the cap is centred on the slot. */
export const FADER_CAP_LEFT_PX = (FADER_COLUMN_WIDTH_PX - FADER_CAP_WIDTH_PX) / 2
/** Space between the cap and the dB values beside it, and the values' column (px). */
export const FADER_VALUES_GAP_PX = 2
export const FADER_VALUES_WIDTH_PX = 16
/** The whole new-look fader: the cap's column (slot and marks under it) and the dB values. */
export const FADER_WIDTH_PX = FADER_COLUMN_WIDTH_PX + FADER_VALUES_GAP_PX + FADER_VALUES_WIDTH_PX

/**
 * Where the cap's white line (its centre) is, in px from the top of a fader
 * `heightPx` high, at fader position `pos` (0–1). A range input moves its thumb
 * so the thumb stays inside the input: the centre travels from half the cap's
 * height below the top (pos 1) to half the cap's height above the bottom (pos 0).
 */
export function faderCapCentrePx(pos: number, heightPx: number, capHeightPx = FADER_CAP_HEIGHT_PX): number {
  const p = Math.max(0, Math.min(1, pos))
  return capHeightPx / 2 + (1 - p) * Math.max(0, heightPx - capHeightPx)
}

/**
 * The CSS `top` of a dB mark at `pos`, inside a box as high as the fader: the
 * same line as `faderCapCentrePx` at any height, so the cap's white line points
 * at the mark of the level it is set to.
 */
export function faderMarkTop(pos: number, capHeightPx = FADER_CAP_HEIGHT_PX): string {
  const p = Math.max(0, Math.min(1, pos))
  return `calc(${capHeightPx / 2}px + (100% - ${capHeightPx}px) * ${+(1 - p).toFixed(4)})`
}
