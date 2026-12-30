/**
 * The bottom row's minimum height with the new-look PGM row on (OL-134, #399).
 * Pixels cannot be measured in tests, so the sum is checked against the
 * controller's sizes, and against the laptop windows of the issue.
 */
import { describe, expect, it } from 'vitest'
import { MIN_SIZES } from './panel-layout'
import {
  CONTROLLER_FIXED_PX,
  PAIRED_AREA_GAP_PX,
  PAIRED_FULL_ROWS,
  PAIRED_GRID_GAP_PX,
  PAIRED_ROW_MIN_PX,
  pairedBottomRowMin,
  pairedRowsHeight,
} from './paired-controller-height'

describe('pairedRowsHeight', () => {
  it('is the rows at their minimum plus the gaps between them', () => {
    expect(pairedRowsHeight(0)).toBe(0)
    expect(pairedRowsHeight(1)).toBe(PAIRED_ROW_MIN_PX)
    expect(pairedRowsHeight(2)).toBe(2 * PAIRED_ROW_MIN_PX + PAIRED_GRID_GAP_PX)
    expect(pairedRowsHeight(3)).toBe(3 * PAIRED_ROW_MIN_PX + 2 * PAIRED_GRID_GAP_PX)
  })
})

describe('pairedBottomRowMin', () => {
  it('fits the fixed parts and every row of both areas when there are at most two rows', () => {
    for (const rows of [1, 2]) {
      expect(pairedBottomRowMin(rows)).toBe(CONTROLLER_FIXED_PX + 2 * pairedRowsHeight(rows) + PAIRED_AREA_GAP_PX)
    }
    // 4 sources and a PiP with Large tiles: 2 rows. Was 270, which left the source buttons below the fold.
    expect(pairedBottomRowMin(2)).toBe(371)
    expect(pairedBottomRowMin(2)).toBeGreaterThan(MIN_SIZES.bottomRow)
  })

  it('keeps two full rows of each area for larger grids (12 sources and a PiP), which then scroll in their area', () => {
    expect(PAIRED_FULL_ROWS).toBe(2)
    for (const rows of [3, 4, 8]) expect(pairedBottomRowMin(rows)).toBe(pairedBottomRowMin(2))
    // At least one full row of each.
    expect(pairedBottomRowMin(4) - CONTROLLER_FIXED_PX - PAIRED_AREA_GAP_PX).toBeGreaterThanOrEqual(2 * PAIRED_ROW_MIN_PX)
  })

  it('is the static minimum when there are no buttons, and never less than it', () => {
    expect(pairedBottomRowMin(0)).toBe(MIN_SIZES.bottomRow)
    expect(pairedBottomRowMin(-1)).toBe(MIN_SIZES.bottomRow)
    expect(pairedBottomRowMin(Number.NaN)).toBe(MIN_SIZES.bottomRow)
    for (const rows of [1, 2, 3]) expect(pairedBottomRowMin(rows)).toBeGreaterThanOrEqual(MIN_SIZES.bottomRow)
  })

  it('still leaves the video row its minimum in a 1440 x 720 window (48 px top bar, 8 px divider)', () => {
    const workspace = 720 - 48
    expect(MIN_SIZES.videoRow + 8 + pairedBottomRowMin(4)).toBeLessThanOrEqual(workspace)
  })
})
