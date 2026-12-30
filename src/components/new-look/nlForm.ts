import { cn } from '@/lib/cn'

/**
 * Class names of the new-look form parts (OL-107, #310), for fields that are
 * shared with Classic and so cannot be rebuilt as `NlTextField` /
 * `NlSelectField` (OL-137, #403): a shared component keeps its markup and
 * picks these in the new look, and Classic's own classes otherwise.
 *
 * Sentence case, purple for focus and the chosen option, and no red: errors
 * and warnings use `--nl-warning`, and their text says what is wrong.
 */

/** A text field or select; also what `NlTextField` / `NlSelectField` use. */
export const nlControlClasses = cn(
  'w-full h-8 px-2 rounded-[var(--nl-radius-control)] border-0 bg-[var(--nl-field)] text-[var(--nl-text)] text-xs',
  'font-[family-name:var(--nl-font-sans)] normal-case tracking-normal',
  'placeholder:text-[var(--nl-text-muted)]',
  'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--nl-accent)]',
  'disabled:opacity-50 disabled:cursor-not-allowed',
)

const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nl-accent)]'

export const nlForm = {
  /** A field label, above its control. */
  label: 'block mb-1 text-xs font-medium text-[var(--nl-text-muted)] normal-case tracking-normal',
  /** The quieter part of a label, e.g. "(optional, 10–80 bytes)". */
  labelAside: 'font-normal opacity-80',
  control: nlControlClasses,
  /** A line under a field that explains it. */
  hint: 'text-[11px] text-[var(--nl-text-muted)]',
  /** A value shown as text, e.g. a port or an address. */
  value: 'text-xs text-[var(--nl-text)]',
  /** An error or a warning: the warning colour, and the text says what is wrong. */
  warning: 'text-xs text-[var(--nl-warning)]',
  /** A text button inside a line ("Undo", "Retry", "Remove passphrase"). */
  link: cn(
    'inline p-0 border-0 bg-transparent cursor-pointer underline rounded-sm',
    'text-[var(--nl-accent-text)] hover:text-[var(--nl-text)] disabled:opacity-50 disabled:cursor-not-allowed',
    focusRing,
  ),
  /** A box that holds a warning, with a bar on the left in the warning colour. */
  callout: 'flex flex-col gap-1.5 rounded-[var(--nl-radius-control)] bg-[var(--nl-button)] shadow-[inset_3px_0_0_var(--nl-warning)] px-3 py-2',
  /** A group of fields set apart from the rest (e.g. the sign-in of an HTML source). */
  group: 'flex flex-col gap-2 rounded-[var(--nl-radius-control)] bg-[var(--nl-button)] p-3',
  /** A checkbox with its text. */
  checkLabel: 'flex items-center gap-2 cursor-pointer text-xs text-[var(--nl-text)]',
  checkbox: cn('accent-[var(--nl-accent)]', focusRing),
} as const
