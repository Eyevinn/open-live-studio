import { useEffect, useId, type ReactNode } from 'react'
import { cn } from '@/lib/cn'

interface NlDialogProps {
  /** Sentence case, e.g. "Deactivate production". */
  title: ReactNode
  /** Escape and the safe button call this; it never does the action. */
  onCancel: () => void
  /** The question and what it means. Read out as the dialog's description. */
  children: ReactNode
  /** The buttons, safe one first and with `autoFocus` (NlButton). */
  actions: ReactNode
  /** Why the last attempt failed, if it did. */
  error?: string | null
  /** Width, e.g. `max-w-md`; the default is `max-w-sm`. */
  className?: string
}

/**
 * A new-look question (OL-124c, #370), as `NlDeleteDialog` and
 * `UnsavedChangesDialog`: an `alertdialog` on `--nl-popover`, no frame lines,
 * a 15px semibold sentence-case title. Escape cancels; the caller gives the
 * safe button `autoFocus` so Enter never does the action by accident.
 */
export function NlDialog({ title, onCancel, children, actions, error, className }: NlDialogProps) {
  const titleId = useId()
  const descId = useId()
  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onCancel() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onCancel])
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className={cn(
          'w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto flex flex-col gap-3 p-4 rounded-[var(--nl-radius-panel)] bg-[var(--nl-popover)] text-[var(--nl-text)] font-[family-name:var(--nl-font-sans)]',
          className,
        )}
      >
        <h2 id={titleId} className="m-0 text-[15px] font-semibold normal-case tracking-normal">{title}</h2>
        <div id={descId} className="flex flex-col gap-2 text-[13px] text-[var(--nl-text-muted)]">
          {children}
        </div>
        {error && <p role="alert" className="m-0 text-xs text-[var(--nl-warning)]">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {actions}
        </div>
      </div>
    </div>
  )
}
