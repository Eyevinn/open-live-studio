import type { ReactNode } from 'react'

/**
 * New-look page header (OL-124b, #369): sentence-case title, muted subtitle
 * and actions on the right. Shared by Inputs and outputs and the control room.
 * Render it inside an `NlSurface` for the new-look type and colours.
 */
interface NlPageHeaderProps {
  title: string
  subtitle?: string
  actions?: ReactNode
}

export function NlPageHeader({ title, subtitle, actions }: NlPageHeaderProps) {
  return (
    <header className="flex flex-wrap items-end gap-3 px-5 pt-4 pb-3">
      <div className="mr-auto min-w-0">
        <h1 className="m-0 text-lg font-semibold normal-case tracking-normal truncate">{title}</h1>
        {subtitle && <p className="m-0 text-xs text-[var(--nl-text-muted)]">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
