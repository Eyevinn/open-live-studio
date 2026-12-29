import type { ReactNode } from 'react'
import { NlButton } from '@/components/new-look'
import { LookToggle } from '@/components/look/LookToggle'
import type { PanelKey, Panels } from '@/lib/panel-layout'
import { TimerBar } from '../TimerBar'

export interface PanelButton {
  key: PanelKey
  label: string
}

interface NlTopBarProps {
  productionName: string
  /** Named panel buttons; empty on phones, where no panel is shown. */
  panelButtons: readonly PanelButton[]
  panels: Panels
  onTogglePanel: (key: PanelKey) => void
  /** Layout picker, and Lock layout / Reset where the panels can be resized. */
  layoutControls?: ReactNode
  isOnAir: boolean
  /** Panels open in a pop-out window (OL-114, #317): their buttons say so. */
  poppedOut?: ReadonlySet<PanelKey>
}

/**
 * The new-look top bar of the production screen (OL-108b, #326): production
 * name, named panel buttons, layout, the program timer with its start-time
 * setting and the clock (the same TimerBar as Classic, in the new style), and
 * the Live mark. A panel button shows whether its panel is on in its pressed
 * state and accent bar, not only by colour.
 */
export function NlTopBar({ productionName, panelButtons, panels, onTogglePanel, layoutControls, isOnAir, poppedOut }: NlTopBarProps) {
  return (
    <header
      data-testid="nl-top-bar"
      // Wraps on narrow windows instead of scrolling, so the timer's start-time popover is never clipped.
      className="font-[family-name:var(--nl-font-sans)] normal-case tracking-normal relative z-20 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-1.5 min-h-12 shrink-0 bg-[var(--nl-panel)] text-[var(--nl-text)]"
    >
      {/*
        The name is the item that gives way: flex-basis 0 (flex-1) means it counts as only its
        6rem minimum when the bar decides whether to wrap, then grows up to 16rem into the room
        that is left. So a long name truncates instead of pushing the bar onto a second row; the
        bar wraps only when the buttons themselves do not fit (#368 AC3: one row at 1440 px).
      */}
      <h1 className="m-0 flex-1 min-w-[6rem] max-w-[16rem] truncate text-sm font-semibold normal-case tracking-normal" title={productionName}>
        {productionName}
      </h1>
      {panelButtons.length > 0 && (
        <div role="group" aria-label="Panels" className="flex items-center gap-0.5 p-0.5 rounded-[var(--nl-radius-control)] bg-[var(--nl-page)] shrink-0">
          {panelButtons.map(({ key, label }) => {
            const elsewhere = poppedOut?.has(key) ?? false
            return (
              <NlButton
                key={key}
                size="sm"
                variant="ghost"
                selected={panels[key]}
                onClick={() => onTogglePanel(key)}
                title={elsewhere ? `${label} is open in another window` : undefined}
                data-popped-out={elsewhere || undefined}
              >
                {label}
                {/* Open in another window: a mark and words, not colour alone. */}
                {elsewhere && <PoppedOutMark />}
              </NlButton>
            )
          })}
        </div>
      )}
      {layoutControls}
      <div className="ml-auto flex items-center gap-2 shrink-0">
        <TimerBar />
        <LiveMark isOnAir={isOnAir} />
        {/* Try the new look / Back to Classic (OL-118b, #372). */}
        <LookToggle />
      </div>
    </header>
  )
}

function PoppedOutMark() {
  return (
    <>
      <svg aria-hidden="true" width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="ml-1 shrink-0">
        <path d="M7 1.5h3.5V5M10.5 1.5 6 6M9 7.5v3H1.5V3h3" />
      </svg>
      <span className="sr-only"> (open in another window)</span>
    </>
  )
}

interface NlPopOutBarProps {
  productionName: string
  panelLabel: string
  /** Keyboard shortcuts work in this window (the controller pop-out) or not (every other pop-out). */
  shortcutsActive: boolean
  isOnAir: boolean
}

/**
 * The bar of a new-look pop-out window (OL-114, #317): the production, the
 * panel, whether keyboard shortcuts work here, the Live mark, and Back to
 * Classic (OL-118b, #372), so every window can switch.
 */
export function NlPopOutBar({ productionName, panelLabel, shortcutsActive, isOnAir }: NlPopOutBarProps) {
  return (
    <header
      data-testid="nl-pop-out-bar"
      className="font-[family-name:var(--nl-font-sans)] normal-case tracking-normal relative z-20 flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1 min-h-9 shrink-0 bg-[var(--nl-panel)] text-[var(--nl-text)]"
    >
      <h1 className="m-0 min-w-0 truncate text-sm font-semibold normal-case tracking-normal" title={`${productionName}: ${panelLabel}`}>
        {productionName}
        <span className="font-normal text-[var(--nl-text-muted)]"> · {panelLabel}</span>
      </h1>
      <div className="ml-auto flex items-center gap-2 shrink-0">
        <span data-testid="nl-shortcuts-note" className="text-xs text-[var(--nl-text-muted)]">
          {shortcutsActive ? 'Keyboard shortcuts work here' : 'Keyboard shortcuts are not active in this window'}
        </span>
        <LiveMark isOnAir={isOnAir} />
        <LookToggle />
      </div>
    </header>
  )
}

/** Red means on air; the text says it too, so the state is never shown by colour alone. */
function LiveMark({ isOnAir }: { isOnAir: boolean }) {
  return (
    <span
      data-testid="nl-live-mark"
      data-live={isOnAir}
      className={[
        'inline-flex items-center gap-1.5 h-7 px-3 rounded-[var(--nl-radius-control)] text-xs font-semibold select-none',
        isOnAir ? 'bg-[var(--nl-on-air)] text-[var(--nl-text-on-fill)]' : 'bg-[var(--nl-button)] text-[var(--nl-text-muted)]',
      ].join(' ')}
    >
      <span
        aria-hidden="true"
        className={[
          'inline-block w-2 h-2 rounded-full',
          isOnAir ? 'bg-[var(--nl-text-on-fill)]' : 'bg-transparent shadow-[inset_0_0_0_1.5px_var(--nl-text-muted)]',
        ].join(' ')}
      />
      {isOnAir ? 'Live' : 'Not live'}
    </span>
  )
}
