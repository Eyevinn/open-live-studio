import { useMemo } from 'react'
import type { AreaKey, Sizes } from '@/lib/panel-layout'
import { SplitGroup, type SplitArea } from './SplitGroup'

/**
 * The new-look production screen below the top bar (OL-108a, #325), on
 * desktop widths: the video row (multiviewer, PGM) over the bottom row
 * (controller, Looks, Clips, Guests, PiP, audio), with a divider between the
 * rows, between the two video panels, and between the bottom panels.
 *
 * The bottom row scrolls sideways when its panels' minimum widths do not fit;
 * the whole screen scrolls down when the two rows' minimum heights do not.
 * Tablets and phones do not use this (see ControllerPage).
 */
interface ProductionWorkspaceProps {
  videoAreas: SplitArea[]
  bottomAreas: SplitArea[]
  sizes: Sizes
  locked: boolean
  onResize: (sizes: Partial<Sizes>) => void
  onResetPair: (a: AreaKey, b: AreaKey) => void
  /**
   * The bottom row's minimum height in px when it must be larger than
   * `MIN_SIZES.bottomRow` (OL-134, #399: the controller's PGM row is on).
   * Undefined keeps the static minimum.
   */
  bottomRowMin?: number
}

export function ProductionWorkspace({ videoAreas, bottomAreas, sizes, locked, onResize, onResetPair, bottomRowMin }: ProductionWorkspaceProps) {
  const split = { sizes, locked, onResize, onResetPair }
  const rows: SplitArea[] = []
  if (videoAreas.length > 0) {
    rows.push({
      id: 'videoRow',
      label: 'video row',
      className: 'px-3 pt-2',
      node: <SplitGroup direction="row" areas={videoAreas} className="flex-1" {...split} />,
    })
  }
  if (bottomAreas.length > 0) {
    rows.push({
      id: 'bottomRow',
      label: 'bottom row',
      className: 'px-3 pb-3',
      // overflow-x-auto: when the panels' minimum widths do not fit, scroll sideways instead of squeezing them.
      node: <SplitGroup direction="row" areas={bottomAreas} className="flex-1 overflow-x-auto overflow-y-hidden" {...split} />,
    })
  }
  const rowMins = useMemo(() => (bottomRowMin === undefined ? undefined : { bottomRow: bottomRowMin }), [bottomRowMin])
  return (
    <SplitGroup
      direction="column"
      areas={rows}
      minSizes={rowMins}
      className="nl-surface flex-1 overflow-y-auto overflow-x-hidden"
      {...split}
    />
  )
}
