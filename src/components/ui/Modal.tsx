import { useEffect, useId, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { useLook } from '@/store/look.store'
import { NlButton } from '@/components/new-look/NlButton'
import { Button } from './Button'

interface ModalProps {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  className?: string
  /**
   * Action buttons pinned to the bottom of the dialog. Rendered in a
   * non-scrolling footer so Save/Done/Cancel stay reachable even when the body
   * is taller than the viewport (studio#192). Omit for dialogs with no actions.
   */
  footer?: ReactNode
}

export function Modal({ open, title, onClose, children, className, footer }: ModalProps) {
  const isNewLook = useLook() === 'new'
  const titleId = useId()
  useEffect(() => {
    if (!open) return
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [open, onClose])

  if (!open) return null

  // New look (OL-124c, #370): any dialog opened in the new look gets the
  // new-look frame — popover surface, no frame lines, sans sentence-case
  // title. Its contents are the caller's. Classic below is unchanged.
  if (isNewLook) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          data-testid="nl-modal"
          className={cn(
            'bg-[var(--nl-popover)] text-[var(--nl-text)] font-[family-name:var(--nl-font-sans)] rounded-[var(--nl-radius-panel)] shadow-[0_4px_24px_rgba(0,0,0,0.4)] w-full max-w-lg max-h-[calc(100dvh-2rem)] flex flex-col',
            className,
          )}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2 px-5 pt-4 pb-3 shrink-0">
            <h2 id={titleId} className="m-0 text-[15px] font-semibold normal-case tracking-normal">{title}</h2>
            <NlButton variant="ghost" aria-label="Close" onClick={onClose} className="w-8 px-0 text-base leading-none">✕</NlButton>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-5">
            {children}
          </div>
          {footer && (
            <div className="shrink-0 px-5 pt-1 pb-4">
              {footer}
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className={cn(
          'bg-[#1e1e1e] border border-[var(--color-border-strong)] rounded-xl shadow-[0_4px_24px_rgba(0,0,0,0.4)] w-full max-w-lg max-h-[calc(100dvh-2rem)] flex flex-col',
          className,
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 pt-6 pb-5 shrink-0">
          <h2 className="text-base font-bold text-[--color-text-primary]">{title}</h2>
          <Button variant="ghost" size="md" aria-label="Close" onClick={onClose} className="px-2 py-2 text-lg leading-none">✕</Button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto px-6 pb-6">
          {children}
        </div>
        {footer && (
          <div className="shrink-0 border-t border-[var(--color-border-strong)] px-6 py-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}
