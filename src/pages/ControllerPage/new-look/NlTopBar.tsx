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
}

/**
 * The new-look top bar of the production screen (OL-108b, #326): production
 * name, named panel buttons, layout, the program timer with its start-time
 * setting and the clock (the same TimerBar as Classic, in the new style), and
 * the Live mark. A panel button shows whether its panel is on in its pressed
 * state and accent bar, not only by colour.
 */
export function NlTopBar({ productionName, panelButtons, panels, onTogglePanel, layoutControls, isOnAir }: NlTopBarProps) {
  return (
    <header
      data-testid="nl-top-bar"
      // Wraps on narrow windows instead of scrolling, so the timer's start-time popover is never clipped.
      className="font-[family-name:var(--nl-font-sans)] normal-case tracking-normal relative z-20 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-1.5 min-h-12 shrink-0 bg-[var(--nl-panel)] text-[var(--nl-text)]"
    >
      <h1 className="m-0 min-w-[6rem] max-w-[16rem] truncate text-sm font-semibold normal-case tracking-normal" title={productionName}>
        {productionName}
      </h1>
      {panelButtons.length > 0 && (
        <div role="group" aria-label="Panels" className="flex items-center gap-0.5 p-0.5 rounded-[var(--nl-radius-control)] bg-[var(--nl-page)] shrink-0">
          {panelButtons.map(({ key, label }) => (
            <NlButton
              key={key}
              size="sm"
              variant="ghost"
              selected={panels[key]}
              onClick={() => onTogglePanel(key)}
            >
              {label}
            </NlButton>
          ))}
        </div>
      )}
      {layoutControls}
      <div className="ml-auto flex items-center gap-2 shrink-0">
        <TimerBar />
        <LiveMark isOnAir={isOnAir} />
        {/* Renders nothing until OL-118 (#321) shows the button. */}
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
