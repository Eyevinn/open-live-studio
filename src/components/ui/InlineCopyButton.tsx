import { useState } from 'react'
import { cn } from '@/lib/cn'
import { useLook } from '@/store/look.store'

/**
 * Classic's look, and the new look's (OL-137 part 4, #406): a small new-look
 * button with its label as given (no capitals), no orange on hover, and a
 * visible purple focus ring. What it copies and the tick are the same.
 */
const CLASSIC_CLASSES = 'inline-flex items-center gap-1 shrink-0 text-[10px] font-mono px-1.5 py-0.5 rounded bg-[--color-surface-raised] border border-[--color-border] text-[--color-text-muted] hover:text-orange-500 hover:border-[--color-accent]/40 transition-colors cursor-pointer'
const NEW_LOOK_CLASSES = cn(
  'inline-flex items-center gap-1 shrink-0 h-6 px-2 text-[11px] font-medium font-[family-name:var(--nl-font-sans)] normal-case tracking-normal',
  'rounded-[var(--nl-radius-control)] border-0 bg-[var(--nl-button)] hover:bg-[var(--nl-button-hover)] text-[var(--nl-text-muted)] hover:text-[var(--nl-text)] transition-colors cursor-pointer',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nl-accent)]',
)

/** A small labelled button that copies `value` and confirms with a tick. */
export function InlineCopyButton({ label, value, displayUrl }: { label: string; value: string; displayUrl?: string }) {
  const [copied, setCopied] = useState(false)
  const isNewLook = useLook() === 'new'
  function handleCopy(e: React.MouseEvent) {
    e.stopPropagation()
    void navigator.clipboard.writeText(value).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }
  return (
    <button
      type="button"
      onClick={handleCopy}
      title={displayUrl ?? value}
      className={isNewLook ? NEW_LOOK_CLASSES : CLASSIC_CLASSES}
    >
      {copied ? (
        <svg width="9" height="9" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 12l6 6L20 6" stroke={isNewLook ? 'var(--nl-accent)' : 'var(--color-pvw)'} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        <svg width="9" height="9" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="8" y="8" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="2" />
          <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      )}
      <span className={isNewLook ? undefined : 'uppercase tracking-wide'}>{label}</span>
    </button>
  )
}
