import { Fragment, useCallback, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { MIN_SIZES, moveDivider, dividerRange, type AreaKey, type MeasuredArea, type Sizes } from '@/lib/panel-layout'

/**
 * Resizable split for the new-look production screen (OL-108a, #325).
 *
 * Areas share the split by weight (`flex-grow`) and never go below their
 * minimum (`min-width` / `min-height`), so they always fill the space; when
 * the minimums do not fit, the container scrolls (the caller sets overflow).
 *
 * Dragging a divider only moves a line. The areas change size once, when the
 * divider is released, and only through their `flex` style — their children
 * keep the same React identity, so a video in a panel is never remounted or
 * reconnected by a resize.
 */

/** Keyboard step in px; with Shift held, `KEY_STEP_LARGE`. */
export const KEY_STEP = 10
export const KEY_STEP_LARGE = 50

export interface SplitArea {
  id: AreaKey
  label: string
  node: ReactNode
  className?: string
}

interface SplitGroupProps {
  /** `row`: areas side by side, dividers move left/right. `column`: stacked, dividers move up/down. */
  direction: 'row' | 'column'
  areas: SplitArea[]
  sizes: Sizes
  locked: boolean
  onResize: (sizes: Partial<Sizes>) => void
  onResetPair: (a: AreaKey, b: AreaKey) => void
  /**
   * Larger minimums than `MIN_SIZES` for some areas, for now (OL-134, #399:
   * the bottom row while the controller's PGM row is on). Used for the area's
   * `min-width` / `min-height` and for how far a divider may move.
   */
  minSizes?: Partial<Sizes>
  className?: string
}

export function SplitGroup({ direction, areas, sizes, locked, onResize, onResetPair, minSizes: minOverrides, className }: SplitGroupProps) {
  const elements = useRef(new Map<AreaKey, HTMLElement>())
  const isRow = direction === 'row'
  const minSizes = useMemo<Sizes>(() => ({ ...MIN_SIZES, ...minOverrides }), [minOverrides])

  const measure = useCallback((): MeasuredArea[] => areas.map(({ id }) => {
    const rect = elements.current.get(id)?.getBoundingClientRect()
    return { id, px: rect ? (isRow ? rect.width : rect.height) : 0 }
  }), [areas, isRow])

  return (
    <div className={cn('flex min-w-0 min-h-0', isRow ? 'flex-row' : 'flex-col', className)}>
      {areas.map((area, i) => {
        const prev = areas[i - 1]
        return (
          // Keyed by area id, with the divider as the first child of the
          // fragment: showing or hiding another panel never shifts this
          // area's position in the tree, so its content is not remounted.
          <Fragment key={area.id}>
            {prev && (
              <Divider
                orientation={isRow ? 'vertical' : 'horizontal'}
                label={`Resize ${prev.label} and ${area.label}`}
                locked={locked}
                valueNow={Math.round((100 * sizes[prev.id]) / (sizes[prev.id] + sizes[area.id]))}
                getRange={() => {
                  const m = measure()
                  const a = m[i - 1]
                  const b = m[i]
                  return a && b ? dividerRange(a, b, minSizes) : [0, 0]
                }}
                onMove={(delta) => {
                  const next = moveDivider(measure(), i, delta, minSizes)
                  if (next) onResize(next)
                }}
                onReset={() => onResetPair(prev.id, area.id)}
              />
            )}
            <div
              ref={(el) => {
                if (el) elements.current.set(area.id, el)
                else elements.current.delete(area.id)
              }}
              data-area={area.id}
              className={cn('flex min-w-0 min-h-0 overflow-hidden', area.className)}
              style={{
                flex: `${sizes[area.id]} 1 0px`,
                ...(isRow ? { minWidth: minSizes[area.id] } : { minHeight: minSizes[area.id] }),
              }}
            >
              {area.node}
            </div>
          </Fragment>
        )
      })}
    </div>
  )
}

interface DividerProps {
  /** `vertical`: a line between columns that moves left/right. */
  orientation: 'vertical' | 'horizontal'
  label: string
  locked: boolean
  /** Share of the first neighbour, 0–100, for assistive technology. */
  valueNow: number
  /** Allowed movement in px, read when a drag starts. */
  getRange: () => [number, number]
  onMove: (delta: number) => void
  onReset: () => void
}

export function Divider({ orientation, label, locked, valueNow, getRange, onMove, onReset }: DividerProps) {
  const vertical = orientation === 'vertical'
  // Only the divider re-renders while dragging; the panels wait for the release.
  const [dragDelta, setDragDelta] = useState<number | null>(null)
  const drag = useRef<{ start: number; range: [number, number]; delta: number; pointerId: number } | null>(null)

  const endDrag = (commit: boolean, target?: HTMLElement) => {
    const d = drag.current
    drag.current = null
    setDragDelta(null)
    if (!d) return
    if (target?.hasPointerCapture?.(d.pointerId)) target.releasePointerCapture(d.pointerId)
    if (commit && !locked && d.delta !== 0) onMove(d.delta)
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (locked || e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drag.current = { start: vertical ? e.clientX : e.clientY, range: getRange(), delta: 0, pointerId: e.pointerId }
    setDragDelta(0)
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const raw = (vertical ? e.clientX : e.clientY) - d.start
    const delta = Math.min(d.range[1], Math.max(d.range[0], raw))
    if (delta === d.delta) return
    d.delta = delta
    setDragDelta(delta)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && drag.current) {
      e.preventDefault()
      endDrag(false, e.currentTarget)
      return
    }
    if (locked) return
    const back = vertical ? 'ArrowLeft' : 'ArrowUp'
    const forward = vertical ? 'ArrowRight' : 'ArrowDown'
    if (e.key !== back && e.key !== forward) return
    e.preventDefault()
    const step = e.shiftKey ? KEY_STEP_LARGE : KEY_STEP
    onMove(e.key === back ? -step : step)
  }

  return (
    <div
      role="separator"
      aria-orientation={orientation}
      aria-label={label}
      aria-valuenow={valueNow}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-disabled={locked || undefined}
      tabIndex={0}
      title={locked ? 'Layout is locked' : 'Drag, or use the arrow keys. Double-click to reset.'}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => endDrag(true, e.currentTarget)}
      onPointerCancel={(e) => endDrag(false, e.currentTarget)}
      onLostPointerCapture={() => { if (drag.current) endDrag(true) }}
      onDoubleClick={() => { if (!locked) onReset() }}
      onKeyDown={onKeyDown}
      className={cn(
        'group relative flex-none select-none touch-none outline-none',
        vertical ? 'w-2' : 'h-2',
        locked ? 'cursor-default' : vertical ? 'cursor-col-resize' : 'cursor-row-resize',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute pointer-events-none transition-colors',
          vertical ? 'top-0 bottom-0 left-[3px] w-[2px]' : 'left-0 right-0 top-[3px] h-[2px]',
          locked
            ? 'bg-transparent'
            : 'bg-transparent group-hover:bg-[var(--nl-line)] group-focus-visible:bg-[var(--nl-accent)]',
        )}
      />
      {dragDelta !== null && (
        <span
          aria-hidden="true"
          data-testid="divider-drag-line"
          className={cn(
            'absolute z-20 pointer-events-none bg-[var(--nl-accent)]',
            vertical ? 'top-0 bottom-0 left-[3px] w-[2px]' : 'left-0 right-0 top-[3px] h-[2px]',
          )}
          style={{ transform: vertical ? `translateX(${dragDelta}px)` : `translateY(${dragDelta}px)` }}
        />
      )}
    </div>
  )
}
