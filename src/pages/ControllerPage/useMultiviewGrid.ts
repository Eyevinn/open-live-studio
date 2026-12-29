import { useProductionStore } from '@/store/production.store'
import { useProductionsStore } from '@/store/productions.store'
import type { MultiviewGrid } from '@/lib/controller-grid'

/**
 * The multiviewer's tile grid of the active production (OL-121), for the
 * new-look controller's buttons (OL-109b, #335). The live `MULTIVIEW_GRID`
 * frame wins; before one arrives the REST `multiviewGrid` stands in. `null`
 * while the production is not active, or when it reports no grid.
 */
export function useMultiviewGrid(): MultiviewGrid | null {
  const fromWs = useProductionStore((s) => s.multiviewGrid)
  const activeProductionId = useProductionStore((s) => s.activeProductionId)
  const production = useProductionsStore((s) => s.productions.find((p) => p.id === activeProductionId))
  if (production?.status !== 'active') return null
  return fromWs !== undefined ? fromWs : production.multiviewGrid ?? null
}
