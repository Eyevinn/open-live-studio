import type { ButtonHTMLAttributes, ComponentProps } from 'react'
import { Button } from '@/components/ui/Button'
import { NlButton, type NlButtonVariant } from '@/components/new-look/NlButton'
import { useLook } from '@/store/look.store'

interface LookButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Classic's variant; Classic renders exactly the `Button` it rendered before. */
  classic?: ComponentProps<typeof Button>['variant']
  /** The new look's variant: `primary` (purple) for the main button only. */
  nl?: NlButtonVariant
  size?: 'sm' | 'md'
}

/**
 * A dialog button that is Classic's `Button` in Classic and an `NlButton` in
 * the new look (OL-137 part 4, #406), for windows whose contents both looks
 * share. Every other prop (`onClick`, `disabled`, `title`, ...) and the label
 * are the same in both.
 */
export function LookButton({ classic, nl, size, ...props }: LookButtonProps) {
  if (useLook() === 'new') return <NlButton variant={nl} size={size} {...props} />
  return <Button variant={classic} size={size} {...props} />
}
