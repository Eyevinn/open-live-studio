import type { ReactNode } from 'react'
import { NlButton, NlDialog } from '@/components/new-look'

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
  return (
    <NlDialog
      title={`Delete ${name}?`}
      onCancel={onCancel}
      error={error}
      actions={<>
        <NlButton autoFocus onClick={onCancel}>Cancel</NlButton>
        <NlButton variant="primary" onClick={onDelete}>Delete</NlButton>
      </>}
    >
      {details}
      {message && <p className="m-0 text-[var(--nl-text)]">{message}</p>}
      <p className="m-0">{warning}</p>
    </NlDialog>
  )
}
