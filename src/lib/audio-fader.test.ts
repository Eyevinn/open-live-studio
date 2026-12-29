import { describe, expect, it } from 'vitest'
import {
  FADER_CAP_HEIGHT_PX,
  FADER_TICKS,
  faderCapCentrePx,
  faderMarkTop,
  volumeToFader,
} from './audio-fader'

/** Evaluates `faderMarkTop`'s `calc(Apx + (100% - Bpx) * C)` for a box `heightPx` high. */
function evalMarkTop(css: string, heightPx: number): number {
  const m = /^calc\(([\d.]+)px \+ \(100% - ([\d.]+)px\) \* ([\d.e-]+)\)$/.exec(css)
  if (!m) throw new Error(`unexpected mark top: ${css}`)
  return Number(m[1]) + (heightPx - Number(m[2])) * Number(m[3])
}

const dbToVolume = (db: number) => (db === -Infinity ? 0 : 10 ** (db / 20))
const tick = (db: string) => {
  const t = FADER_TICKS.find((x) => x.db === db)
  if (!t) throw new Error(`no ${db} mark`)
  return t
}

describe('new-look fader cap position (OL-126c, #378)', () => {
  const levels: [string, number][] = [['+20', 20], ['0', 0], ['-10', -10], ['-20', -20], ['-30', -30], ['-∞', -Infinity]]

  it.each(levels)('the cap\'s white line is on the %s dB mark when the level is %s dB', (db, level) => {
    for (const height of [96, 160, 240, 400]) {
      const capLine = faderCapCentrePx(volumeToFader(dbToVolume(level)), height)
      const mark = evalMarkTop(faderMarkTop(tick(db).pos), height)
      // FADER_TICKS rounds the positions to 3 decimals: well under half a pixel.
      expect(Math.abs(capLine - mark), `${db} dB at ${height} px`).toBeLessThan(0.5)
    }
  })

  it('allows for half the cap at both ends: +20 dB is half a cap from the top, −∞ half a cap from the bottom', () => {
    expect(faderCapCentrePx(1, 200)).toBe(FADER_CAP_HEIGHT_PX / 2)
    expect(faderCapCentrePx(0, 200)).toBe(200 - FADER_CAP_HEIGHT_PX / 2)
    expect(evalMarkTop(faderMarkTop(1), 200)).toBe(FADER_CAP_HEIGHT_PX / 2)
    expect(evalMarkTop(faderMarkTop(0), 200)).toBe(200 - FADER_CAP_HEIGHT_PX / 2)
  })

  it('keeps the cap inside the fader for positions out of range', () => {
    expect(faderCapCentrePx(1.5, 200)).toBe(faderCapCentrePx(1, 200))
    expect(faderCapCentrePx(-1, 200)).toBe(faderCapCentrePx(0, 200))
    expect(faderMarkTop(2)).toBe(faderMarkTop(1))
  })

  it('the marks follow the dB scale unchanged: higher levels are higher up', () => {
    const tops = FADER_TICKS.map((t) => evalMarkTop(faderMarkTop(t.pos), 300))
    expect([...tops].sort((a, b) => a - b)).toEqual(tops)
  })
})
