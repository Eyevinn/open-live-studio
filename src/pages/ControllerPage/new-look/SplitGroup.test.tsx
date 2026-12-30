// @vitest-environment jsdom
/**
 * Dividers of the new-look production screen (OL-108a, #325): pointer and
 * keyboard, minimum sizes, double-click reset, lock, and that a drag never
 * remounts or re-renders the panels until the divider is released.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useEffect } from 'react'
import { DEFAULT_SIZES, type AreaKey, type Sizes } from '@/lib/panel-layout'
import { KEY_STEP, KEY_STEP_LARGE, SplitGroup, type SplitArea } from './SplitGroup'

/** On-screen size of each area, read by the stubbed getBoundingClientRect. */
let px: Partial<Record<AreaKey, number>> = {}

beforeEach(() => {
  px = { multiviewer: 800, pgm: 600 }
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const size = px[this.dataset.area as AreaKey] ?? 0
    return { x: 0, y: 0, top: 0, left: 0, bottom: size, right: size, width: size, height: size, toJSON: () => ({}) }
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const counts = { mounts: 0, renders: 0 }

/** Stands in for a video panel: counts mounts (a remount would reconnect WHEP) and renders. */
function FakeVideo() {
  counts.renders++
  useEffect(() => { counts.mounts++ }, [])
  return <div>video</div>
}

function setup({ locked = false, sizes = DEFAULT_SIZES as Sizes } = {}) {
  counts.mounts = 0
  counts.renders = 0
  const onResize = vi.fn()
  const onResetPair = vi.fn()
  const areas: SplitArea[] = [
    { id: 'multiviewer', label: 'Multiviewer', node: <FakeVideo /> },
    { id: 'pgm', label: 'PGM', node: <div>pgm</div> },
  ]
  const view = render(
    <SplitGroup direction="row" areas={areas} sizes={sizes} locked={locked} onResize={onResize} onResetPair={onResetPair} />,
  )
  const divider = screen.getByRole('separator', { name: 'Resize Multiviewer and PGM' })
  return { ...view, areas, onResize, onResetPair, divider }
}

describe('SplitGroup dividers', () => {
  it('renders one focusable vertical separator between two areas, sized by weight with a minimum', () => {
    const { divider, container } = setup()
    expect(screen.getAllByRole('separator')).toHaveLength(1)
    expect(divider.getAttribute('aria-orientation')).toBe('vertical')
    expect(divider.tabIndex).toBe(0)
    expect(divider.getAttribute('aria-valuenow')).toBe('50')
    const mv = container.querySelector<HTMLElement>('[data-area="multiviewer"]')!
    expect(mv.style.flex).toBe('900 1 0px')
    expect(mv.style.minWidth).toBe('320px')
  })

  it('a pointer drag only moves a line, then resizes once on release', () => {
    const { divider, onResize } = setup()
    fireEvent.pointerDown(divider, { button: 0, pointerId: 1, clientX: 500 })
    fireEvent.pointerMove(divider, { pointerId: 1, clientX: 560 })
    const line = screen.getByTestId('divider-drag-line')
    expect(line.style.transform).toBe('translateX(60px)')
    expect(onResize).not.toHaveBeenCalled()

    fireEvent.pointerUp(divider, { pointerId: 1, clientX: 560 })
    expect(onResize).toHaveBeenCalledTimes(1)
    expect(onResize).toHaveBeenCalledWith({ multiviewer: 860, pgm: 540 })
    expect(screen.queryByTestId('divider-drag-line')).toBeNull()
  })

  it('the drag line stops at the minimum size of the shrinking panel', () => {
    const { divider, onResize } = setup()
    fireEvent.pointerDown(divider, { button: 0, pointerId: 1, clientX: 500 })
    fireEvent.pointerMove(divider, { pointerId: 1, clientX: 1500 })
    // PGM is 600 and may shrink to 320.
    expect(screen.getByTestId('divider-drag-line').style.transform).toBe('translateX(280px)')
    fireEvent.pointerMove(divider, { pointerId: 1, clientX: -1500 })
    // The multiviewer is 800 and may shrink to 320.
    expect(screen.getByTestId('divider-drag-line').style.transform).toBe('translateX(-480px)')
    fireEvent.pointerUp(divider, { pointerId: 1 })
    expect(onResize).toHaveBeenCalledWith({ multiviewer: 320, pgm: 1080 })
  })

  it('a long drag neither remounts nor re-renders the panels', () => {
    const { divider } = setup()
    expect(counts.mounts).toBe(1)
    const rendersBefore = counts.renders
    fireEvent.pointerDown(divider, { button: 0, pointerId: 1, clientX: 500 })
    for (let x = 500; x < 700; x += 2) fireEvent.pointerMove(divider, { pointerId: 1, clientX: x })
    expect(counts.renders).toBe(rendersBefore)
    fireEvent.pointerUp(divider, { pointerId: 1 })
    expect(counts.mounts).toBe(1)
  })

  it('a click without movement, Escape or a cancelled pointer does not resize', () => {
    const { divider, onResize } = setup()
    fireEvent.pointerDown(divider, { button: 0, pointerId: 1, clientX: 500 })
    fireEvent.pointerUp(divider, { pointerId: 1, clientX: 500 })
    fireEvent.pointerDown(divider, { button: 0, pointerId: 2, clientX: 500 })
    fireEvent.pointerMove(divider, { pointerId: 2, clientX: 540 })
    fireEvent.keyDown(divider, { key: 'Escape' })
    expect(screen.queryByTestId('divider-drag-line')).toBeNull()
    fireEvent.pointerUp(divider, { pointerId: 2, clientX: 540 })
    fireEvent.pointerDown(divider, { button: 0, pointerId: 3, clientX: 500 })
    fireEvent.pointerMove(divider, { pointerId: 3, clientX: 540 })
    fireEvent.pointerCancel(divider, { pointerId: 3 })
    expect(onResize).not.toHaveBeenCalled()
  })

  it('moves with the arrow keys, further with Shift, and ignores the other axis', () => {
    const { divider, onResize } = setup()
    fireEvent.keyDown(divider, { key: 'ArrowRight' })
    expect(onResize).toHaveBeenLastCalledWith({ multiviewer: 800 + KEY_STEP, pgm: 600 - KEY_STEP })
    fireEvent.keyDown(divider, { key: 'ArrowLeft', shiftKey: true })
    expect(onResize).toHaveBeenLastCalledWith({ multiviewer: 800 - KEY_STEP_LARGE, pgm: 600 + KEY_STEP_LARGE })
    fireEvent.keyDown(divider, { key: 'ArrowUp' })
    fireEvent.keyDown(divider, { key: 'ArrowDown' })
    expect(onResize).toHaveBeenCalledTimes(2)
  })

  it('the keyboard also stops at the minimum size', () => {
    px = { multiviewer: 800, pgm: 325 }
    const { divider, onResize } = setup()
    fireEvent.keyDown(divider, { key: 'ArrowRight' })
    expect(onResize).toHaveBeenLastCalledWith({ multiviewer: 805, pgm: 320 })
    px = { multiviewer: 805, pgm: 320 }
    fireEvent.keyDown(divider, { key: 'ArrowRight' })
    expect(onResize).toHaveBeenCalledTimes(1)
  })

  it('a horizontal divider (column split) moves with up and down', () => {
    px = { videoRow: 600, bottomRow: 400 }
    const onResize = vi.fn()
    render(
      <SplitGroup
        direction="column"
        areas={[{ id: 'videoRow', label: 'video row', node: null }, { id: 'bottomRow', label: 'bottom row', node: null }]}
        sizes={DEFAULT_SIZES}
        locked={false}
        onResize={onResize}
        onResetPair={vi.fn()}
      />,
    )
    const divider = screen.getByRole('separator', { name: 'Resize video row and bottom row' })
    expect(divider.getAttribute('aria-orientation')).toBe('horizontal')
    fireEvent.keyDown(divider, { key: 'ArrowRight' })
    expect(onResize).not.toHaveBeenCalled()
    fireEvent.keyDown(divider, { key: 'ArrowDown' })
    expect(onResize).toHaveBeenLastCalledWith({ videoRow: 610, bottomRow: 390 })
    fireEvent.pointerDown(divider, { button: 0, pointerId: 1, clientY: 100 })
    fireEvent.pointerMove(divider, { pointerId: 1, clientY: 40 })
    expect(screen.getByTestId('divider-drag-line').style.transform).toBe('translateY(-60px)')
    fireEvent.pointerUp(divider, { pointerId: 1 })
    expect(onResize).toHaveBeenLastCalledWith({ videoRow: 540, bottomRow: 460 })
  })

  it('a larger minimum passed by the caller sets the area\'s min-height and stops the divider there (OL-134, #399)', () => {
    px = { videoRow: 600, bottomRow: 400 }
    const onResize = vi.fn()
    const rows: SplitArea[] = [{ id: 'videoRow', label: 'video row', node: null }, { id: 'bottomRow', label: 'bottom row', node: null }]
    const props = { direction: 'column' as const, areas: rows, sizes: DEFAULT_SIZES as Sizes, locked: false, onResize, onResetPair: vi.fn() }
    const { container, rerender } = render(<SplitGroup {...props} minSizes={{ bottomRow: 380 }} />)
    const area = (id: AreaKey) => container.querySelector<HTMLElement>(`[data-area="${id}"]`)!
    expect(area('bottomRow').style.minHeight).toBe('380px')
    expect(area('videoRow').style.minHeight).toBe('230px')
    const divider = screen.getByRole('separator', { name: 'Resize video row and bottom row' })
    fireEvent.pointerDown(divider, { button: 0, pointerId: 1, clientY: 100 })
    fireEvent.pointerMove(divider, { pointerId: 1, clientY: 200 })
    // 400 - 380: the bottom row gives at most 20 px, not the 130 px down to the static 270.
    expect(screen.getByTestId('divider-drag-line').style.transform).toBe('translateY(20px)')
    fireEvent.pointerUp(divider, { pointerId: 1 })
    expect(onResize).toHaveBeenLastCalledWith({ videoRow: 620, bottomRow: 380 })

    // Without it, the static minimum again.
    rerender(<SplitGroup {...props} />)
    expect(area('bottomRow').style.minHeight).toBe('270px')
  })

  it('a double-click resets the two neighbours', () => {
    const { divider, onResetPair } = setup()
    fireEvent.doubleClick(divider)
    expect(onResetPair).toHaveBeenCalledWith('multiviewer', 'pgm')
  })

  it('with the layout locked, no pointer, key or double-click moves the divider', () => {
    const { divider, onResize, onResetPair } = setup({ locked: true })
    expect(divider.getAttribute('aria-disabled')).toBe('true')
    fireEvent.pointerDown(divider, { button: 0, pointerId: 1, clientX: 500 })
    fireEvent.pointerMove(divider, { pointerId: 1, clientX: 600 })
    expect(screen.queryByTestId('divider-drag-line')).toBeNull()
    fireEvent.pointerUp(divider, { pointerId: 1, clientX: 600 })
    fireEvent.keyDown(divider, { key: 'ArrowRight' })
    fireEvent.doubleClick(divider)
    expect(onResize).not.toHaveBeenCalled()
    expect(onResetPair).not.toHaveBeenCalled()
  })

  it('hiding the first panel does not remount the second', () => {
    counts.mounts = 0
    const props = { sizes: DEFAULT_SIZES, locked: false, onResize: vi.fn(), onResetPair: vi.fn() }
    const { rerender } = render(
      <SplitGroup direction="row" areas={[{ id: 'pgm', label: 'PGM', node: null }, { id: 'multiviewer', label: 'Multiviewer', node: <FakeVideo /> }]} {...props} />,
    )
    rerender(<SplitGroup direction="row" areas={[{ id: 'multiviewer', label: 'Multiviewer', node: <FakeVideo /> }]} {...props} />)
    expect(screen.queryAllByRole('separator')).toHaveLength(0)
    expect(counts.mounts).toBe(1)
  })
})
