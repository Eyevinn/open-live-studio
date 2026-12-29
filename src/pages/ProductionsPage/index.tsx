import { useCallback, useRef, useState } from 'react'
import { PageHeader } from '@/components/layout/PageHeader'
import { LookToggle } from '@/components/look/LookToggle'
import { NlButton, NlDialog, NlPageHeader, NlTabs, nlTabPanelProps } from '@/components/new-look'
import { ProductionsPanel } from '@/pages/SetupPage/ProductionsPanel'
import { ConfigsPanel } from '@/pages/SetupPage/ConfigsPanel'
import { InPageLeaveContext, type InPageLeaveRequest } from '@/pages/SetupPage/new-look/UnsavedChanges'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/cn'
import { useProductionStore } from '@/store/production.store'
import { useLook } from '@/store/look.store'
import { useIsPhone } from '@/hooks/usePhoneLayout'
import { useOnControlRoomList } from '@/lib/controlRoomList'
import { CONTROL_ROOM_TITLE } from './control-room/NlControlRoom'
import { NlSavedSettingsTab, SAVED_SETTINGS_LABEL } from './control-room/NlSavedSettingsTab'

type Tab = 'productions' | 'configs'

const TABS: { id: Tab; label: string }[] = [
  { id: 'productions', label: 'Productions' },
  { id: 'configs', label: 'Configs' },
]

/** The new look calls Classic's Configs "Saved settings" (OL-117d, #349). */
function tabLabel(tab: Tab, isNewLook: boolean): string {
  return tab === 'configs' && isNewLook ? SAVED_SETTINGS_LABEL : TABS.find((t) => t.id === tab)!.label
}

export function ProductionsPage() {
  const [activeTab, setActiveTab] = useState<Tab>('productions')
  const deactivatedExternally = useProductionStore((s) => s.deactivatedExternally)
  const deactivationReason = useProductionStore((s) => s.deactivationReason)
  const setDeactivatedExternally = useProductionStore((s) => s.setDeactivatedExternally)
  // The new look calls this page the control room (OL-115, #318 item 10).
  const isNewLook = useLook() === 'new'
  const isPhone = useIsPhone()

  // The tabs are local state, not router navigation: a page below with unsaved
  // changes (new-look Production options, #327) registers here so switching
  // tabs asks first instead of dropping them.
  const leaveRequest = useRef<InPageLeaveRequest | null>(null)
  const registerLeave = useCallback((request: InPageLeaveRequest) => {
    leaveRequest.current = request
    return () => { if (leaveRequest.current === request) leaveRequest.current = null }
  }, [])
  function selectTab(tab: Tab) {
    if (tab === activeTab) return
    const request = leaveRequest.current
    if (request) request(() => setActiveTab(tab))
    else setActiveTab(tab)
  }

  // Control room in the new-look menu always opens the Productions list
  // (OL-124a, #368). Unsaved changes were asked about before the navigation.
  useOnControlRoomList(() => setActiveTab('productions'))

  // Attribute the deactivation to what actually happened (#130): an idle
  // auto-timeout must not be reported as another user deactivating it.
  const isIdle = deactivationReason === 'idle'
  const deactivatedTitle = isIdle ? 'Production went idle' : 'Production deactivated'
  const deactivatedMessage = isIdle
    ? 'This production was automatically deactivated after being idle. Reactivate it to continue.'
    : 'This production was deactivated by another user.'
  const closeDeactivated = () => setDeactivatedExternally(false)

  return (
    // In the new look the page is one surface, as on Inputs and outputs (OL-124b, #369).
    <div className={cn('flex flex-col h-full', isNewLook && 'nl-surface')}>
      {isNewLook ? (
        <>
          <NlPageHeader title={CONTROL_ROOM_TITLE} subtitle="What is running comes first" actions={<LookToggle />} />
          <NlTabs
            tabs={TABS.map((tab) => ({ id: tab.id, label: tabLabel(tab.id, isNewLook) }))}
            activeTab={activeTab}
            onTab={selectTab}
            label={CONTROL_ROOM_TITLE}
            idPrefix="nl-control-room"
          />
        </>
      ) : (
        <>
          <PageHeader title="Productions" subtitle="Manage productions and configurations" />

          <div className="flex border-b border-[--color-border] px-5 pt-2 gap-1">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                onClick={() => selectTab(tab.id)}
                className={cn(
                  'px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors cursor-pointer',
                  activeTab === tab.id
                    ? 'border-[--color-accent] text-[--color-text-primary]'
                    : 'border-transparent text-[--color-text-muted] hover:text-orange-500',
                )}
              >
                {tabLabel(tab.id, isNewLook)}
              </button>
            ))}
          </div>
        </>
      )}

      <div {...(isNewLook ? nlTabPanelProps('nl-control-room', activeTab) : {})} className="flex-1 overflow-auto p-5">
        <InPageLeaveContext.Provider value={registerLeave}>
          {activeTab === 'productions' && <ProductionsPanel />}
          {activeTab === 'configs' && (isNewLook ? <NlSavedSettingsTab isPhone={isPhone} /> : <ConfigsPanel />)}
        </InPageLeaveContext.Provider>
      </div>

      {deactivatedExternally && (isNewLook ? (
        // New look (OL-124c, #370): the same notice in NlDialog; OK has focus.
        <NlDialog
          title={deactivatedTitle}
          onCancel={closeDeactivated}
          actions={<NlButton autoFocus variant="primary" onClick={closeDeactivated}>OK</NlButton>}
        >
          <p className="m-0 text-[var(--nl-text)]">{deactivatedMessage}</p>
        </NlDialog>
      ) : (
        <Modal open title={deactivatedTitle} onClose={closeDeactivated} className="max-w-sm">
          <div className="flex flex-col gap-4">
            <p className="text-sm text-[--color-text-primary]">
              {deactivatedMessage}
            </p>
            <div className="flex justify-end">
              <Button onClick={closeDeactivated}>OK</Button>
            </div>
          </div>
        </Modal>
      ))}
    </div>
  )
}
