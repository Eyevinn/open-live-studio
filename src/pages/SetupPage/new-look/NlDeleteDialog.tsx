import { useEffect, useId, type ReactNode } from 'react'
import { NlButton } from '@/components/new-look'

interface NlDeleteDialogProps {
  name: string
  /** What it says about the productions that use the item (`deleteUsedInMessage`); empty when none do. */
  message: string
  /** What is being deleted, when the name alone does not say it (a recording, OL-117c). */
  details?: ReactNode
  /** The last line; a recording says that the file is removed from storage. */
  warning?: string
  /** Why the last delete failed, if it did. */
  error?: string | null
  onCancel: () => void
  onDelete: () => void
}

/**
 * The delete question of the new-look Inputs and outputs tables (OL-117a/b/c):
 * it names the productions that use the source or output. "Cancel" has focus.
 */
export function NlDeleteDialog({ name, message, details, warning = 'This cannot be undone.', error, onCancel, onDelete }: NlDeleteDialogProps) {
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
        className="w-full max-w-sm flex flex-col gap-3 p-4 rounded-[var(--nl-radius-panel)] bg-[var(--nl-popover)] text-[var(--nl-text)] font-[family-name:var(--nl-font-sans)]"
      >
        <h2 id={titleId} className="m-0 text-[15px] font-semibold normal-case tracking-normal">Delete {name}?</h2>
        <div id={descId} className="flex flex-col gap-2 text-[13px] text-[var(--nl-text-muted)]">
          {details}
          {message && <p className="m-0 text-[var(--nl-text)]">{message}</p>}
          <p className="m-0">{warning}</p>
        </div>
        {error && <p role="alert" className="m-0 text-xs text-[var(--nl-warning)]">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <NlButton autoFocus onClick={onCancel}>Cancel</NlButton>
          <NlButton variant="primary" onClick={onDelete}>Delete</NlButton>
        </div>
      </div>
    </div>
  )
}
