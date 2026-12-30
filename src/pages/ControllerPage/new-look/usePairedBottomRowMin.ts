import { layoutControllerButtons, type GridTarget } from '@/lib/controller-grid'
import { pairedBottomRowMin } from '@/lib/paired-controller-height'
import { useProductionStore } from '@/store/production.store'
import { useMixerInputs } from '../useMixerInputs'
import { useMultiviewGrid } from '../useMultiviewGrid'

/**
 * The new-look bottom row's minimum height while the controller's PGM row is
 * on (OL-134, #399), from the same button grid the controller shows: its
 * sources and PiPs, placed as the multiviewer's tiles when the production
 * reports them. `undefined` (the static minimum) when `enabled` is false — the
 * PGM row is off, the controller is not in the bottom row, or the layout is not
 * the resizable one — or when there are no buttons.
 */
export function usePairedBottomRowMin(enabled: boolean): number | undefined {
  const { slots } = useMixerInputs()
  const pipCount = useProductionStore((s) => s.pips.length)
  const multiviewGrid = useMultiviewGrid()
  if (!enabled) return undefined
  const targets: GridTarget[] = [
    ...slots.map((slot): GridTarget => ({ kind: 'input', mixerInput: slot.mixerInput })),
    ...Array.from({ length: pipCount }, (_, pip): GridTarget => ({ kind: 'pip', pip })),
  ]
  if (targets.length === 0) return undefined
  return pairedBottomRowMin(layoutControllerButtons(targets, multiviewGrid).rows)
}
