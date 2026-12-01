import { useCallback, useEffect, useRef, useState } from 'react'
import { tamsCaptureApi, type TamsCaptureView } from '@/lib/api'
import { TAMS_CAPTURE_POLL_MS } from '@/lib/tamsCapture'
import { tamsErrorMessage } from '@/lib/tamsConnection'

/**
 * Replay capture settings and status of one production (`GET
 * /api/v1/productions/:id/tams-capture`, OL-81 §3.2). Loads once, then polls
 * every 5 s while `poll` is true (§3.4: no WebSocket message, Studio polls
 * while the production view is open). A poll never overlaps the previous one.
 */
export function useTamsCapture(productionId: string, poll: boolean) {
  const [view, setView] = useState<TamsCaptureView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const reload = useCallback(async (): Promise<TamsCaptureView | null> => {
    if (inFlight.current) return null
    inFlight.current = true
    try {
      const next = await tamsCaptureApi.get(productionId)
      if (mounted.current) {
        setView(next)
        setError(null)
      }
      return next
    } catch (err) {
      if (mounted.current) setError(tamsErrorMessage(err, 'Could not load replay capture settings'))
      return null
    } finally {
      inFlight.current = false
    }
  }, [productionId])

  useEffect(() => { void reload() }, [reload])

  useEffect(() => {
    if (!poll) return
    const timer = setInterval(() => { void reload() }, TAMS_CAPTURE_POLL_MS)
    return () => clearInterval(timer)
  }, [poll, reload])

  return { view, error, reload, setView }
}
