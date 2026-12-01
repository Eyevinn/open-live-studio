import { useState } from 'react'
import type { TamsCaptureFlowStatus } from '@/lib/api'
import {
  CAPTURE_DISABLED_NOTE,
  TAMS_CAPTURE_NEXT_ACTIVATION,
  capturedViaNote,
  sourceCaptureErrorMessage,
} from '@/lib/tamsCapture'
import { useProductionsStore } from '@/store/productions.store'
import { CaptureFlowIndicator } from './TamsCapturePanel'

interface Props {
  productionId: string
  /** Stored assignment key the toggle writes (`PUT .../sources/:mixerInput/capture`). */
  mixerInput: string
  /** Name shown in the accessible label. */
  sourceLabel: string
  /** Current `capture` of the stored assignment. Null while the assignment is not stored yet. */
  capture: boolean | null
  /** The stored pad that captures this source after de-duplication (null when not flagged). */
  capturedVia: string | null
  /** The production's replay capture is enabled; unknown (null) while loading. */
  captureEnabled: boolean | null
  /** The production is live: a change applies from the next activation. */
  isLive: boolean
  /** Live state of the flow captured through this pad, from the polled status. */
  flow: TamsCaptureFlowStatus | undefined
}

/**
 * Per-source "Replay" toggle (studio#272, OL-81 §8.3), next to the ISO Record
 * toggle: writes this input to TAMS for Open Replay. Read at activation, so it
 * says it applies from the next activation; on a live production it shows the
 * flow's state (green writing, amber starting/stalled, red error).
 */
export function CaptureToggle({
  productionId, mixerInput, sourceLabel, capture, capturedVia, captureEnabled, isLive, flow,
}: Props) {
  const setSourceCapture = useProductionsStore((s) => s.setSourceCapture)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [changed, setChanged] = useState(false)

  const on = capture === true
  const id = `capture-${productionId}-${mixerInput}`
  const viaNote = on ? capturedViaNote(capturedVia, mixerInput) : null

  async function toggle(next: boolean) {
    setBusy(true)
    setError(null)
    try {
      await setSourceCapture(productionId, mixerInput, next)
      setChanged(true)
    } catch (err) {
      setError(sourceCaptureErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-0.5 pl-1">
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="checkbox"
          className="accent-orange-500"
          checked={on}
          disabled={busy || capture === null}
          aria-label={`Replay ${sourceLabel}`}
          onChange={(e) => void toggle(e.target.checked)}
        />
        <label htmlFor={id} className="text-[10px] text-[--color-text-muted]">Replay</label>
        {viaNote && <span className="text-[10px] text-[--color-text-muted] italic">{viaNote}</span>}
        {isLive && flow && <CaptureFlowIndicator flow={flow} name={sourceLabel} />}
        {busy && <span className="text-[10px] text-[--color-accent]">Saving…</span>}
      </div>
      {error && <p role="alert" className="text-[10px] text-red-400">{error}</p>}
      {(changed || (isLive && on)) && (
        <p role="note" className="text-[10px] text-[--color-text-muted]">{TAMS_CAPTURE_NEXT_ACTIVATION}</p>
      )}
      {on && captureEnabled === false && <p className="text-[10px] text-amber-400">{CAPTURE_DISABLED_NOTE}</p>}
    </div>
  )
}
