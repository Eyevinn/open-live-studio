import type { ReactNode } from 'react'
import { useLook } from '@/store/look.store'

/**
 * Pick a screen's version for the active look (OL-107, #310). A screen that
 * has no new version yet passes only `classic`, and it is shown in both looks —
 * so every part of the new look can be merged and released on its own.
 */
interface ByLookProps {
  classic: ReactNode
  newLook?: ReactNode
}

export function ByLook({ classic, newLook }: ByLookProps) {
  const look = useLook()
  return <>{look === 'new' && newLook !== undefined ? newLook : classic}</>
}
