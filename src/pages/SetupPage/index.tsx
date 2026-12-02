import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { PageHeader } from '@/components/layout/PageHeader'
import { SourcesPanel } from './SourcesPanel'
import { GraphicsPanel } from './GraphicsPanel'
import { OutputsPanel } from './OutputsPanel'
import { GatewaysPanel } from './GatewaysPanel'
import { StoragePanel } from './StoragePanel'
import { IntercomPanel } from './IntercomPanel'
import { RecordingsPanel } from './RecordingsPanel'
import { SaveIoConfigDialog } from './SaveConfigDialog'
import { RestoreConfigDialog } from './RestoreConfigDialog'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/cn'
import { legacyTabRedirect } from '@/lib/setupTabs'

type Tab = 'sources' | 'gateways' | 'storage' | 'intercom' | 'graphics' | 'outputs' | 'recordings'

const TABS: { id: Tab; label: string }[] = [
  { id: 'sources', label: 'Sources' },
  { id: 'gateways', label: 'Gateways' },
  { id: 'storage', label: 'Storage' },
  { id: 'intercom', label: 'Intercom' },
  { id: 'graphics', label: 'Graphics' },
  { id: 'outputs', label: 'Outputs' },
  { id: 'recordings', label: 'Recordings' },
]

function isTab(value: string | null): value is Tab {
  return TABS.some((t) => t.id === value)
}

export function SetupPage() {
  // `?tab=recordings&production=<id>` is the Recordings shortcut on a
  // production row (studio#220).
  // `?tab=<tab>&edit=<id>` opens that item's edit dialog: the restore summary
  // links each item that still needs a secret (studio#266).
  const [searchParams, setSearchParams] = useSearchParams()
  // `?tab=tams[&edit=<id>]` (the removed OL-81 TAMS tab) opens Storage, where
  // TAMS gateways now live (OL-83 §8.2). Read through the rewrite on the first
  // render too, so the right tab (and edit dialog) opens without a flash.
  const redirect = legacyTabRedirect(searchParams)
  const effectiveParams = redirect ?? searchParams
  const tabParam = effectiveParams.get('tab')
  const editId = effectiveParams.get('edit')
  const [activeTab, setActiveTab] = useState<Tab>(isTab(tabParam) ? tabParam : 'sources')

  const redirectQuery = redirect?.toString() ?? null
  useEffect(() => {
    if (redirectQuery !== null) setSearchParams(new URLSearchParams(redirectQuery), { replace: true })
  }, [redirectQuery, setSearchParams])
  const recordingsProductionId = searchParams.get('production')
  const [saveOpen, setSaveOpen] = useState(false)
  const [restoreOpen, setRestoreOpen] = useState(false)

  // A link followed while already on Setup changes the query, not the page.
  useEffect(() => {
    if (isTab(tabParam)) setActiveTab(tabParam)
  }, [tabParam, editId])

  function clearEdit() {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.delete('edit')
      return next
    }, { replace: true })
  }

  return (
    <div className="flex flex-col h-full">
      <PageHeader
        title="I/O"
        subtitle="Configure sources, graphics, and outputs"
        actions={
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" onClick={() => setRestoreOpen(true)}>Restore from file</Button>
            <Button size="sm" variant="ghost" onClick={() => setSaveOpen(true)}>Save configuration</Button>
          </div>
        }
      />

      {/* Tabs */}
      <div className="flex border-b border-[--color-border] px-5 pt-2 gap-1">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              'px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors cursor-pointer',
              activeTab === tab.id
                ? 'border-[--color-accent] text-[--color-text-primary]'
                : 'border-transparent text-[--color-text-muted] hover:text-orange-500',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div className="flex-1 overflow-auto p-5">
        {activeTab === 'sources' && <SourcesPanel editId={tabParam === 'sources' ? editId : null} onEditOpened={clearEdit} />}
        {activeTab === 'gateways' && <GatewaysPanel />}
        {activeTab === 'storage' && <StoragePanel editId={tabParam === 'storage' ? editId : null} onEditOpened={clearEdit} />}
        {activeTab === 'intercom' && <IntercomPanel />}
        {activeTab === 'graphics' && <GraphicsPanel />}
        {activeTab === 'outputs' && <OutputsPanel onOpenStorage={() => setActiveTab('storage')} editId={tabParam === 'outputs' ? editId : null} onEditOpened={clearEdit} />}
        {activeTab === 'recordings' && <RecordingsPanel initialProductionId={recordingsProductionId} />}
      </div>

      {saveOpen && <SaveIoConfigDialog onClose={() => setSaveOpen(false)} />}
      {restoreOpen && <RestoreConfigDialog onClose={() => setRestoreOpen(false)} />}
    </div>
  )
}
