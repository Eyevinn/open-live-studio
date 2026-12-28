import { useEffect, useId, useRef, useState } from 'react'
import { NlButton } from '@/components/new-look'

/**
 * "Labels" on the new-look multiviewer (OL-110, #313): a button that opens a
 * small slider from hidden (0 %) to full (100 %). It sends the same SET_OVL
 * command as Classic's OVL slider, and `value` comes from the shared store, so a
 * change from Companion or another window shows here too. Closes on a click
 * outside or Escape.
 */
interface LabelsControlProps {
  /** Current label visibility, 0..1 (OVL alpha). */
  value: number
  onChange: (value: number) => void
}

export function LabelsControl({ value, onChange }: LabelsControlProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const popoverId = useId()
  const percent = Math.round(value * 100)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && rootRef.current?.contains(e.target)) return
      setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div ref={rootRef} className="relative">
      <NlButton
        size="sm"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        onClick={() => setOpen((o) => !o)}
        title="Show or fade the names in the multiviewer"
      >
        Labels <span className="nl-mono">{percent}%</span>
      </NlButton>
      {open && (
        <div
          id={popoverId}
          role="group"
          aria-label="Labels"
          className="absolute right-0 top-full mt-1 w-52 p-3 rounded-[var(--nl-radius-panel)] bg-[var(--nl-popover)] shadow-[0_8px_24px_#000a] text-[var(--nl-text)]"
          style={{ zIndex: 20 }}
        >
          <div className="flex items-center justify-between text-xs font-semibold mb-2">
            <span>Labels</span>
            <span className="nl-mono text-[var(--nl-accent-text)]">{percent}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={percent}
            aria-label="Label visibility"
            aria-valuetext={`${percent}%`}
            onChange={(e) => onChange(Number(e.target.value) / 100)}
            className="w-full cursor-pointer accent-[var(--nl-accent)]"
          />
          <div className="flex justify-between text-[11px] text-[var(--nl-text-muted)] mt-1">
            <span>Hidden</span>
            <span>Full</span>
          </div>
        </div>
      )}
    </div>
  )
}
