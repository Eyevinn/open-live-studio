import { useId } from 'react'
import { NlButton } from '@/components/new-look'
import { READY_LAYOUTS, type LayoutId } from '@/lib/panel-layout'

/**
 * Lock layout and Reset for the new-look production screen (OL-108a, #325).
 * Lock stops every divider from moving; Reset puts every size back to the
 * chosen layout's sizes (OL-108b, #326). The lock state is in the label too,
 * not only in the colour.
 */
export function LayoutControls({ locked, onLockedChange, onReset }: { locked: boolean; onLockedChange: (locked: boolean) => void; onReset: () => void }) {
  return (
    <div role="group" aria-label="Layout" className="flex items-center gap-1.5 shrink-0">
      <NlButton size="sm" selected={locked} onClick={() => onLockedChange(!locked)}>
        {locked ? 'Layout locked' : 'Lock layout'}
      </NlButton>
      <NlButton size="sm" onClick={onReset} title="Put every panel back to the chosen layout's size">
        Reset
      </NlButton>
    </div>
  )
}

/**
 * The ready-made layouts (OL-108b, #326): Solo operator, Vision, Audio and All
 * panels. Picking one shows its panels at its sizes. Until one is picked, the
 * starting layout (the panels Classic shows on a first visit) is in use.
 */
export function LayoutPicker({ layoutId, onChoose }: { layoutId: LayoutId | null; onChoose: (id: LayoutId) => void }) {
  const id = useId()
  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <label htmlFor={id} className="text-xs font-medium text-[var(--nl-text-muted)]">Layout</label>
      <select
        id={id}
        value={layoutId ?? ''}
        onChange={(e) => {
          const next = READY_LAYOUTS.find((l) => l.id === e.target.value)
          if (next) onChoose(next.id)
        }}
        className="h-7 px-1.5 rounded-[var(--nl-radius-control)] border-0 bg-[var(--nl-button)] text-[var(--nl-text)] text-xs font-semibold font-[family-name:var(--nl-font-sans)] normal-case tracking-normal cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nl-accent)]"
      >
        {layoutId === null && <option value="" disabled>Starting layout</option>}
        {READY_LAYOUTS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
      </select>
    </div>
  )
}

/**
 * Whether a panel hides here when it is popped out (OL-114, #317). On by
 * default; the state is in the label and the pressed state, not only colour.
 */
export function PopOutAutoHideToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <NlButton
      size="sm"
      selected={on}
      onClick={() => onChange(!on)}
      title={on ? 'A panel hides here when you pop it out. Click to keep it in both places.' : 'A popped-out panel stays here too. Click to hide it here when you pop it out.'}
    >
      {on ? 'Pop-outs hide here' : 'Pop-outs stay here'}
    </NlButton>
  )
}
