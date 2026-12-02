import { useEffect, useState } from 'react'
import { outputsApi, type TamsDefaultsView } from '@/lib/api'

/**
 * `GET /api/v1/outputs/tams-defaults` (OL-82 §3.2): instance defaults (the
 * TAMS form's placeholders and the feeds `maxInputs` cap), ranges and Strom
 * capability. Loaded when `enabled` turns true; null until it answers or when
 * it fails (the form then shows no placeholders and the backend validates).
 */
export function useTamsDefaults(enabled: boolean): TamsDefaultsView | null {
  const [view, setView] = useState<TamsDefaultsView | null>(null)
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    outputsApi.tamsDefaults().then(
      (v) => { if (!cancelled) setView(v) },
      () => { /* no placeholders; the backend still validates */ },
    )
    return () => { cancelled = true }
  }, [enabled])
  return view
}
