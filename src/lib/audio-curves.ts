/**
 * Curves for the new-look effects view (OL-112, #315): the EQ response and
 * what the other effects do, drawn from the same values that are sent.
 *
 * EQ — must match Strom. Strom's mixer (default `dsp_backend = "stromdsp"`,
 * Eyevinn/strom `types/src/mixer.rs` DEFAULT_DSP_BACKEND) builds each channel
 * and Main EQ as a `stromdsp-equalizer` (Eyevinn/strom-dsp v0.2.4) with four
 * bands of type 7, peaking (`backend/src/blocks/builtin/mixer/elements.rs`
 * `make_eq_element`), and passes frequency, gain (dB) and Q through unchanged.
 * strom-dsp computes the peaking band from R. Bristow-Johnson's Audio EQ
 * Cookbook (`crates/strom-dsp/src/biquad.rs` `BiquadCoefficients::peaking`):
 *
 *   w0 = 2π·f0/fs,  α = sin(w0)/(2Q),  A = 10^(gain/40)
 *   b = (1 + α·A, −2·cos w0, 1 − α·A),  a = (1 + α/A, −2·cos w0, 1 − α/A)
 *
 * with f0 clamped to [1, min(24000, 0.499·fs)] Hz, gain to ±60 dB and Q to
 * [0.01, 100] (`crates/strom-dsp/src/equalizer.rs`). Bands run in series, so
 * their dB responses add. The mixer runs at 48 kHz unless the flow sets
 * another rate (Eyevinn/strom `types/src/block.rs` DEFAULT_AUDIO_SAMPLE_RATE).
 * The curve is the exact magnitude of those biquads, not an approximation.
 *
 * The other curves only show what a setting does (the issue asks for no more
 * precision there): the high-pass as Strom's 4-pole Chebyshev (`audiocheblimit`,
 * 0.25 dB ripple, the GStreamer default), and gate, compressor and limiter as
 * static input→output level curves.
 */

import { EQ_BAND_FIELDS, clampToRange, type EqBandParams } from '@/lib/audio-processing'

/** Strom's default mixer sample rate (Hz). */
export const STROM_SAMPLE_RATE = 48_000

// ── Biquad (Strom's RBJ peaking band) ────────────────────────────────────────

export interface Biquad {
  b0: number
  b1: number
  b2: number
  a1: number
  a2: number
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Strom's peaking-band coefficients, normalised so a0 = 1, after Strom's clamps. */
export function peakingBiquad(freq: number, gainDb: number, q: number, fs = STROM_SAMPLE_RATE): Biquad {
  const f0 = clamp(Number.isFinite(freq) ? freq : 1000, 1, Math.min(24_000, 0.499 * fs))
  const g = Number.isFinite(gainDb) ? clamp(gainDb, -60, 60) : 0
  const qq = Number.isFinite(q) ? clamp(q, 0.01, 100) : 0.707
  const w0 = (2 * Math.PI * f0) / fs
  const alpha = Math.sin(w0) / (2 * qq)
  const A = Math.pow(10, g / 40)
  const c = -2 * Math.cos(w0)
  const a0 = 1 + alpha / A
  return {
    b0: (1 + alpha * A) / a0,
    b1: c / a0,
    b2: (1 - alpha * A) / a0,
    a1: c / a0,
    a2: (1 - alpha / A) / a0,
  }
}

/** |H(e^jw)| of a biquad at `freq` Hz (same expression as strom-dsp `magnitude`). */
export function biquadMagnitude(c: Biquad, freq: number, fs = STROM_SAMPLE_RATE): number {
  const w = (2 * Math.PI * freq) / fs
  const c1 = Math.cos(w), s1 = Math.sin(w)
  const c2 = Math.cos(2 * w), s2 = Math.sin(2 * w)
  const nr = c.b0 + c.b1 * c1 + c.b2 * c2
  const ni = -(c.b1 * s1 + c.b2 * s2)
  const dr = 1 + c.a1 * c1 + c.a2 * c2
  const di = -(c.a1 * s1 + c.a2 * s2)
  return Math.sqrt((nr * nr + ni * ni) / (dr * dr + di * di))
}

/** A complete EQ band (every field known). */
export interface EqBand {
  band: number
  freq: number
  gain: number
  q: number
}

/** Fill missing band fields from the given defaults (or the range minimum, as Classic). */
export function completeBands(bands: readonly EqBandParams[] | undefined, defaults: readonly EqBandParams[]): EqBand[] {
  return defaults.map((d) => {
    const b = bands?.find((x) => x.band === d.band)
    return {
      band: d.band,
      freq: b?.freq ?? d.freq ?? EQ_BAND_FIELDS.freq.min,
      gain: b?.gain ?? d.gain ?? 0,
      q: b?.q ?? d.q ?? 1,
    }
  })
}

/** EQ response in dB at `freq` Hz: the sum of every band's response. */
export function eqResponseDb(bands: readonly EqBand[], freq: number, fs = STROM_SAMPLE_RATE): number {
  let db = 0
  for (const b of bands) db += 20 * Math.log10(biquadMagnitude(peakingBiquad(b.freq, b.gain, b.q, fs), freq, fs))
  return db
}

// ── Frequency axis (log, 20 Hz to 20 kHz) ────────────────────────────────────

export const FREQ_AXIS_MIN = 20
export const FREQ_AXIS_MAX = 20_000

/** 0..1 position of `freq` on the log frequency axis. */
export function freqToRatio(freq: number): number {
  return Math.log(clamp(freq, FREQ_AXIS_MIN, FREQ_AXIS_MAX) / FREQ_AXIS_MIN) / Math.log(FREQ_AXIS_MAX / FREQ_AXIS_MIN)
}

/** Inverse of `freqToRatio`. */
export function ratioToFreq(ratio: number): number {
  return FREQ_AXIS_MIN * Math.pow(FREQ_AXIS_MAX / FREQ_AXIS_MIN, clamp(ratio, 0, 1))
}

/** Gain axis of the EQ graph (dB), a little wider than a band's ±15 dB. */
export const EQ_AXIS_DB = 18

export interface CurvePoint {
  freq: number
  db: number
}

/**
 * Sample the EQ response for drawing: `n` log-spaced points plus each band's
 * centre (so a narrow peak is drawn at its true height). Sorted by frequency.
 */
export function eqCurve(bands: readonly EqBand[], n = 240, fs = STROM_SAMPLE_RATE): CurvePoint[] {
  const freqs = Array.from({ length: n + 1 }, (_, i) => ratioToFreq(i / n))
  for (const b of bands) if (b.freq > FREQ_AXIS_MIN && b.freq < FREQ_AXIS_MAX) freqs.push(b.freq)
  freqs.sort((a, b) => a - b)
  return freqs.map((freq) => ({ freq, db: eqResponseDb(bands, freq, fs) }))
}

/** Value of a sampled curve at `freq`, by linear interpolation on the log axis (as drawn). */
export function interpolateCurve(points: readonly CurvePoint[], freq: number): number {
  if (points.length === 0) return 0
  if (freq <= points[0]!.freq) return points[0]!.db
  for (let i = 1; i < points.length; i++) {
    const p1 = points[i]!
    if (freq <= p1.freq) {
      const p0 = points[i - 1]!
      const t = (Math.log(freq) - Math.log(p0.freq)) / (Math.log(p1.freq) - Math.log(p0.freq) || 1)
      return p0.db + t * (p1.db - p0.db)
    }
  }
  return points[points.length - 1]!.db
}

/** Move an EQ point to a graph position (0..1 each way, y = 0 at the top). Rounded and inside the ranges. */
export function eqPointFromRatio(xRatio: number, yRatio: number): { freq: number; gain: number } {
  return {
    freq: clampToRange(ratioToFreq(xRatio), EQ_BAND_FIELDS.freq),
    gain: clampToRange(EQ_AXIS_DB - clamp(yRatio, 0, 1) * 2 * EQ_AXIS_DB, EQ_BAND_FIELDS.gain),
  }
}

/** One keyboard step for an EQ point. Left/Right move the frequency, Up/Down the gain; Shift takes bigger steps. */
export function nudgeEqPoint(
  point: { freq: number; gain: number },
  key: string,
  big: boolean,
): { freq: number; gain: number } | null {
  const octaves = big ? 1 / 3 : 1 / 12
  const db = big ? 3 : 0.5
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowRight': {
      const dir = key === 'ArrowRight' ? 1 : -1
      let freq = clampToRange(point.freq * Math.pow(2, dir * octaves), EQ_BAND_FIELDS.freq)
      // At low frequencies a small step can round back to the same Hz: always move at least 1 Hz.
      if (freq === point.freq) freq = clampToRange(point.freq + dir, EQ_BAND_FIELDS.freq)
      return { freq, gain: point.gain }
    }
    case 'ArrowUp':
    case 'ArrowDown':
      return { freq: point.freq, gain: clampToRange(point.gain + (key === 'ArrowUp' ? db : -db), EQ_BAND_FIELDS.gain) }
    default:
      return null
  }
}

// ── High-pass (illustrative: 4-pole Chebyshev type 1, 0.25 dB ripple) ────────

const HPF_POLES = 4
const HPF_RIPPLE_DB = 0.25

function chebyshevT(n: number, x: number): number {
  if (Math.abs(x) <= 1) return Math.cos(n * Math.acos(x))
  return Math.cosh(n * Math.acosh(Math.abs(x))) * (x < 0 && n % 2 === 1 ? -1 : 1)
}

/** High-pass response in dB at `freq` for a cutoff `cutoff` (bilinear-warped Chebyshev). */
export function hpfResponseDb(cutoff: number, freq: number, fs = STROM_SAMPLE_RATE): number {
  const warp = (f: number) => Math.tan((Math.PI * Math.min(f, 0.499 * fs)) / fs)
  const x = warp(cutoff) / warp(freq)
  const eps2 = Math.pow(10, HPF_RIPPLE_DB / 10) - 1
  const t = chebyshevT(HPF_POLES, x)
  return -10 * Math.log10(1 + eps2 * t * t)
}

// ── Level curves (input dB → output dB) ──────────────────────────────────────

/** Level axis of the dynamics graphs (dB). */
export const LEVEL_AXIS_MIN = -60
export const LEVEL_AXIS_MAX = 0

/** Gate: below the threshold the channel is silenced. */
export function gateOutputDb(input: number, threshold: number): number {
  return input < threshold ? -Infinity : input
}

/**
 * Compressor static curve: above the threshold, level rises 1/ratio as fast;
 * the knee (−24..0 dB) softens the bend from threshold+knee to threshold−knee;
 * makeup lifts everything.
 */
export function compOutputDb(input: number, p: { threshold: number; ratio: number; knee: number; makeup: number }): number {
  const width = 2 * Math.abs(p.knee)
  const over = input - p.threshold
  let out: number
  if (width > 0 && Math.abs(over) <= width / 2) {
    out = input + ((1 / p.ratio - 1) * (over + width / 2) ** 2) / (2 * width)
  } else if (over > 0) {
    out = p.threshold + over / p.ratio
  } else {
    out = input
  }
  return out + p.makeup
}

/** Limiter: nothing goes over the threshold. */
export function limiterOutputDb(input: number, threshold: number): number {
  return Math.min(input, threshold)
}

/** Input gain: every level moves by the gain. */
export function gainOutputDb(input: number, gain: number): number {
  return input + gain
}
