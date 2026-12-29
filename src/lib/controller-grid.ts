/**
 * Rows and columns of the new-look controller's source buttons (OL-109a,
 * #334; OL-109b, #335). The PGM row uses the same placement, so a source sits
 * in the same place in both.
 *
 * When the production reports the multiviewer's grid (OL-121, open-live#735:
 * `multiviewGrid` on the production and the `MULTIVIEW_GRID` WS frame) the
 * buttons take its rows, columns and tile order, so each button sits where its
 * tile sits on the multiviewer. When it reports none, or a grid the buttons do
 * not fit, Studio places the buttons itself: one row for up to
 * {@link MAX_SINGLE_ROW} buttons, otherwise the fewest rows of at most that
 * many buttons, filled evenly.
 */
export interface ButtonGrid {
  rows: number
  cols: number
}

/** Up to this many buttons stay in one row. */
export const MAX_SINGLE_ROW = 6

/** OL-109a's own placement, used when the production reports no multiviewer grid. */
export function placeSourceButtons(count: number): ButtonGrid {
  if (count <= MAX_SINGLE_ROW) return { rows: 1, cols: Math.max(1, count) }
  const rows = Math.ceil(count / MAX_SINGLE_ROW)
  return { rows, cols: Math.ceil(count / rows) }
}

// --------------- The multiviewer's grid (OL-121) ---------------

export const MULTIVIEW_LAYOUTS = ['standard', 'large'] as const
export type MultiviewLayout = (typeof MULTIVIEW_LAYOUTS)[number]

/**
 * One multiview tile, in the stored identity Studio uses (open-live#463).
 * `mixerInput: null` is an input tile with no assignment (Strom's minimum of
 * two inputs, open-live#676), shown as an empty cell, never as a source.
 */
export type MultiviewGridTile =
  | { kind: 'input'; mixerInput: string | null }
  | { kind: 'pip'; pip: number }

/**
 * The multiviewer's thumbnail grid of the running activation, as open-live
 * reports it (OL-121, open-live docs/specs/multiviewer-tile-layout.md §2.3).
 * Tile `r, c` (0-based) is `tiles[r * cols + c]`; the trailing
 * `rows * cols - tiles.length` cells are empty.
 */
export interface MultiviewGrid {
  layout: MultiviewLayout
  rows: number
  cols: number
  inputs: number
  pips: number
  order: 'inputs-then-pips'
  tiles: MultiviewGridTile[]
}

const isCount = (v: unknown, min: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min

function parseTile(v: unknown): MultiviewGridTile | null {
  if (!v || typeof v !== 'object') return null
  const t = v as Record<string, unknown>
  if (t['kind'] === 'input' && (typeof t['mixerInput'] === 'string' || t['mixerInput'] === null)) {
    return { kind: 'input', mixerInput: t['mixerInput'] }
  }
  if (t['kind'] === 'pip' && isCount(t['pip'], 0)) return { kind: 'pip', pip: t['pip'] }
  return null
}

/**
 * Validates a reported grid (REST `multiviewGrid` or the WS frame's `grid`).
 * Anything that is not a grid Studio can follow, including an order it does not
 * know, is `null`: a wrong grid would misplace the buttons, a missing one only
 * falls back to Studio's own placement.
 */
export function parseMultiviewGrid(v: unknown): MultiviewGrid | null {
  if (!v || typeof v !== 'object') return null
  const g = v as Record<string, unknown>
  const { layout, rows, cols, inputs, pips, order, tiles } = g
  if (typeof layout !== 'string' || !(MULTIVIEW_LAYOUTS as readonly string[]).includes(layout)) return null
  if (!isCount(rows, 1) || !isCount(cols, 1) || !isCount(inputs, 0) || !isCount(pips, 0)) return null
  if (order !== 'inputs-then-pips' || !Array.isArray(tiles)) return null
  if (tiles.length !== inputs + pips || tiles.length > rows * cols) return null
  const parsed: MultiviewGridTile[] = []
  for (const [i, raw] of (tiles as unknown[]).entries()) {
    const tile = parseTile(raw)
    // Inputs first, then the PiPs.
    if (!tile || (tile.kind === 'input') !== i < inputs) return null
    parsed.push(tile)
  }
  return { layout: layout as MultiviewLayout, rows, cols, inputs, pips, order, tiles: parsed }
}

// --------------- Placing the buttons ---------------

/** What a controller button switches to: a mixer input or a PiP. */
export type GridTarget = { kind: 'input'; mixerInput: string } | { kind: 'pip'; pip: number }

export interface ButtonLayout extends ButtonGrid {
  /**
   * The grid's cells in row-major order: the index of the button in that cell,
   * or `null` for an empty cell. Trailing empty cells are left out.
   */
  cells: Array<number | null>
  /** True when the placement follows the multiviewer's grid. */
  fromMultiview: boolean
}

/**
 * Places the buttons for `targets` (in bus order). With a reported grid every
 * button goes to its tile's cell; a tile with no button (an unassigned input,
 * or a PiP not known yet) stays empty. When there is no grid, a button has no
 * tile, or two tiles name the same button, OL-109a's placement is used, in bus
 * order.
 */
export function layoutControllerButtons(targets: readonly GridTarget[], grid?: MultiviewGrid | null): ButtonLayout {
  const fromGrid = grid ? followMultiviewGrid(targets, grid) : null
  if (fromGrid) return fromGrid
  return { ...placeSourceButtons(targets.length), cells: targets.map((_, i) => i), fromMultiview: false }
}

function followMultiviewGrid(targets: readonly GridTarget[], grid: MultiviewGrid): ButtonLayout | null {
  if (grid.order !== 'inputs-then-pips' || grid.tiles.length > grid.rows * grid.cols) return null
  const indexOf = new Map(targets.map((t, i) => [t.kind === 'input' ? `input:${t.mixerInput}` : `pip:${t.pip}`, i]))
  const placed = new Set<number>()
  const cells: Array<number | null> = []
  for (const tile of grid.tiles) {
    const i = tile.kind === 'input' && tile.mixerInput === null
      ? undefined
      : indexOf.get(tile.kind === 'input' ? `input:${tile.mixerInput}` : `pip:${tile.pip}`)
    if (i !== undefined && placed.has(i)) return null
    if (i !== undefined) placed.add(i)
    cells.push(i ?? null)
  }
  if (placed.size !== targets.length) return null
  while (cells.length > 0 && cells[cells.length - 1] === null) cells.pop()
  return { rows: grid.rows, cols: grid.cols, cells, fromMultiview: true }
}
