import { Button } from '@/components/ui/Button'
import { NlButton } from '@/components/new-look/NlButton'
import { LOOK_TOGGLE_VISIBLE } from '@/lib/look'
import { useLookStore } from '@/store/look.store'

/**
 * "Try the new look" / "Back to Classic" (OL-107, #310). Switching only changes
 * this browser's screen — it sends nothing to the production, so it is safe at
 * any time, also while live.
 *
 * Hidden until the new look is complete (OL-118, #321); until then use
 * `?look=new` / `?look=classic`.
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
    <Button variant="ghost" size="sm" onClick={() => setLook('new')}>
      Try the new look
    </Button>
  )
}
