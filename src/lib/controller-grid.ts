/**
 * Rows and columns of the new-look controller's source buttons (OL-109a,
 * #334). The PGM row uses the same placement, so a source sits in the same
 * place in both.
 *
 * When the production reports the multiviewer's grid (OL-121, wired in by
 * OL-109b #335) that grid is used, so the buttons match the multiviewer's
 * tiles. Until then, or when it reports none, Studio places the buttons itself:
 * one row for up to {@link MAX_SINGLE_ROW} buttons, otherwise the fewest rows
 * of at most that many buttons, filled evenly.
 */
export interface ButtonGrid {
  rows: number
  cols: number
}

/** Up to this many buttons stay in one row. */
export const MAX_SINGLE_ROW = 6

export function placeSourceButtons(count: number, reported?: ButtonGrid | null): ButtonGrid {
  if (
    reported
    && Number.isInteger(reported.rows) && Number.isInteger(reported.cols)
    && reported.rows > 0 && reported.cols > 0
    && reported.rows * reported.cols >= count
  ) {
    return { rows: reported.rows, cols: reported.cols }
  }
  if (count <= MAX_SINGLE_ROW) return { rows: 1, cols: Math.max(1, count) }
  const rows = Math.ceil(count / MAX_SINGLE_ROW)
  return { rows, cols: Math.ceil(count / rows) }
}
