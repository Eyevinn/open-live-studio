import { describe, expect, it } from 'vitest'
import {
  MAIN_LOUDNESS_WIDTH,
  STRIP_MIN_WIDTH,
  anyGroupOffOrLow,
  heardChannelIds,
  outsideText,
  sameStripsOutside,
  scrollStep,
  stripsOutside,
  type StripBox,
} from './audio-strip-layout'
import type { ProgramPathAudioState } from './heard-in-program'
import { FADER_CAP_WIDTH_PX, FADER_WIDTH_PX } from './audio-fader'
import { readyLayout } from './panel-layout'

/** `n` strips of `w` px in a row, starting at `x0` (the row scrolled to `x0`). */
const row = (n: number, w = 76, x0 = 0): StripBox[] =>
  Array.from({ length: n }, (_, i) => ({ id: `ch${i + 1}`, label: `Cam ${i + 1}`, left: x0 + i * w, right: x0 + (i + 1) * w }))

describe('strips out of view (OL-111c)', () => {
  it('12 channels at the minimum width in a 560 px row: 7 fit, 5 are out of view to the right', () => {
    const out = stripsOutside({ left: 0, right: 560 }, row(12))
    expect(out.left).toEqual([])
    // 560 / 76 = 7.4: the 8th strip shows 28 of 76 px, so it counts as outside.
    expect(out.right.map((s) => s.id)).toEqual(['ch8', 'ch9', 'ch10', 'ch11', 'ch12'])
  })

  it('a strip that only lacks a sliver (≤ 15 %) is not counted', () => {
    const out = stripsOutside({ left: 0, right: 600 }, row(8, 76))
    // ch8 is at 532–608: 8 px of 76 (10 %) is out of view.
    expect(out.right).toEqual([])
  })

  it('counts both sides once scrolled, measured from the pinned Main', () => {
    // Main is pinned at 0–76; the row is scrolled by 4 strips.
    const out = stripsOutside({ left: 76, right: 560 }, row(12, 76, 76 - 4 * 76))
    expect(out.left.map((s) => s.id)).toEqual(['ch1', 'ch2', 'ch3', 'ch4'])
    expect(out.right.map((s) => s.id)).toEqual(['ch11', 'ch12'])
  })

  it('nothing is out of view when every strip fits', () => {
    expect(stripsOutside({ left: 0, right: 1200 }, row(4, 180))).toEqual({ left: [], right: [] })
  })

  it('compares results by strip', () => {
    const a = stripsOutside({ left: 0, right: 560 }, row(12))
    expect(sameStripsOutside(a, stripsOutside({ left: 0, right: 560 }, row(12)))).toBe(true)
    expect(sameStripsOutside(a, stripsOutside({ left: 0, right: 640 }, row(12)))).toBe(false)
  })

  it('scrolls by the whole strips that fit, at least one', () => {
    expect(scrollStep(484, 76)).toBe(456)
    expect(scrollStep(50, 76)).toBe(76)
    expect(scrollStep(300, 0)).toBe(300)
  })

  it('names the strips out of view and the ones heard among them', () => {
    const right = row(3)
    expect(outsideText('right', right, new Set(['ch2']))).toBe('3 more to the right: Cam 1, Cam 2, Cam 3. Heard in the program: Cam 2')
    expect(outsideText('left', [], new Set())).toBe('Nothing more to the left')
  })
})

const audio = (patch: Partial<ProgramPathAudioState> = {}): ProgramPathAudioState => ({
  levels: {}, muted: {}, afv: {}, grpSendEnabled: {}, grpMasterLevel: {}, grpMasterMuted: {}, ...patch,
})
const CHANNELS = [
  { elementId: 'ch1', mixerInput: 'video_in_0' },
  { elementId: 'ch2', mixerInput: 'video_in_1' },
]

describe('heard channels and group warnings for the hidden-part bars (OL-111c)', () => {
  it('lists the channels heard in the program, as the red dot decides it', () => {
    expect([...heardChannelIds(audio(), null, CHANNELS, 2)]).toEqual(['ch1', 'ch2'])
    expect([...heardChannelIds(audio({ muted: { ch1: true } }), null, CHANNELS, 2)]).toEqual(['ch2'])
    expect([...heardChannelIds(audio({ afv: { ch1: true, ch2: true } }), 'video_in_1', CHANNELS, 2)]).toEqual(['ch2'])
    expect([...heardChannelIds(audio({ muted: { main: true } }), null, CHANNELS, 2)]).toEqual([])
    expect([...heardChannelIds(audio({ grpSendEnabled: { ch1: { 1: true } }, grpMasterMuted: { 1: true } }), null, CHANNELS, 2)]).toEqual(['ch2'])
  })

  it('a group off or under −20 dB warns; groups beyond the production count do not', () => {
    expect(anyGroupOffOrLow({}, {}, 2)).toBe(false)
    expect(anyGroupOffOrLow({ 2: true }, {}, 2)).toBe(true)
    expect(anyGroupOffOrLow({}, { 1: 0.05 }, 2)).toBe(true)
    expect(anyGroupOffOrLow({}, { 1: 0.1 }, 2)).toBe(false)
    expect(anyGroupOffOrLow({ 3: true }, { 3: 0 }, 2)).toBe(false)
  })
})

describe('strip widths (OL-126c, #378)', () => {
  // A strip's inner width: less its 1 px right border and 4 px padding each side (StripShell).
  const inner = (width: number) => width - 1 - 2 * 4
  // The meter at its narrowest: two 7 px bars and a 1 px gap (OL-126b). Gap between meter, fader and loudness bar: 4 px.
  const METER_PX = 2 * 7 + 1
  const GAP_PX = 4
  const LOUDNESS_BAR_PX = 6

  it('the minimum is at most 90 px, and meter, fader and values fit side by side in it', () => {
    expect(STRIP_MIN_WIDTH).toBeLessThanOrEqual(90)
    expect(FADER_WIDTH_PX).toBeGreaterThan(FADER_CAP_WIDTH_PX)
    expect(METER_PX + GAP_PX + FADER_WIDTH_PX).toBeLessThanOrEqual(inner(STRIP_MIN_WIDTH))
  })

  it('Main with loudness is at most 112 px, and its loudness bar fits beside the meter and fader', () => {
    expect(MAIN_LOUDNESS_WIDTH).toBeLessThanOrEqual(112)
    expect(MAIN_LOUDNESS_WIDTH).toBeGreaterThanOrEqual(STRIP_MIN_WIDTH)
    expect(METER_PX + GAP_PX + FADER_WIDTH_PX + GAP_PX + LOUDNESS_BAR_PX).toBeLessThanOrEqual(inner(MAIN_LOUDNESS_WIDTH))
  })

  it('in the Audio layout at 1440 px, Main (with loudness), MON, two groups and four channels fit without scrolling', () => {
    // As panel-layout.test.ts: 60 px nav bar, 12 px padding each side of the bottom row, 8 px per divider.
    const { sizes } = readyLayout('audio')
    const rowWidth = 1440 - 60 - 24 - 8
    const audioPanel = (rowWidth * sizes.audio) / (sizes.audio + sizes.controller)
    // NlPanel: 10 px padding each side.
    const strips = audioPanel - 2 * 10
    expect(MAIN_LOUDNESS_WIDTH + 7 * STRIP_MIN_WIDTH).toBeLessThanOrEqual(strips)
  })
})
