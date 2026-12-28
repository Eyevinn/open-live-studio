import { cn } from '@/lib/cn'
import type { HTMLAttributes } from 'react'

/**
 * Page-level wrapper for a screen rebuilt in the new look (OL-107, #310):
 * page colour, sans-serif type and sentence case (`.nl-surface` in index.css,
 * scoped under `[data-look='new']`).
 */
export function NlSurface({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('nl-surface', className)} {...props}>
      {children}
    </div>
  )
}
