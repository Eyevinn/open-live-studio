/**
 * New-look production screen layout (OL-108a, #325): which panels are shown,
 * how big they are, and whether the layout is locked.
 *
 * Saved per browser under its own key, separate from Classic's
 * `ol-studio-panels`, so switching looks never changes Classic's panels.
 *
 * Sizes are flex weights. Each split (video row / bottom row, multiviewer /
 * PGM, the bottom panels) shares its space by weight, and no area is ever
 * smaller than its minimum. After a divider moves, the weights in that split
 * are the panels' pixel sizes, so the layout looks the same on the next load
 * and scales with the window.
 */

export type PanelKey = 'multiviewer' | 'pgm' | 'controller' | 'fx' | 'clip' | 'guests' | 'pip' | 'audio'
export type Panels = Record<PanelKey, boolean>
export type AreaKey = PanelKey | 'videoRow' | 'bottomRow'
export type Sizes = Record<AreaKey, number>

/**
 * Stable ids of the ready-made layouts (OL-108b, #326). Saved in the browser
 * and used by other parts of the new look (e.g. the audio panel opens in Full
 * in the `audio` layout, OL-111c #339), so never rename them; the labels
 * shown to the user live in `READY_LAYOUTS`.
 */
export type LayoutId = 'solo' | 'vision' | 'audio' | 'all'

export interface NewLookLayout {
  panels: Panels
  sizes: Sizes
  locked: boolean
  /**
   * The ready-made layout chosen last, or `null` for the starting layout (the
   * panels Classic shows on a first visit). Hiding or showing a panel keeps
   * it, and Reset goes back to its sizes.
   */
  layoutId: LayoutId | null
}

export const NEW_LOOK_LAYOUT_KEY = 'ol-studio-new-look-layout'

export const AREA_KEYS: readonly AreaKey[] = [
  'videoRow', 'bottomRow', 'multiviewer', 'pgm', 'controller', 'fx', 'clip', 'guests', 'pip', 'audio',
]
const PANEL_KEYS: readonly PanelKey[] = ['multiviewer', 'pgm', 'controller', 'fx', 'clip', 'guests', 'pip', 'audio']

/**
 * Smallest usable size in px: width for panels, height for the two rows (#311,
 * requirement 2). A split may raise one for now through `SplitGroup`'s
 * `minSizes` (the bottom row with the controller's PGM row on, OL-134 #399).
 */
export const MIN_SIZES: Readonly<Sizes> = {
  multiviewer: 320,
  pgm: 320,
  controller: 360,
  pip: 280,
  audio: 250,
  clip: 210,
  guests: 210,
  fx: 190,
  videoRow: 230,
  bottomRow: 270,
}

/** Starting sizes, close to Classic at 1920x1080 (bottom row 392 px, Looks 280, Clips and Guests 320, PiP 540). */
export const DEFAULT_SIZES: Readonly<Sizes> = {
  videoRow: 580,
  bottomRow: 392,
  multiviewer: 900,
  pgm: 900,
  controller: 600,
  fx: 280,
  clip: 320,
  guests: 320,
  pip: 540,
  audio: 600,
}

/** Same panels as Classic shows on a first visit. */
export const DEFAULT_PANELS: Readonly<Panels> = {
  multiviewer: true, pgm: true, controller: true, audio: true, pip: false, fx: false, clip: false, guests: false,
}

export interface ReadyLayout {
  id: LayoutId
  label: string
  panels: Readonly<Panels>
  sizes: Readonly<Sizes>
}

const ALL_PANELS: Readonly<Panels> = {
  multiviewer: true, pgm: true, controller: true, fx: true, clip: true, guests: true, pip: true, audio: true,
}
const NO_PANELS: Readonly<Panels> = {
  multiviewer: false, pgm: false, controller: false, fx: false, clip: false, guests: false, pip: false, audio: false,
}

/**
 * The ready-made layouts (#311, requirement 4), in the order they are offered.
 * Sizes follow the mockup; every split's minimum widths fit in a 1440 px wide
 * window, so Solo operator, Vision and Audio never scroll sideways there. PiP
 * is only shown when the production has PiPs, whatever the layout says.
 */
export const READY_LAYOUTS: readonly ReadyLayout[] = [
  {
    id: 'solo',
    label: 'Solo operator',
    panels: { ...NO_PANELS, multiviewer: true, controller: true, clip: true, guests: true, audio: true },
    sizes: { ...DEFAULT_SIZES, videoRow: 620, bottomRow: 380, controller: 700, clip: 300, guests: 300, audio: 560 },
  },
  {
    id: 'vision',
    label: 'Vision',
    panels: { ...NO_PANELS, multiviewer: true, pgm: true, controller: true, clip: true, pip: true },
    sizes: { ...DEFAULT_SIZES, videoRow: 620, bottomRow: 380, controller: 900, clip: 300, pip: 480 },
  },
  {
    id: 'audio',
    label: 'Audio',
    panels: { ...NO_PANELS, multiviewer: true, pgm: true, controller: true, audio: true },
    sizes: { ...DEFAULT_SIZES, videoRow: 480, bottomRow: 520, controller: 500, audio: 1300 },
  },
  {
    id: 'all',
    label: 'All panels',
    panels: ALL_PANELS,
    sizes: { ...DEFAULT_SIZES, videoRow: 600, bottomRow: 400, controller: 620, fx: 220, clip: 250, guests: 250, pip: 400, audio: 400 },
  },
]

export function readyLayout(id: LayoutId): ReadyLayout {
  const found = READY_LAYOUTS.find((l) => l.id === id)
  if (!found) throw new Error(`Unknown layout: ${id}`)
  return found
}

function isLayoutId(value: unknown): value is LayoutId {
  return READY_LAYOUTS.some((l) => l.id === value)
}

/** The sizes Reset goes back to: the chosen layout's, or the starting sizes. */
export function layoutSizes(id: LayoutId | null): Sizes {
  return { ...(id === null ? DEFAULT_SIZES : readyLayout(id).sizes) }
}

/** Switch to a ready-made layout: its panels and sizes. The lock stays as it is. */
export function applyReadyLayout(layout: NewLookLayout, id: LayoutId): NewLookLayout {
  const ready = readyLayout(id)
  return { ...layout, layoutId: id, panels: { ...ready.panels }, sizes: { ...ready.sizes } }
}

/** Weights are clamped to this range so a corrupt saved value cannot hide or blow up a panel. */
const MAX_WEIGHT = 100_000
const MIN_WEIGHT = 1

export function defaultLayout(): NewLookLayout {
  return { panels: { ...DEFAULT_PANELS }, sizes: { ...DEFAULT_SIZES }, locked: false, layoutId: null }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function cleanWeight(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT, value))
}

/** Parse a saved layout. Anything missing or malformed falls back to the default for that field. */
export function parseLayout(raw: string | null): NewLookLayout {
  const layout = defaultLayout()
  if (raw === null) return layout
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return layout
  }
  if (!isRecord(parsed)) return layout
  if (isRecord(parsed.panels)) {
    const p = parsed.panels
    for (const key of PANEL_KEYS) {
      if (typeof p[key] === 'boolean') layout.panels[key] = p[key]
    }
  }
  if (isRecord(parsed.sizes)) {
    const s = parsed.sizes
    for (const key of AREA_KEYS) layout.sizes[key] = cleanWeight(s[key], DEFAULT_SIZES[key])
  }
  if (typeof parsed.locked === 'boolean') layout.locked = parsed.locked
  if (isLayoutId(parsed.layoutId)) layout.layoutId = parsed.layoutId
  return layout
}

export function loadLayout(storage: Pick<Storage, 'getItem'> | undefined): NewLookLayout {
  try {
    return parseLayout(storage?.getItem(NEW_LOOK_LAYOUT_KEY) ?? null)
  } catch {
    // Storage can throw (privacy mode, blocked cookies) — use the defaults.
    return defaultLayout()
  }
}

export function saveLayout(storage: Pick<Storage, 'setItem'> | undefined, layout: NewLookLayout): void {
  try {
    storage?.setItem(NEW_LOOK_LAYOUT_KEY, JSON.stringify(layout))
  } catch {
    // intentionally empty — best-effort persistence; ignore quota/availability errors
  }
}

/** One area of a split as measured on screen. */
export interface MeasuredArea {
  id: AreaKey
  /** Current size in px along the split's direction. */
  px: number
}

/**
 * How far the divider between `a` and `b` may move (px, negative = towards
 * `a`) without either going below its minimum. Returns `[0, 0]` when neither
 * can give anything, e.g. both are already at their minimum and the row scrolls.
 * `minSizes` replaces `MIN_SIZES` where a split has a larger minimum for now
 * (the bottom row with the controller's PGM row on, OL-134 #399).
 */
export function dividerRange(a: MeasuredArea, b: MeasuredArea, minSizes: Readonly<Sizes> = MIN_SIZES): [number, number] {
  const lo = Math.min(0, minSizes[a.id] - a.px)
  const hi = Math.max(0, b.px - minSizes[b.id])
  return [lo, hi]
}

export function clampDelta(a: MeasuredArea, b: MeasuredArea, delta: number, minSizes: Readonly<Sizes> = MIN_SIZES): number {
  const [lo, hi] = dividerRange(a, b, minSizes)
  return Math.min(hi, Math.max(lo, delta))
}

/**
 * Move the divider after area `index - 1` by `delta` px. Returns the new
 * weights for every area of the split (their measured px, with the two
 * neighbours changed), or `null` when nothing moves.
 */
export function moveDivider(areas: readonly MeasuredArea[], index: number, delta: number, minSizes: Readonly<Sizes> = MIN_SIZES): Partial<Sizes> | null {
  const a = areas[index - 1]
  const b = areas[index]
  if (!a || !b) return null
  const d = clampDelta(a, b, delta, minSizes)
  if (d === 0) return null
  const next: Partial<Sizes> = {}
  for (const area of areas) next[area.id] = cleanWeight(Math.round(area.px), DEFAULT_SIZES[area.id])
  next[a.id] = cleanWeight(Math.round(a.px + d), DEFAULT_SIZES[a.id])
  next[b.id] = cleanWeight(Math.round(b.px - d), DEFAULT_SIZES[b.id])
  return next
}

/**
 * Double-click reset: give the two neighbours their default proportions of
 * the space they share now, so no other panel moves.
 */
export function resetPair(sizes: Sizes, a: AreaKey, b: AreaKey): Sizes {
  const total = sizes[a] + sizes[b]
  const share = DEFAULT_SIZES[a] / (DEFAULT_SIZES[a] + DEFAULT_SIZES[b])
  return { ...sizes, [a]: cleanWeight(total * share, DEFAULT_SIZES[a]), [b]: cleanWeight(total * (1 - share), DEFAULT_SIZES[b]) }
}
