import type { ReactNode } from 'react'
import { LookToggle } from '@/components/look/LookToggle'
import { NlButton, NlPageHeader, NlSurface, NlTabs, nlTabPanelProps, type NlTab } from '@/components/new-look'

/**
 * The new-look Inputs and outputs page (OL-117a, studio#346): Classic's I/O
 * page with the same seven tabs, and no numbers on them. Sources (OL-117a),
 * Outputs (OL-117b) and Graphics, Storage, Recordings, Gateways and Intercom
 * (OL-117c) are built in the new look.
 */

export const INPUTS_OUTPUTS_TITLE = 'Inputs and outputs'
export const INPUTS_OUTPUTS_SUBTITLE = 'Shared by all productions in this control room'
export const PHONE_READ_ONLY_NOTE = 'Use a tablet or wider to make changes.'

export type IoTab<T extends string> = NlTab<T>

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
  return (
    <NlSurface className="flex flex-col h-full min-h-0">
      <NlPageHeader
        title={INPUTS_OUTPUTS_TITLE}
        subtitle={INPUTS_OUTPUTS_SUBTITLE}
        actions={
          <>
            {/* Below 768 px the page is read-only (ADR-001): restoring changes state, saving to a file does not. */}
            {isPhone
              ? <p className="m-0 text-xs text-[var(--nl-text-muted)]">{PHONE_READ_ONLY_NOTE}</p>
              : <NlButton onClick={onRestore}>Restore from file</NlButton>}
            <NlButton onClick={onSave}>Save to file</NlButton>
            {/* Back to Classic (OL-118b, #372). */}
            <LookToggle />
          </>
        }
      />

      <NlTabs tabs={tabs} activeTab={activeTab} onTab={onTab} label={INPUTS_OUTPUTS_TITLE} idPrefix="nl-io" />

      <div {...nlTabPanelProps('nl-io', activeTab)} className="flex-1 min-h-0 overflow-auto p-5">
        {children}
      </div>
    </NlSurface>
  )
}
