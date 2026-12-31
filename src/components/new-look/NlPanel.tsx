import { cn } from '@/lib/cn'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

/** New-look panel (OL-107, #310): 10 px corners, no frame, sentence-case title. */
interface NlPanelProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  title?: ReactNode
  actions?: ReactNode
  /** Help text behind an "i" button next to the title (#382). */
  help?: string
}

export function NlPanel({ title, actions, help, className, children, ...props }: NlPanelProps) {
  const hasHeader = title !== undefined || actions !== undefined || help !== undefined
  const [titleRef, titleCut] = useCutOff(title !== undefined)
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
        // OL-139: the title gives way first (it shrinks far faster than the
        // actions) and is left out when it can't be read in full; the "i" has
        // its own slot that never shrinks, so nothing can slide over it; and
        // when even the actions don't fit they wrap onto a second line rather
        // than run under the "i" or out of the panel. The actions are pushed to
        // the end only while they fit ("safe"): a single action wider than the
        // room starts at the box's start edge instead of overflowing back over
        // the "i" and the title.
        <header className="flex items-center gap-1.5 min-h-[29px] shrink-0">
          {title !== undefined && (
            <h2
              ref={titleRef}
              data-title-cut={titleCut || undefined}
              className={cn(
                'm-0 min-w-0 shrink-[1000] overflow-hidden whitespace-nowrap text-[13px] font-semibold normal-case tracking-normal',
                // Still in the page for screen readers, just not drawn.
                titleCut && 'opacity-0 select-none',
              )}
            >
              {title}
            </h2>
          )}
          {help !== undefined && (
            <span data-panel-help="" className="flex shrink-0">
              <NlPanelHelp text={help} panelName={typeof title === 'string' ? title : undefined} />
            </span>
          )}
          {actions !== undefined && (
            <div data-panel-actions="" className="ml-auto flex flex-wrap items-center [justify-content:safe_flex-end] gap-1.5 min-w-0 py-0.5">{actions}</div>
          )}
        </header>
      )}
      {children}
    </section>
  )
}

/**
 * Whether an element's text is cut off (OL-139): a panel name is either
 * readable in full or not shown at all, never cut to one or two letters.
 * Measured on every render and whenever the element changes size.
 */
function useCutOff(present: boolean): [RefObject<HTMLHeadingElement | null>, boolean] {
  const ref = useRef<HTMLHeadingElement>(null)
  const [cut, setCut] = useState(false)
  const measure = useCallback(() => {
    const el = ref.current
    if (!el) return
    // More than a pixel short: rounding alone must not hide a name that fits.
    setCut(el.scrollWidth - el.getBoundingClientRect().width > 1)
  }, [])
  useLayoutEffect(measure)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [measure, present])
  return [ref, cut]
}

const HELP_WIDTH = 280
const HELP_GAP = 6

/**
 * The panel's "i" button (#382). It opens on hover and on keyboard focus, a
 * click or tap keeps it open (a second one closes it), and Escape, a click
 * elsewhere or moving focus away closes it. The text goes in a portal on the
 * button's own document, so a panel's overflow does not cut it off.
 */
function NlPanelHelp({ text, panelName }: { text: string; panelName?: string }) {
  const [hover, setHover] = useState(false)
  const [focused, setFocused] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [place, setPlace] = useState<{ top: number; left: number; body: HTMLElement } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const tipId = useId()
  const open = hover || focused || pinned

  const close = () => { setHover(false); setFocused(false); setPinned(false) }
  // Measured when it opens, so the text sits under the button and stays inside the window.
  const measure = () => {
    const button = buttonRef.current
    if (!button) return
    const r = button.getBoundingClientRect()
    const viewWidth = button.ownerDocument.defaultView?.innerWidth ?? HELP_WIDTH
    setPlace({
      top: r.bottom + HELP_GAP,
      left: Math.max(HELP_GAP, Math.min(r.left, viewWidth - HELP_WIDTH - HELP_GAP)),
      body: button.ownerDocument.body,
    })
  }

  useEffect(() => {
    const button = buttonRef.current
    if (!open || !button) return
    const doc = button.ownerDocument
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && button.contains(e.target)) return
      close()
    }
    doc.addEventListener('keydown', onKeyDown)
    doc.addEventListener('pointerdown', onPointerDown)
    return () => {
      doc.removeEventListener('keydown', onKeyDown)
      doc.removeEventListener('pointerdown', onPointerDown)
    }
  }, [open])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={panelName ? `About the ${panelName} panel` : 'About this panel'}
        aria-expanded={open}
        aria-describedby={open ? tipId : undefined}
        onMouseEnter={() => { measure(); setHover(true) }}
        onMouseLeave={() => setHover(false)}
        onFocus={() => { measure(); setFocused(true) }}
        onBlur={close}
        onClick={() => {
          if (pinned) { close(); return }
          measure()
          setPinned(true)
        }}
        className={cn(
          'inline-flex items-center justify-center w-4 h-4 shrink-0 rounded-full border border-[var(--nl-text-muted)] bg-transparent p-0',
          'text-[10px] font-bold leading-none font-[family-name:var(--nl-font-sans)] cursor-help',
          'hover:text-[var(--nl-text)] hover:border-[var(--nl-text)]',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nl-accent)]',
          open ? 'text-[var(--nl-text)] border-[var(--nl-text)]' : 'text-[var(--nl-text-muted)]',
        )}
      >
        i
      </button>
      {open && place && createPortal(
        <div
          id={tipId}
          role="tooltip"
          className="fixed px-3 py-2 rounded-[var(--nl-radius-panel)] bg-[var(--nl-popover)] text-[var(--nl-text)] shadow-[0_8px_24px_#000a] font-[family-name:var(--nl-font-sans)] text-xs leading-relaxed font-normal normal-case tracking-normal whitespace-normal pointer-events-none"
          style={{ zIndex: 9999, width: HELP_WIDTH, top: place.top, left: place.left }}
        >
          {text}
        </div>,
        place.body,
      )}
    </>
  )
}
