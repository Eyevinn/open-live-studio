import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { NlButton, NlSurface } from '@/components/new-look'
import { cn } from '@/lib/cn'

/**
 * The new-look Inputs and outputs page (OL-117a, studio#346): Classic's I/O
 * page with the same seven tabs, and no numbers on them. The Sources and
 * Outputs (OL-117b) tabs are built in the new look; the other tabs show their
 * Classic content inside this layout until OL-117c.
 */

export const INPUTS_OUTPUTS_TITLE = 'Inputs and outputs'
export const INPUTS_OUTPUTS_SUBTITLE = 'Shared by all productions in this control room'
export const PHONE_READ_ONLY_NOTE = 'Use a tablet or wider to make changes.'

export interface IoTab<T extends string> {
  id: T
  label: string
}

interface NlInputsOutputsPageProps<T extends string> {
  tabs: readonly IoTab<T>[]
  activeTab: T
  onTab: (tab: T) => void
  isPhone: boolean
  onSave: () => void
  onRestore: () => void
  children: ReactNode
}

export function NlInputsOutputsPage<T extends string>({ tabs, activeTab, onTab, isPhone, onSave, onRestore, children }: NlInputsOutputsPageProps<T>) {
  const tabRefs = useRef(new Map<T, HTMLButtonElement>())

  // Tabs pattern: arrow keys, Home and End move between tabs and open them.
  function onTabKey(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number | null = null
    if (e.key === 'ArrowRight') next = (index + 1) % tabs.length
    else if (e.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = tabs.length - 1
    if (next === null) return
    e.preventDefault()
    const tab = tabs[next]!
    onTab(tab.id)
    tabRefs.current.get(tab.id)?.focus()
  }

  return (
    <NlSurface className="flex flex-col h-full min-h-0">
      <header className="flex flex-wrap items-end gap-3 px-5 pt-4 pb-3">
        <div className="mr-auto min-w-0">
          <h1 className="m-0 text-lg font-semibold normal-case tracking-normal truncate">{INPUTS_OUTPUTS_TITLE}</h1>
          <p className="m-0 text-xs text-[var(--nl-text-muted)]">{INPUTS_OUTPUTS_SUBTITLE}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Below 768 px the page is read-only (ADR-001): restoring changes state, saving to a file does not. */}
          {isPhone
            ? <p className="m-0 text-xs text-[var(--nl-text-muted)]">{PHONE_READ_ONLY_NOTE}</p>
            : <NlButton onClick={onRestore}>Restore from file</NlButton>}
          <NlButton onClick={onSave}>Save to file</NlButton>
        </div>
      </header>

      <div role="tablist" aria-label={INPUTS_OUTPUTS_TITLE} className="flex flex-wrap gap-1 px-5 border-b border-[var(--nl-line)]">
        {tabs.map((tab, i) => {
          const selected = tab.id === activeTab
          return (
            <button
              key={tab.id}
              ref={(el) => { if (el) tabRefs.current.set(tab.id, el); else tabRefs.current.delete(tab.id) }}
              type="button"
              role="tab"
              id={`nl-io-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`nl-io-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => onTab(tab.id)}
              onKeyDown={(e) => onTabKey(e, i)}
              className={cn(
                'h-9 px-3 -mb-px text-[13px] cursor-pointer border-0 bg-transparent font-[family-name:var(--nl-font-sans)]',
                'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--nl-accent)]',
                selected
                  ? 'text-[var(--nl-text)] font-semibold shadow-[inset_0_-2px_0_var(--nl-accent)]'
                  : 'text-[var(--nl-text-muted)] hover:text-[var(--nl-text)]',
              )}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      <div
        role="tabpanel"
        id={`nl-io-panel-${activeTab}`}
        aria-labelledby={`nl-io-tab-${activeTab}`}
        className="flex-1 min-h-0 overflow-auto p-5"
      >
        {children}
      </div>
    </NlSurface>
  )
}
