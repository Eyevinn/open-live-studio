import { useId, type KeyboardEvent, type ReactNode } from 'react'
import { NlButton, NlPanel } from '@/components/new-look'
import { cn } from '@/lib/cn'

/**
 * Building blocks of the side panels on the new-look Inputs and outputs page
 * (OL-117a/b/c): the panel frame with its title and close button, and the
 * small text parts the panels share. Escape closes the panel.
 */

export function ErrorText({ children, testId }: { children: ReactNode; testId?: string }) {
  return <p role="alert" data-testid={testId} className="m-0 text-xs text-[var(--nl-warning)]">{children}</p>
}

export function Hint({ children, testId }: { children: ReactNode; testId?: string }) {
  return <p data-testid={testId} className="m-0 text-[11px] text-[var(--nl-text-muted)]">{children}</p>
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <span className="text-xs font-medium text-[var(--nl-text-muted)]">{label}</span>
      <div className="text-[13px] min-w-0">{children}</div>
    </div>
  )
}

export type NoticeTone = 'ok' | 'warning' | 'neutral'

const NOTICE_BAR: Record<NoticeTone, string> = {
  ok: 'shadow-[inset_3px_0_0_var(--nl-accent)]',
  warning: 'shadow-[inset_3px_0_0_var(--nl-warning)]',
  neutral: 'shadow-[inset_3px_0_0_var(--nl-text-muted)]',
}

/** A tinted box with a bar on the left; the text says what it means, the bar only repeats it. */
export function Notice({ tone, children, role, testId, className }: {
  tone: NoticeTone
  children: ReactNode
  role?: 'status' | 'alert'
  testId?: string
  className?: string
}) {
  return (
    <div
      role={role}
      data-testid={testId}
      data-tone={tone}
      className={cn('flex flex-col gap-1.5 rounded-[var(--nl-radius-control)] bg-[var(--nl-button)] px-3 py-2.5 text-[13px] min-w-0', NOTICE_BAR[tone], className)}
    >
      {children}
    </div>
  )
}

interface NlSidePanelProps {
  title: string
  subtitle?: ReactNode
  onClose: () => void
  /** Focus the close button on open (a read-only view has no field to focus). */
  focusClose?: boolean
  testId?: string
  children: ReactNode
}

export function NlSidePanel({ title, subtitle, onClose, focusClose, testId = 'nl-output-panel', children }: NlSidePanelProps) {
  const titleId = useId()
  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
    }
  }
  return (
    <NlPanel
      role="dialog"
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      className="gap-4 p-4 max-h-full overflow-y-auto"
      data-testid={testId}
    >
      <header className="flex items-start gap-2">
        <div className="mr-auto min-w-0">
          <h2 id={titleId} className="m-0 text-[15px] font-semibold normal-case tracking-normal truncate">{title}</h2>
          {subtitle !== undefined && <div className="m-0 mt-1 text-xs text-[var(--nl-text-muted)]">{subtitle}</div>}
        </div>
        <NlButton variant="ghost" size="sm" aria-label="Close" autoFocus={focusClose} onClick={onClose}>✕</NlButton>
      </header>
      {children}
    </NlPanel>
  )
}

/** The grid of the tabs: the table, and the side panel next to it while one is open. */
export function tabGridClass(panelOpen: boolean): string {
  return cn('grid gap-4 items-start min-h-0', panelOpen ? 'grid-cols-[minmax(0,1fr)_minmax(340px,420px)]' : 'grid-cols-1')
}

/** Where the side panel sits: it stays in view while the table scrolls. */
export const SIDE_PANEL_SLOT = 'sticky top-0 min-w-0 max-h-[calc(100dvh-10rem)] flex flex-col'

/** The panel behind a table. */
export const TABLE_FRAME = 'rounded-[var(--nl-radius-panel)] bg-[var(--nl-panel)] px-2.5 py-1 min-w-0'
