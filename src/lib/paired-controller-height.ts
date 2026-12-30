import { MIN_SIZES } from './panel-layout'

/**
 * How low the new-look bottom row may get while the controller's PGM row is
 * on (OL-134, #399).
 *
 * With the PGM row on, the PGM buttons and the source buttons each scroll in
 * their own area, and the two areas share the free height equally. The
 * static bottom-row minimum (`MIN_SIZES.bottomRow`, 270 px) leaves too little
 * room for both: with 4 sources and a PiP in two rows, the source buttons
 * ended up below the fold. While the PGM row is on, the bottom row is
 * therefore never lower than the controller's fixed parts plus
 * {@link PAIRED_FULL_ROWS} full rows of PGM buttons and of source buttons
 * (fewer when the grid has fewer rows). Larger grids scroll inside their area.
 *
 * jsdom cannot measure pixels, so this is worked out from the sizes the
 * controller is built with; the constants below must follow its classes.
 */

/** A button row with the PGM row on: never lower than this, in both areas (OL-127, #374). */
export const PAIRED_ROW_MIN_PX = 32
/** Gap between button rows inside a grid with the PGM row on (`gap-1`). */
export const PAIRED_GRID_GAP_PX = 4
/** Gap between the PGM area and the source area (`gap-1.5`). */
export const PAIRED_AREA_GAP_PX = 6
/** Rows of each area that are always fully visible with the PGM row on, when the grid has that many. */
export const PAIRED_FULL_ROWS = 2

/**
 * Everything in the bottom row that is not a button row, in px, with the
 * actions in their tallest (narrow, wrapped) form so the rows fit at any
 * controller width:
 *
 * - bottom row padding (`pb-3`): 12
 * - panel header (`h-[29px]`) and bottom padding (`pb-2.5`): 29 + 10
 * - gap between the button areas and the actions (`gap-2`): 8
 * - Take, the transition button and Fade to black (`min-h-12`): 48
 * - gap, then the transition chooser below them (2 × `h-7` + `gap-1.5`): 8 + 62
 * - gap, then the DSK row (`h-7`): 8 + 28
 * - a horizontal scrollbar when the bottom row scrolls sideways: 16
 */
export const CONTROLLER_FIXED_PX = 12 + 29 + 10 + 8 + 48 + 8 + 62 + 8 + 28 + 16

/** Height in px of `rows` full button rows in one area with the PGM row on. */
export function pairedRowsHeight(rows: number): number {
  if (rows <= 0) return 0
  return rows * PAIRED_ROW_MIN_PX + (rows - 1) * PAIRED_GRID_GAP_PX
}

/**
 * The bottom row's minimum height in px while the PGM row is on, for a
 * button grid of `gridRows` rows: room for the controller's fixed parts and
 * up to {@link PAIRED_FULL_ROWS} full rows of each area, and never less than
 * the static minimum. With no buttons it is the static minimum.
 */
export function pairedBottomRowMin(gridRows: number): number {
  const rows = Number.isFinite(gridRows) ? Math.min(Math.max(0, Math.floor(gridRows)), PAIRED_FULL_ROWS) : 0
  if (rows === 0) return MIN_SIZES.bottomRow
  const needed = CONTROLLER_FIXED_PX + 2 * pairedRowsHeight(rows) + PAIRED_AREA_GAP_PX
  return Math.max(MIN_SIZES.bottomRow, needed)
}
