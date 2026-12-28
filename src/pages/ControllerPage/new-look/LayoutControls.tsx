import { NlButton } from '@/components/new-look'

/**
 * Lock layout and Reset for the new-look production screen (OL-108a, #325).
 * Lock stops every divider from moving; Reset puts every size back to the
 * default. The lock state is in the label too, not only in the colour.
 */
export function LayoutControls({ locked, onLockedChange, onReset }: { locked: boolean; onLockedChange: (locked: boolean) => void; onReset: () => void }) {
  return (
    <div role="group" aria-label="Layout" className="flex items-center gap-1.5 shrink-0">
      <NlButton size="sm" selected={locked} onClick={() => onLockedChange(!locked)}>
        {locked ? 'Layout locked' : 'Lock layout'}
      </NlButton>
      <NlButton size="sm" onClick={onReset} title="Put every panel back to its starting size">
        Reset
      </NlButton>
    </div>
  )
}
