/**
 * OL-112 (#315): the EQ curve must be within 1 dB of what Strom's EQ does at
 * 100 Hz, 400 Hz, 1 kHz, 3 kHz and 10 kHz, for one boost and one cut in each
 * band.
 *
 * How it is measured: a sine at each test frequency is run through Strom's
 * four peaking biquads in series, sample by sample, as Strom processes audio
 * (Direct Form I, 48 kHz, coefficients from the cookbook formula as written in
 * strom-dsp v0.2.4 `biquad.rs`, typed out again here independently of the
 * code under test). The output amplitude is read by projecting a one-second
 * window onto sin/cos after the filter has settled — the same method as
 * strom-dsp's own `measured_gain_matches_analytic_for_every_type` test, which
 * shows the real element matches the cookbook magnitude within 0.1 dB. The
 * curve value is what the graph draws: `eqCurve` sampled and interpolated.
 */
import { describe, expect, it } from 'vitest'
import {
  compOutputDb,
  eqCurve,
  eqPointFromRatio,
  eqResponseDb,
  freqToRatio,
  gateOutputDb,
  hpfResponseDb,
  interpolateCurve,
  limiterOutputDb,
  nudgeEqPoint,
  ratioToFreq,
  type EqBand,
} from './audio-curves'

const FS = 48_000
const TEST_FREQS = [100, 400, 1000, 3000, 10000]
const DEFAULT_BANDS: EqBand[] = [
  { band: 1, freq: 80, gain: 0, q: 1 },
  { band: 2, freq: 400, gain: 0, q: 1 },
  { band: 3, freq: 2000, gain: 0, q: 1 },
  { band: 4, freq: 8000, gain: 0, q: 1 },
]

/** Strom-dsp `BiquadCoefficients::peaking`, unnormalised [b0, b1, b2, a0, a1, a2]. */
function stromPeaking(f0: number, gainDb: number, q: number): number[] {
  const w0 = (2 * Math.PI * f0) / FS
  const alpha = Math.sin(w0) / (2 * q)
  const a = 10 ** (gainDb / 40)
  const c = -2 * Math.cos(w0)
  return [1 + alpha * a, c, 1 - alpha * a, 1 + alpha / a, c, 1 - alpha / a]
}

/** Measured steady-state gain (dB) of the bands in series at an integer frequency `f`. */
function measureDb(bands: EqBand[], f: number): number {
  const sections = bands.map((b) => {
    const [b0, b1, b2, a0, a1, a2] = stromPeaking(b.freq, b.gain, b.q) as [number, number, number, number, number, number]
    return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0, x1: 0, x2: 0, y1: 0, y2: 0 }
  })
  const settle = FS // 1 s: the lowest test band (Q 0.1 or more at 80 Hz) has long decayed
  const n = FS // 1 s window: an integer number of cycles for integer Hz
  const amp = 0.25
  let s = 0
  let c = 0
  for (let i = 0; i < settle + n; i++) {
    let v = amp * Math.sin((2 * Math.PI * f * i) / FS)
    for (const q of sections) {
      const y = q.b0 * v + q.b1 * q.x1 + q.b2 * q.x2 - q.a1 * q.y1 - q.a2 * q.y2
      q.x2 = q.x1; q.x1 = v; q.y2 = q.y1; q.y1 = y
      v = y
    }
    if (i >= settle) {
      const ph = (2 * Math.PI * f * i) / FS
      s += v * Math.sin(ph)
      c += v * Math.cos(ph)
    }
  }
  return 20 * Math.log10((2 * Math.sqrt(s * s + c * c)) / n / amp)
}

function withBand(band: number, change: Partial<EqBand>): EqBand[] {
  return DEFAULT_BANDS.map((b) => (b.band === band ? { ...b, ...change } : b))
}

describe('EQ curve vs Strom (AC: within 1 dB at 100, 400, 1k, 3k, 10k Hz)', () => {
  const cases: Array<[string, EqBand[]]> = []
  for (const b of DEFAULT_BANDS) {
    cases.push([`band ${b.band} boost +12 dB, Q 1`, withBand(b.band, { gain: 12 })])
    cases.push([`band ${b.band} cut −12 dB, Q 1`, withBand(b.band, { gain: -12 })])
  }
  // Extremes of the ranges: the widest and narrowest bands, full boost/cut, moved centres.
  cases.push(['band 1 +15 dB at 100 Hz, Q 10', withBand(1, { freq: 100, gain: 15, q: 10 })])
  cases.push(['band 2 −15 dB at 1 kHz, Q 0.1', withBand(2, { freq: 1000, gain: -15, q: 0.1 })])
  cases.push(['band 3 +15 dB at 3 kHz, Q 10', withBand(3, { freq: 3000, gain: 15, q: 10 })])
  cases.push(['band 4 −15 dB at 10 kHz, Q 4', withBand(4, { freq: 10000, gain: -15, q: 4 })])
  cases.push(['all four bands at once', [
    { band: 1, freq: 120, gain: 6, q: 0.7 },
    { band: 2, freq: 500, gain: -9, q: 2 },
    { band: 3, freq: 2500, gain: 4, q: 1.5 },
    { band: 4, freq: 9000, gain: -6, q: 0.5 },
  ]])

  it.each(cases)('%s', (_name, bands) => {
    const drawn = eqCurve(bands)
    for (const f of TEST_FREQS) {
      const measured = measureDb(bands, f)
      expect(Math.abs(eqResponseDb(bands, f) - measured)).toBeLessThan(0.05) // the formula itself
      expect(Math.abs(interpolateCurve(drawn, f) - measured)).toBeLessThan(1) // what is drawn
    }
  })

  it('a peaking band reaches exactly its gain at its centre', () => {
    expect(eqResponseDb(withBand(3, { freq: 3000, gain: 9 }), 3000)).toBeCloseTo(9 + eqResponseDb(withBand(3, { freq: 3000, gain: 0 }), 3000), 6)
    expect(eqResponseDb(DEFAULT_BANDS, 1000)).toBeCloseTo(0, 9)
  })
})

describe('EQ graph helpers', () => {
  it('maps the log frequency axis both ways', () => {
    expect(freqToRatio(20)).toBe(0)
    expect(freqToRatio(20000)).toBe(1)
    expect(ratioToFreq(freqToRatio(1000))).toBeCloseTo(1000, 6)
  })

  it('a graph position becomes an in-range, rounded frequency and gain', () => {
    expect(eqPointFromRatio(0, 0)).toEqual({ freq: 20, gain: 15 })
    expect(eqPointFromRatio(1, 1)).toEqual({ freq: 20000, gain: -15 })
    expect(eqPointFromRatio(freqToRatio(1000), 0.5)).toEqual({ freq: 1000, gain: 0 })
  })

  it('keyboard steps move frequency and gain and stay in range', () => {
    expect(nudgeEqPoint({ freq: 1000, gain: 0 }, 'ArrowUp', false)).toEqual({ freq: 1000, gain: 0.5 })
    expect(nudgeEqPoint({ freq: 1000, gain: 0 }, 'ArrowDown', true)).toEqual({ freq: 1000, gain: -3 })
    expect(nudgeEqPoint({ freq: 1000, gain: 0 }, 'ArrowRight', false)).toEqual({ freq: 1059, gain: 0 })
    expect(nudgeEqPoint({ freq: 1000, gain: 0 }, 'ArrowLeft', true)).toEqual({ freq: 794, gain: 0 })
    expect(nudgeEqPoint({ freq: 20, gain: 15 }, 'ArrowUp', true)).toEqual({ freq: 20, gain: 15 })
    expect(nudgeEqPoint({ freq: 20, gain: 0 }, 'ArrowRight', false)?.freq).toBe(21)
    expect(nudgeEqPoint({ freq: 20000, gain: 0 }, 'ArrowRight', true)?.freq).toBe(20000)
    expect(nudgeEqPoint({ freq: 1000, gain: 0 }, 'Enter', false)).toBeNull()
  })
})

describe('other effect curves', () => {
  it('high-pass: ripple at the cutoff, about 24 dB per octave below it, flat above', () => {
    expect(hpfResponseDb(100, 100)).toBeCloseTo(-0.25, 2)
    expect(hpfResponseDb(100, 2000)).toBeGreaterThan(-0.3)
    const oct1 = hpfResponseDb(100, 25)
    const oct2 = hpfResponseDb(100, 12.5)
    expect(oct1 - oct2).toBeGreaterThan(22)
    expect(oct1 - oct2).toBeLessThan(26)
  })

  it('gate, compressor and limiter level curves', () => {
    expect(gateOutputDb(-50, -40)).toBe(-Infinity)
    expect(gateOutputDb(-30, -40)).toBe(-30)
    const hard = { threshold: -20, ratio: 4, knee: 0, makeup: 0 }
    expect(compOutputDb(-30, hard)).toBe(-30)
    expect(compOutputDb(0, hard)).toBe(-15)
    expect(compOutputDb(0, { ...hard, makeup: 6 })).toBe(-9)
    const soft = { ...hard, knee: -6 }
    expect(compOutputDb(-27, soft)).toBe(-27)
    expect(compOutputDb(-20, soft)).toBeLessThan(-20)
    expect(compOutputDb(-13, soft)).toBeCloseTo(-18.25, 6)
    expect(limiterOutputDb(-1, -3)).toBe(-3)
    expect(limiterOutputDb(-10, -3)).toBe(-10)
  })
})
