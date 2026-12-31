import { Button } from '@/components/ui/Button'
import { NlButton } from '@/components/new-look/NlButton'
import { LOOK_TOGGLE_VISIBLE } from '@/lib/look'
import { useLookStore } from '@/store/look.store'

/**
 * "Try the new look" / "Back to Classic" (OL-107, #310). Switching only changes
 * this browser's screen — it sends nothing to the production, so it is safe at
 * any time, also while live.
 *
 * "Back to Classic" just switches: no question or dialog follows (OL-138, #415).
 *
 * Shown since OL-118b (#372): in every page header, the production screen's
 * top bar and every pop-out window's bar. `visible={false}` hides it.
 */
interface LookToggleProps {
  visible?: boolean
}

export function LookToggle({ visible = LOOK_TOGGLE_VISIBLE }: LookToggleProps) {
  const look = useLookStore((s) => s.look)
  const setLook = useLookStore((s) => s.setLook)
  if (!visible) return null

  if (look === 'new') {
    return (
      <NlButton size="sm" onClick={() => setLook('classic')}>
        Back to Classic
      </NlButton>
    )
  }
  return (
    <Button
      variant="ghost"
      size="sm"
      className="shrink-0"
      onClick={() => setLook('new')}
    >
      Try the new look
    </Button>
  )
}
