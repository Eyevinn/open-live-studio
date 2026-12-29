import { describe, expect, it } from 'vitest'
import {
  METER_BAR_GAP_PX,
  METER_BAR_MIN_PX,
  METER_DB_MIN,
  meterBars,
  meterRatio,
  meterZone,
  peakValue,
} from './audio-meter'
import { STRIP_MIN_WIDTH } from './audio-strip-layout'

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

  it('fits Main at the minimum strip width: meter, fader and loudness bar side by side', () => {
    // Strip inner width: less its 1 px right border and 4 px padding each side.
    const inner = STRIP_MIN_WIDTH - 1 - 2 * 4
    const meter = 2 * METER_BAR_MIN_PX + METER_BAR_GAP_PX
    const FADER_PX = 38 // NlFader, w-[38px]
    const LOUDNESS_PX = 6 // LoudnessBar (vertical), w-[6px]
    const GAP_PX = 4 // gap-1 between meter, fader and loudness bar
    expect(meter + GAP_PX + FADER_PX + GAP_PX + LOUDNESS_PX).toBeLessThanOrEqual(inner)
  })
})
