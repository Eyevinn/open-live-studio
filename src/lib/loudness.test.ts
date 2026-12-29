import { describe, expect, it } from 'vitest'
import { formatLoudness, highestTruePeakDbtp, loudnessStatus, lufsToRatio, truePeakOver } from './loudness'

describe('loudness (OL-111b)', () => {
  it('places LUFS on the −60..0 bar', () => {
    expect(lufsToRatio(-60)).toBe(0)
    expect(lufsToRatio(0)).toBe(1)
    expect(lufsToRatio(-90)).toBe(0)
    expect(lufsToRatio(-30)).toBe(0.5)
  })

  it('uses Classic\'s limits: too loud above −20, on target −26..−20, too quiet to −36, far too quiet below', () => {
    expect(loudnessStatus(undefined)).toBe('none')
    expect(loudnessStatus(-Infinity)).toBe('none')
    expect(loudnessStatus(-19.9)).toBe('loud')
    expect(loudnessStatus(-20)).toBe('ok')
    expect(loudnessStatus(-23)).toBe('ok')
    expect(loudnessStatus(-26)).toBe('ok')
    expect(loudnessStatus(-26.1)).toBe('quiet')
    expect(loudnessStatus(-36)).toBe('quiet')
    expect(loudnessStatus(-40)).toBe('veryQuiet')
  })

  it('warns above −1 dBTP (linear 0.891), as Classic', () => {
    expect(truePeakOver(undefined)).toBe(false)
    expect(truePeakOver([])).toBe(false)
    expect(truePeakOver([0.5, 0.891])).toBe(false)
    expect(truePeakOver([0.5, 0.9])).toBe(true)
  })

  it('gives the highest true peak over the channels in dBTP', () => {
    expect(highestTruePeakDbtp(undefined)).toBeUndefined()
    expect(highestTruePeakDbtp([0, 0])).toBeUndefined()
    expect(highestTruePeakDbtp([0.25, 1])).toBe(0)
    expect(highestTruePeakDbtp([0.5, 0.1])!).toBeCloseTo(-6.02, 2)
  })

  it('formats a reading, or "---" without one', () => {
    expect(formatLoudness(undefined)).toBe('---')
    expect(formatLoudness(-Infinity)).toBe('---')
    expect(formatLoudness(-120)).toBe('---')
    expect(formatLoudness(-23.04)).toBe('-23.0')
  })
})
