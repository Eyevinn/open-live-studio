import { describe, expect, it } from 'vitest'
import {
  MAX_SINGLE_ROW,
  layoutControllerButtons,
  parseMultiviewGrid,
  placeSourceButtons,
  type GridTarget,
  type MultiviewGrid,
  type MultiviewLayout,
} from './controller-grid'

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
})

/** A grid as open-live reports it: `inputs` in tile order (null = unassigned), then `pips` PiP tiles. */
function mvGrid(layout: MultiviewLayout, rows: number, cols: number, inputs: Array<string | null>, pips = 0): MultiviewGrid {
  return {
    layout,
    rows,
    cols,
    inputs: inputs.length,
    pips,
    order: 'inputs-then-pips',
    tiles: [
      ...inputs.map((mixerInput) => ({ kind: 'input' as const, mixerInput })),
      ...Array.from({ length: pips }, (_, pip) => ({ kind: 'pip' as const, pip })),
    ],
  }
}

const inputs = (n: number) => Array.from({ length: n }, (_, i) => `video_in_${i}`)
/** Buttons in bus order: the sources, then the PiPs. */
const targets = (n: number, pips = 0): GridTarget[] => [
  ...inputs(n).map((mixerInput): GridTarget => ({ kind: 'input', mixerInput })),
  ...Array.from({ length: pips }, (_, pip): GridTarget => ({ kind: 'pip', pip })),
]
const range = (n: number) => Array.from({ length: n }, (_, i) => i)

describe('layoutControllerButtons: the multiviewer\'s grid (OL-109b)', () => {
  // Each case: the grid the multiviewer reports, which differs from OL-109a's
  // own placement where the layout allows, so following it is visible.
  const cases: Array<{ name: string; sources: number; pips: number; layout: MultiviewLayout; rows: number; cols: number }> = [
    { name: '3 sources, Standard', sources: 3, pips: 0, layout: 'standard', rows: 1, cols: 3 },
    { name: '3 sources, Large', sources: 3, pips: 0, layout: 'large', rows: 2, cols: 2 },
    { name: '12 sources, Standard', sources: 12, pips: 0, layout: 'standard', rows: 2, cols: 8 },
    { name: '12 sources, Large', sources: 12, pips: 0, layout: 'large', rows: 3, cols: 4 },
    { name: '12 sources and a PiP, Standard', sources: 12, pips: 1, layout: 'standard', rows: 2, cols: 7 },
    { name: '12 sources and a PiP, Large', sources: 12, pips: 1, layout: 'large', rows: 4, cols: 4 },
  ]

  it.each(cases)('$name: the same rows, columns and order as the tiles', ({ sources, pips, layout, rows, cols }) => {
    const placed = layoutControllerButtons(targets(sources, pips), mvGrid(layout, rows, cols, inputs(sources), pips))
    expect(placed).toEqual({ rows, cols, cells: range(sources + pips), fromMultiview: true })
  })

  it('puts the PiP in its tile\'s cell, after the inputs', () => {
    const placed = layoutControllerButtons(targets(12, 1), mvGrid('large', 4, 4, inputs(12), 1))
    const pipCell = placed.cells.indexOf(12)
    expect([Math.floor(pipCell / placed.cols), pipCell % placed.cols]).toEqual([3, 0])
  })

  it('follows the tile order, not the bus order', () => {
    const t = targets(3)
    const placed = layoutControllerButtons(t, mvGrid('standard', 1, 3, ['video_in_2', 'video_in_0', 'video_in_1']))
    expect(placed.cells).toEqual([2, 0, 1])
  })

  it('leaves a tile without a source empty, and drops trailing empty cells', () => {
    // One source: Strom still builds two input tiles (open-live#676).
    expect(layoutControllerButtons(targets(1), mvGrid('large', 1, 2, ['video_in_0', null]))).toEqual({ rows: 1, cols: 2, cells: [0], fromMultiview: true })
    expect(layoutControllerButtons(targets(1), mvGrid('large', 1, 2, [null, 'video_in_0'])).cells).toEqual([null, 0])
    // A PiP tile whose PiP is not known to the controller yet.
    expect(layoutControllerButtons(targets(2), mvGrid('standard', 1, 3, inputs(2), 1)).cells).toEqual([0, 1])
    // An input no longer assigned.
    expect(layoutControllerButtons(targets(1), mvGrid('standard', 1, 2, ['video_in_5', 'video_in_0'])).cells).toEqual([null, 0])
  })

  it('falls back to OL-109a\'s placement when no grid is reported', () => {
    for (const n of [3, 12, 13]) {
      const own = { ...placeSourceButtons(n), cells: range(n), fromMultiview: false }
      expect(layoutControllerButtons(targets(n), null)).toEqual(own)
      expect(layoutControllerButtons(targets(n), undefined)).toEqual(own)
      expect(layoutControllerButtons(targets(n))).toEqual(own)
    }
  })

  it('falls back when a button has no tile or two tiles name the same button', () => {
    // A source assigned after the grid was built.
    expect(layoutControllerButtons(targets(4), mvGrid('large', 2, 2, inputs(3))).fromMultiview).toBe(false)
    // A PiP with no tile.
    expect(layoutControllerButtons(targets(3, 1), mvGrid('large', 2, 2, inputs(3))).fromMultiview).toBe(false)
    expect(layoutControllerButtons(targets(2), mvGrid('standard', 1, 3, ['video_in_0', 'video_in_1', 'video_in_1'])).fromMultiview).toBe(false)
  })
})

describe('parseMultiviewGrid', () => {
  const valid = mvGrid('large', 4, 4, [...inputs(11), null], 1)

  it('accepts the OL-121 grid', () => {
    expect(parseMultiviewGrid(JSON.parse(JSON.stringify(valid)))).toEqual(valid)
    expect(parseMultiviewGrid(mvGrid('standard', 1, 3, inputs(3)))).toEqual(mvGrid('standard', 1, 3, inputs(3)))
  })

  it('treats anything else as no grid', () => {
    const broken: unknown[] = [
      null,
      undefined,
      'grid',
      { ...valid, layout: 'fill' },
      { ...valid, order: 'pips-then-inputs' },
      { ...valid, rows: 0 },
      { ...valid, cols: 1.5 },
      { ...valid, inputs: 11 },
      { ...valid, rows: 3 },
      { ...valid, tiles: 'none' },
      { ...valid, tiles: [...valid.tiles.slice(0, 11), { kind: 'pip', pip: 0 }, { kind: 'input', mixerInput: 'video_in_11' }] },
      { ...valid, tiles: [...valid.tiles.slice(0, 12), { kind: 'pip', pip: -1 }] },
      { ...valid, tiles: [{ kind: 'input', mixerInput: 3 }, ...valid.tiles.slice(1)] },
    ]
    for (const g of broken) expect(parseMultiviewGrid(g)).toBeNull()
  })
})
