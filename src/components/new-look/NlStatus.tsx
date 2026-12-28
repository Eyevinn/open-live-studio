import { cn } from '@/lib/cn'
import type { ReactNode } from 'react'

/**
 * New-look state mark (OL-107, #310). State is never shown by colour alone:
 * every state has a text label, and "off" uses a hollow mark instead of a
 * filled one. Red is reserved for on air.
 */
export type NlState = 'onAir' | 'next' | 'on' | 'off' | 'warning'

const DEFAULT_LABEL: Record<NlState, string> = {
  onAir: 'On air',
  next: 'Next',
  on: 'On',
  off: 'Off',
  warning: 'Warning',
}

const MARK_CLASSES: Record<NlState, string> = {
  onAir: 'bg-[var(--nl-on-air)]',
  next: 'bg-[var(--nl-next)]',
  on: 'bg-[var(--nl-accent)]',
  off: 'bg-transparent shadow-[inset_0_0_0_1.5px_var(--nl-text-muted)]',
  warning: 'bg-[var(--nl-warning)]',
}

interface NlStatusProps {
  state: NlState
  /** Overrides the default text, e.g. "Recording". */
  label?: ReactNode
  className?: string
}

export function NlStatus({ state, label, className }: NlStatusProps) {
  return (
    <span
      data-state={state}
      className={cn('nl-mono inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--nl-text)]', className)}
    >
      <span aria-hidden="true" className={cn('inline-block w-2 h-2 rounded-full shrink-0', MARK_CLASSES[state])} />
      {label ?? DEFAULT_LABEL[state]}
    </span>
  )
}
