import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { PageHeader } from '@/components/layout/PageHeader'
import { SourcesPanel } from './SourcesPanel'
import { GraphicsPanel } from './GraphicsPanel'
import { OutputsPanel } from './OutputsPanel'
import { GatewaysPanel } from './GatewaysPanel'
import { StoragePanel } from './StoragePanel'
import { IntercomPanel } from './IntercomPanel'
import { TamsPanel } from './TamsPanel'
import { RecordingsPanel } from './RecordingsPanel'
import { SaveIoConfigDialog } from './SaveConfigDialog'
import { RestoreConfigDialog } from './RestoreConfigDialog'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/cn'

type Tab = 'sources' | 'gateways' | 'storage' | 'tams' | 'intercom' | 'graphics' | 'outputs' | 'recordings'

const TABS: { id: Tab; label: string }[] = [
  { id: 'sources', label: 'Sources' },
  { id: 'gateways', label: 'Gateways' },
  { id: 'storage', label: 'Storage' },
  { id: 'tams', label: 'TAMS' },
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
  const tabParam = searchParams.get('tab')
  const editId = searchParams.get('edit')
  const [activeTab, setActiveTab] = useState<Tab>(isTab(tabParam) ? tabParam : 'sources')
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
        {activeTab === 'tams' && <TamsPanel editId={tabParam === 'tams' ? editId : null} onEditOpened={clearEdit} />}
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
