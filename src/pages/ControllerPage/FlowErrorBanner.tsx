import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { useProductionsStore } from '@/store/productions.store'
import { useProductionStore } from '@/store/production.store'
import {
  FLOW_ERROR_MESSAGE,
  FLOW_ERROR_TITLE,
  FLOW_LOST_MESSAGE,
  FLOW_LOST_REASON,
  FLOW_LOST_TITLE,
  isStoppedOnError,
} from '@/lib/production-ended'

/**
 * Persistent "production stopped on a failure" banner (studio#294, backend
 * open-live#697).
 *
 * Shown in the controller and the pop-out panes while the production has ended
 * with `endedReason: 'flow-error'` or `'flow-lost'` — whether this window saw the
 * `PRODUCTION_DEACTIVATED` frame or loaded the ended production over REST
 * afterwards. Not a toast: it stays until the production is active again
 * (Restart, or another window activating it), which clears `endedReason`.
 */
export function FlowErrorBanner({ productionId }: { productionId: string | null }) {
  const production = useProductionsStore((s) => s.productions.find((p) => p.id === productionId))
  const pending = useProductionsStore((s) => (productionId ? s.pendingStatus[productionId] : undefined))
  const updateStatus = useProductionsStore((s) => s.updateStatus)
  const wsError = useProductionStore((s) => (s.deactivationReason === 'error' ? s.deactivationError : null))
  const [restartError, setRestartError] = useState<string | null>(null)

  if (!productionId || !production || !isStoppedOnError(production)) return null

  const flowLost = production.endedReason === FLOW_LOST_REASON
  // `flow-lost` has no error text of its own; `wsError` would be an earlier stop's.
  const detail = production.endedError ?? (flowLost ? undefined : (wsError ?? undefined))
  const restarting = pending === 'activate'

  const restart = () => {
    setRestartError(null)
    updateStatus(productionId, 'active').catch((err: unknown) => {
      setRestartError(err instanceof Error && err.message ? err.message : 'Restart failed')
    })
  }

  return (
    <div
      role="alert"
      aria-live="assertive"
      data-testid="flow-error-banner"
      className="flex items-start justify-between gap-3 px-4 py-2 bg-red-800 text-white border-b border-red-500"
    >
      <div className="flex items-start gap-2 min-w-0">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0 mt-0.5">
          <path d="M12 3 2 21h20L12 3Z" stroke="white" strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M12 10v5M12 18v.01" stroke="white" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
        <div className="flex flex-col min-w-0">
          <span className="text-sm font-semibold">{flowLost ? FLOW_LOST_TITLE : FLOW_ERROR_TITLE}</span>
          <span className="text-xs">{flowLost ? FLOW_LOST_MESSAGE : FLOW_ERROR_MESSAGE}</span>
          {detail && (
            <span className="text-xs font-mono break-words opacity-90" title={detail}>
              Error: {detail}
            </span>
          )}
          {restartError && <span className="text-xs font-semibold">Restart failed: {restartError}</span>}
        </div>
      </div>
      <Button
        size="sm"
        onClick={restart}
        disabled={!!pending}
        className="shrink-0 bg-white text-red-800 hover:brightness-95 border-0 font-bold"
      >
        {restarting ? 'Restarting…' : 'Restart'}
      </Button>
    </div>
  )
}
