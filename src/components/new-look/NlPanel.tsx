import { cn } from '@/lib/cn'
import type { HTMLAttributes, ReactNode } from 'react'

/** New-look panel (OL-107, #310): 10 px corners, no frame, sentence-case title. */
interface NlPanelProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  title?: ReactNode
  actions?: ReactNode
}

export function NlPanel({ title, actions, className, children, ...props }: NlPanelProps) {
  const hasHeader = title !== undefined || actions !== undefined
  return (
    <section
      className={cn(
        'flex flex-col min-w-0 min-h-0 bg-[var(--nl-panel)] text-[var(--nl-text)] rounded-[var(--nl-radius-panel)] border-0 px-2.5 pb-2.5',
        !hasHeader && 'pt-2.5',
        className,
      )}
      {...props}
    >
      {hasHeader && (
        <header className="flex items-center justify-between gap-2 h-[29px] shrink-0">
          {title !== undefined && <h2 className="m-0 text-[13px] font-semibold normal-case tracking-normal truncate">{title}</h2>}
          {actions !== undefined && <div className="flex items-center gap-1.5 shrink-0">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  )
}
