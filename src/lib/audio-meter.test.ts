import { describe, expect, it } from 'vitest'
import {
  METER_BAR_GAP_PX,
  METER_BAR_MAX_PX,
  METER_BAR_MIN_PX,
  METER_DB_MIN,
  meterBars,
  meterRatio,
  meterZone,
  peakValue,
} from './audio-meter'
import { FADER_WIDTH_PX } from './audio-fader'
import { MAIN_LOUDNESS_WIDTH, STRIP_MAX_WIDTH, STRIP_MIN_WIDTH } from './audio-strip-layout'

describe('audio meter (OL-126b, #377)', () => {
  it('uses Classic\'s scale: -60 dB at the bottom, 0 dB at the top, zones at 70 % and 90 %', () => {
    expect(meterRatio(-60)).toBe(0)
    expect(meterRatio(-90)).toBe(0)
    expect(meterRatio(0)).toBe(1)
    expect(meterRatio(6)).toBe(1)
    expect(meterRatio(-18)).toBeCloseTo(0.7)
    expect(meterRatio(-6)).toBeCloseTo(0.9)
  })

  it('changes zone above -18 dB and above -6 dB', () => {
    expect(meterZone(-30)).toBe('green')
    expect(meterZone(-18)).toBe('green')
    expect(meterZone(-17.9)).toBe('yellow')
    expect(meterZone(-10)).toBe('yellow')
    expect(meterZone(-6)).toBe('yellow')
    expect(meterZone(-5.9)).toBe('red')
    expect(meterZone(-3)).toBe('red')
  })

  it('puts the peak line at decay, and at the peak when there is no decay', () => {
    expect(meterBars({ peak: [-20, -30], decay: [-8, -12] }, 2)).toEqual([{ level: -20, hold: -8 }, { level: -30, hold: -12 }])
    expect(meterBars({ peak: [-20, -30] }, 2)).toEqual([{ level: -20, hold: -20 }, { level: -30, hold: -30 }])
    // A shorter decay array falls back per channel.
    expect(meterBars({ peak: [-20, -30], decay: [-8] }, 2)).toEqual([{ level: -20, hold: -8 }, { level: -30, hold: -30 }])
  })

  it('shows silent bars before the first reading', () => {
    expect(meterBars(undefined, 2)).toEqual([{ level: METER_DB_MIN, hold: METER_DB_MIN }, { level: METER_DB_MIN, hold: METER_DB_MIN }])
    expect(meterBars({ peak: [] }, 1)).toEqual([{ level: METER_DB_MIN, hold: METER_DB_MIN }])
  })

  it('colours the peak value at -30, -10 and -3 dB, from the highest channel', () => {
    expect(peakValue([-30, -40])).toEqual({ text: '-30.0', zone: 'green' })
    expect(peakValue([-12, -10])).toEqual({ text: '-10.0', zone: 'yellow' })
    expect(peakValue([-3])).toEqual({ text: '-3.0', zone: 'red' })
  })

  it('shows −∞ when silent', () => {
    for (const peak of [undefined, [], [-Infinity], [-70], [Number.NaN]]) expect(peakValue(peak)).toEqual({ text: '−∞', zone: null })
  })

  describe('fits beside the fader (OL-126c, #378: fader cap, wider Main with loudness)', () => {
    // Strip inner width: less its 1 px right border and the meter row's 4 px padding each side.
    const inner = (width: number) => width - 1 - 2 * 4
    // As NlMeter's METER_BAR_WIDTH: METER_BAR_MIN_PX at the minimum strip width, growing linearly to
    // METER_BAR_MAX_PX at the maximum.
    const barPx = (width: number) => Math.min(METER_BAR_MAX_PX, Math.max(METER_BAR_MIN_PX,
      METER_BAR_MIN_PX + (inner(width) - inner(STRIP_MIN_WIDTH)) * (METER_BAR_MAX_PX - METER_BAR_MIN_PX) / (STRIP_MAX_WIDTH - STRIP_MIN_WIDTH)))
    const meterPx = (width: number) => 2 * barPx(width) + METER_BAR_GAP_PX
    const LOUDNESS_PX = 6 // LoudnessBar (vertical), w-[6px]
    const GAP_PX = 4 // gap-1 between meter, fader and loudness bar

    it('a strip at the minimum width: meter and fader side by side', () => {
      expect(barPx(STRIP_MIN_WIDTH)).toBe(METER_BAR_MIN_PX)
      expect(meterPx(STRIP_MIN_WIDTH) + GAP_PX + FADER_WIDTH_PX).toBeLessThanOrEqual(inner(STRIP_MIN_WIDTH))
    })

    it('Main with loudness on: meter (grown at its width), fader and loudness bar side by side', () => {
      expect(barPx(MAIN_LOUDNESS_WIDTH)).toBeGreaterThan(METER_BAR_MIN_PX)
      expect(meterPx(MAIN_LOUDNESS_WIDTH) + GAP_PX + FADER_WIDTH_PX + GAP_PX + LOUDNESS_PX).toBeLessThanOrEqual(inner(MAIN_LOUDNESS_WIDTH))
    })

    it('Main with loudness would not fit at the minimum width (why Main is wider)', () => {
      expect(meterPx(STRIP_MIN_WIDTH) + GAP_PX + FADER_WIDTH_PX + GAP_PX + LOUDNESS_PX).toBeGreaterThan(inner(STRIP_MIN_WIDTH))
    })
  })
})
