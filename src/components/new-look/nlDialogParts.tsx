import { cn } from '@/lib/cn'
import type { HTMLAttributes, ReactNode } from 'react'

/**
 * Class names for the contents of windows that both looks share (OL-137 part
 * 4, #406): Save to file, Restore from file, Audio streams, the recording
 * player and the two shortcut windows. The window keeps its markup and picks
 * these in the new look, Classic's own classes otherwise.
 *
 * Sentence case, purple for focus and the chosen option, no orange, and no
 * red: errors and warnings use `--nl-warning`, with a text that says what is
 * wrong (`NlWarning`).
 */
const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nl-accent)]'

export const nlDialog = {
  focusRing,
  /** The body text of a window. */
  body: 'text-[13px] text-[var(--nl-text)]',
  /** A quieter line: a note or an explanation. */
  muted: 'text-xs text-[var(--nl-text-muted)]',
  /** A heading inside a window, e.g. a group of shortcuts. */
  heading: 'm-0 text-xs font-semibold text-[var(--nl-text-muted)] normal-case tracking-normal',
  /** A file name, an address or a key. */
  mono: 'nl-mono text-[var(--nl-text)]',
  /** The text of an error or a warning. */
  warning: 'text-xs text-[var(--nl-warning)]',
  /** A box that holds a warning, with a bar on the left in the warning colour. */
  callout: 'rounded-[var(--nl-radius-control)] bg-[var(--nl-button)] shadow-[inset_3px_0_0_var(--nl-warning)] px-3 py-2',
  /** A text field or a select. */
  control: cn(
    'h-8 px-2 rounded-[var(--nl-radius-control)] border-0 bg-[var(--nl-field)] text-[var(--nl-text)] text-xs',
    'font-[family-name:var(--nl-font-sans)] normal-case tracking-normal',
    'placeholder:text-[var(--nl-text-muted)]',
    'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--nl-accent)]',
    'disabled:opacity-50 disabled:cursor-not-allowed',
  ),
  /** A checkbox or a radio button. */
  check: cn('accent-[var(--nl-accent)]', focusRing),
  /** A text button or link inside a line. */
  link: cn(
    'p-0 border-0 bg-transparent cursor-pointer underline rounded-sm',
    'text-[var(--nl-accent-text)] hover:text-[var(--nl-text)]',
    focusRing,
  ),
  /** A list of rows (shortcuts, audio streams). */
  rows: 'flex flex-col rounded-[var(--nl-radius-control)] bg-[var(--nl-panel)] overflow-hidden',
  /** One row in `rows`. */
  row: 'flex items-center gap-3 px-3 py-2 border-b border-[var(--nl-line)] last:border-b-0',
  /** A key, as in a shortcut. */
  kbd: 'nl-mono px-2 py-1 text-xs rounded-[var(--nl-radius-control)] bg-[var(--nl-field)] text-[var(--nl-text)]',
} as const

interface NlWarningProps extends HTMLAttributes<HTMLElement> {
  children: ReactNode
  /** `span` inside a line or a table cell; `p` (the default) otherwise. */
  as?: 'p' | 'span'
}

/**
 * An error or a warning in the new look: the warning colour, a ⚠ mark and the
 * text that says what is wrong. Red stays for on air (#310).
 */
export function NlWarning({ children, as: Tag = 'p', className, ...props }: NlWarningProps) {
  return (
    <Tag data-nl-warning="" className={cn('m-0', nlDialog.warning, className)} {...props}>
      <span aria-hidden="true">⚠ </span>
      {children}
    </Tag>
  )
}
