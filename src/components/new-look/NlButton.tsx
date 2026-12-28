import { cn } from '@/lib/cn'
import type { ButtonHTMLAttributes } from 'react'

/**
 * New-look button (OL-107, #310). `onAir` and `next` carry state, so their
 * label must say it too (state is never shown by colour alone). `selected`
 * sets `aria-pressed` and adds an accent bar under the label, not only a tint.
 */
export type NlButtonVariant = 'default' | 'primary' | 'onAir' | 'next' | 'ghost'

interface NlButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: NlButtonVariant
  size?: 'sm' | 'md'
  selected?: boolean
}

const variantClasses: Record<NlButtonVariant, string> = {
  default: 'bg-[var(--nl-button)] hover:bg-[var(--nl-button-hover)] text-[var(--nl-text)]',
  primary: 'bg-[var(--nl-accent-fill)] hover:bg-[var(--nl-accent-fill-hover)] text-[var(--nl-text-on-fill)]',
  onAir: 'bg-[var(--nl-on-air)] hover:bg-[var(--nl-on-air-hover)] text-[var(--nl-text-on-fill)]',
  next: 'bg-[var(--nl-next-fill)] hover:bg-[var(--nl-next-fill-hover)] text-[var(--nl-text-on-fill)]',
  ghost: 'bg-transparent hover:bg-[var(--nl-button)] text-[var(--nl-text-muted)] hover:text-[var(--nl-text)]',
}

const selectedClasses = 'bg-[var(--nl-accent-tint)] hover:bg-[var(--nl-accent-tint)] text-[var(--nl-text-on-fill)] shadow-[inset_0_-3px_0_var(--nl-accent)]'

const sizeClasses = {
  sm: 'h-7 px-2.5 text-xs',
  md: 'h-8 px-3 text-[13px]',
}

export function NlButton({ variant = 'default', size = 'md', selected, className, type = 'button', children, ...props }: NlButtonProps) {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 font-semibold cursor-pointer transition-colors',
        'rounded-[var(--nl-radius-control)] border-0 font-[family-name:var(--nl-font-sans)] normal-case tracking-normal',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nl-accent)]',
        'disabled:opacity-50 disabled:cursor-not-allowed',
        variantClasses[variant],
        selected && selectedClasses,
        sizeClasses[size],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}
