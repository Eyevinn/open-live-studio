import { describe, expect, it } from 'vitest'
import { MAX_SINGLE_ROW, placeSourceButtons } from './controller-grid'

describe('placeSourceButtons', () => {
  it('puts few sources in one row', () => {
    expect(placeSourceButtons(0)).toEqual({ rows: 1, cols: 1 })
    expect(placeSourceButtons(3)).toEqual({ rows: 1, cols: 3 })
    expect(placeSourceButtons(MAX_SINGLE_ROW)).toEqual({ rows: 1, cols: MAX_SINGLE_ROW })
  })

  it('splits more sources into the fewest even rows', () => {
    expect(placeSourceButtons(7)).toEqual({ rows: 2, cols: 4 })
    expect(placeSourceButtons(12)).toEqual({ rows: 2, cols: 6 })
    expect(placeSourceButtons(13)).toEqual({ rows: 3, cols: 5 })
    expect(placeSourceButtons(16)).toEqual({ rows: 3, cols: 6 })
  })

  it('always has room for every button', () => {
    for (let n = 0; n <= 40; n++) {
      const { rows, cols } = placeSourceButtons(n)
      expect(rows * cols).toBeGreaterThanOrEqual(n)
      // No empty row.
      expect((rows - 1) * cols).toBeLessThan(Math.max(1, n))
    }
  })

  it('uses a reported grid that fits, and ignores one that does not', () => {
    expect(placeSourceButtons(5, { rows: 2, cols: 3 })).toEqual({ rows: 2, cols: 3 })
    expect(placeSourceButtons(7, { rows: 2, cols: 3 })).toEqual({ rows: 2, cols: 4 })
    expect(placeSourceButtons(3, { rows: 0, cols: 3 })).toEqual({ rows: 1, cols: 3 })
    expect(placeSourceButtons(3, null)).toEqual({ rows: 1, cols: 3 })
  })
})
