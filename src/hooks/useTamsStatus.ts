import { useCallback, useEffect, useRef, useState } from 'react'
import { productionsApi, type TamsStatusView } from '@/lib/api'
import { TAMS_STATUS_POLL_MS } from '@/lib/tamsOutput'

/**
 * Replay capture status of one production (`GET
 * /api/v1/productions/:id/tams-status`, OL-82 §3.4). While `enabled` (the
 * production is live with a TAMS output assigned) it loads once, then polls
 * every 5 s (§8.5: no WebSocket message, Studio polls). A poll never overlaps
 * the previous one; a failed poll keeps the last view.
 */
export function useTamsStatus(productionId: string, enabled: boolean): TamsStatusView | null {
  const [view, setView] = useState<TamsStatusView | null>(null)
  const inFlight = useRef(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const reload = useCallback(async () => {
    if (inFlight.current) return
    inFlight.current = true
    try {
      const next = await productionsApi.tamsStatus(productionId)
      if (mounted.current) setView(next)
    } catch {
      // Keep the last view; the next poll tries again.
    } finally {
      inFlight.current = false
    }
  }, [productionId])

  useEffect(() => {
    if (!enabled) return
    void reload()
    const timer = setInterval(() => { void reload() }, TAMS_STATUS_POLL_MS)
    return () => clearInterval(timer)
  }, [enabled, reload])

  return enabled ? view : null
}
