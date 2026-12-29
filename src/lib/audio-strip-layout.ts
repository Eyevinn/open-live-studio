/**
 * Widths, scrolling and hidden-channel marks for the new-look audio panel
 * (OL-111c, #339). Pure helpers; the panel feeds them measured boxes and store
 * state.
 */
import { GROUP_LOW_LEVEL, isHeardInProgram, programPath, type ProgramPathAudioState } from './heard-in-program'

/** A strip shares the free width up to this, and never goes under the minimum (the panel scrolls then). */
export const STRIP_MIN_WIDTH = 76
export const STRIP_MAX_WIDTH = 180
/**
 * Main with loudness on also has the loudness bar beside its fader, so it is
 * wider than the other strips (OL-126c, #378: at most 112 px). Checked in
 * audio-strip-layout.test.ts against the meter, fader and bar widths.
 */
export const MAIN_LOUDNESS_WIDTH = 84

/** A strip's horizontal box as measured on screen. */
export interface StripBox {
  id: string
  label: string
  left: number
  right: number
}

export interface StripsOutside {
  left: StripBox[]
  right: StripBox[]
}

export const NOTHING_OUTSIDE: StripsOutside = { left: [], right: [] }

/**
 * The strips mostly outside the visible part of the scrolling row. A strip
 * counts as outside when more than `tolerance` of its width is out of view, so
 * one that only lacks a sliver is not counted. `viewport.left` is where the
 * visible part starts: the right edge of a pinned strip (Main), if any.
 */
export function stripsOutside(
  viewport: { left: number; right: number },
  strips: readonly StripBox[],
  tolerance = 0.15,
): StripsOutside {
  const left: StripBox[] = []
  const right: StripBox[] = []
  for (const s of strips) {
    const slack = (s.right - s.left) * tolerance
    if (s.left < viewport.left - slack) left.push(s)
    else if (s.right > viewport.right + slack) right.push(s)
  }
  return { left, right }
}

export function sameStripsOutside(a: StripsOutside, b: StripsOutside): boolean {
  const same = (x: readonly StripBox[], y: readonly StripBox[]) =>
    x.length === y.length && x.every((s, i) => s.id === y[i]!.id && s.label === y[i]!.label)
  return same(a.left, b.left) && same(a.right, b.right)
}

/** How far a click on the mark scrolls: as many whole strips as fit in view, at least one. */
export function scrollStep(visibleWidth: number, stripWidth: number): number {
  if (!(stripWidth > 0)) return Math.max(0, visibleWidth)
  return Math.max(stripWidth, Math.floor(visibleWidth / stripWidth) * stripWidth)
}

/** "3 more to the right: Cam 1, Cam 2, Cam 3. Heard in the program: Cam 2" */
export function outsideText(side: 'left' | 'right', strips: readonly StripBox[], heard: ReadonlySet<string>): string {
  if (strips.length === 0) return `Nothing more to the ${side}`
  const names = (list: readonly StripBox[]) => list.map((s) => s.label).join(', ')
  const heardHere = strips.filter((s) => heard.has(s.id))
  return `${strips.length} more to the ${side}: ${names(strips)}${heardHere.length ? `. Heard in the program: ${names(heardHere)}` : ''}`
}

/** The channels (elements with a mixer input) heard in the program right now. */
export function heardChannelIds(
  audio: ProgramPathAudioState,
  pgmInput: string | null,
  channels: readonly { elementId: string; mixerInput: string | null }[],
  numGroups: number,
): Set<string> {
  const ids = new Set<string>()
  for (const c of channels) {
    if (isHeardInProgram(programPath(audio, pgmInput, c.elementId, c.mixerInput, numGroups))) ids.add(c.elementId)
  }
  return ids
}

/** A group bus is off, or its fader is under −20 dB (the yellow dot on the hidden Groups bar). */
export function anyGroupOffOrLow(
  grpMasterMuted: Readonly<Record<number, boolean>>,
  grpMasterLevel: Readonly<Record<number, number>>,
  numGroups: number,
): boolean {
  for (let bus = 1; bus <= numGroups; bus++) {
    if (grpMasterMuted[bus] ?? false) return true
    if ((grpMasterLevel[bus] ?? 1.0) < GROUP_LOW_LEVEL) return true
  }
  return false
}
