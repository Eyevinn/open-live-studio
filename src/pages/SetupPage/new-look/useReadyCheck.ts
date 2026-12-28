import { readyCheck, type ReadyItem } from '@/lib/ready-check'
import { useOutputsStore } from '@/store/outputs.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useSourcesStore } from '@/store/sources.store'

/**
 * The ready check (OL-116b, #328) for one production, from the stores, so it
 * follows every change without a reload. `null` while the production runs or
 * starts: the check is about starting it.
 */
export function useReadyCheck(production: Production): ReadyItem[] | null {
  const productions = useProductionsStore((s) => s.productions)
  const sources = useSourcesStore((s) => s.sources)
  const outputs = useOutputsStore((s) => s.outputs)
  const current = productions.find((p) => p.id === production.id) ?? production
  if (current.status === 'active' || current.status === 'activating') return null
  return readyCheck({ production: current, sources, outputs, productions })
}
