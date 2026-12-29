import { useRef, type KeyboardEvent } from 'react'
import { cn } from '@/lib/cn'

/**
 * New-look tabs (OL-124b, #369): `role=tablist` with arrow, Home and End keys,
 * an inset accent underline on the open tab and a `--nl-line` border. Shared
 * by Inputs and outputs and the control room. Pair with `nlTabPanelProps` on
 * the element that shows the open tab.
 */
export interface NlTab<T extends string> {
  id: T
  label: string
}

interface NlTabsProps<T extends string> {
  tabs: readonly NlTab<T>[]
  activeTab: T
  onTab: (tab: T) => void
  /** Accessible name of the tablist. */
  label: string
  /** Prefix for the tab and panel ids, e.g. `nl-io`. */
  idPrefix: string
}

export function nlTabPanelProps(idPrefix: string, activeTab: string) {
  return {
    role: 'tabpanel',
    id: `${idPrefix}-panel-${activeTab}`,
    'aria-labelledby': `${idPrefix}-tab-${activeTab}`,
  } as const
}

export function NlTabs<T extends string>({ tabs, activeTab, onTab, label, idPrefix }: NlTabsProps<T>) {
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
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1 px-5 border-b border-[var(--nl-line)]">
      {tabs.map((tab, i) => {
        const selected = tab.id === activeTab
        return (
          <button
            key={tab.id}
            ref={(el) => { if (el) tabRefs.current.set(tab.id, el); else tabRefs.current.delete(tab.id) }}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${tab.id}`}
            aria-selected={selected}
            aria-controls={`${idPrefix}-panel-${tab.id}`}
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
  )
}
