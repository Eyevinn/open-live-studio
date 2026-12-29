import { useEffect, useId, useRef, useState } from 'react'
import { NlButton, NlStatus } from '@/components/new-look'
import { InlineCopyButton } from '@/components/ui/InlineCopyButton'
import { useEditFromLink } from '@/hooks/useEditFromLink'
import { useServerInfo } from '@/hooks/useServerInfo'
import { cn } from '@/lib/cn'
import { canCheckSource } from '@/lib/source-check'
import { heartbeatAge, indexGatewaysBySource } from '@/lib/gateway'
import { dialInAddress, srtConnectWarningText, srtRowLabel } from '@/lib/srt'
import { deleteUsedInMessage, joinNames, productionsUsingSource } from '@/lib/usedIn'
import { useGatewaysStore } from '@/store/gateways.store'
import { useProductionStore } from '@/store/production.store'
import { useProductionsStore } from '@/store/productions.store'
import { useSourcesStore, type Source } from '@/store/sources.store'
import { AudioStreamsModal } from '../AudioStreamsModal'
import {
  NewSourceDialog, STREAM_TYPE_HAS_ADDRESS, STREAM_TYPE_LABELS, isSrt, mixerInputBySourceOf, sourceRowState, timeSince, useSourceEditor,
} from '../SourcesPanel'
import { NlSourceEditPanel } from './NlSourceEditPanel'
import { SourceCheckButton, SourceCheckStatus, useSourceChecks } from './NlSourceCheck'

/**
 * The Sources tab of the new-look Inputs and outputs page (OL-117a,
 * studio#346): a table with the most important columns and "Used in", and
 * editing in a side panel so the list stays visible. Locks, deleting and
 * creating work as in Classic's Sources tab; `isPhone` makes it read-only
 * (ADR-001).
 */

export const SOURCES_DESCRIPTION = 'Cameras, clips and web pages you can use in a production.'

interface NlSourcesTabProps {
  isPhone: boolean
  /** Open this source in the side panel once it is loaded (`?edit=<id>`, studio#266). */
  editId?: string | null
  onEditOpened?: () => void
}

export function NlSourcesTab({ isPhone, editId: linkEditId, onEditOpened }: NlSourcesTabProps) {
  const { sources, isLoading, lastFetchedAt, removeSource, fetchAll } = useSourcesStore()
  const productions = useProductionsStore((s) => s.productions)
  const fetchProductions = useProductionsStore((s) => s.fetchAll)
  const gateways = useGatewaysStore((s) => s.gateways)
  const fetchGateways = useGatewaysStore((s) => s.fetchAll)
  const clipStates = useProductionStore((s) => s.clipStates)
  const { info } = useServerInfo()
  const editor = useSourceEditor()
  const checks = useSourceChecks()
  const { editTarget, openEdit, closeEdit, activeSourceIds, offer } = editor

  useEffect(() => {
    void fetchAll()
    const id = setInterval(() => void fetchAll(), 15000)
    return () => clearInterval(id)
  }, [fetchAll])

  // "Used in" is worked out from the productions list, so keep it current here.
  useEffect(() => {
    void fetchProductions()
    const id = setInterval(() => void fetchProductions(), 15000)
    return () => clearInterval(id)
  }, [fetchProductions])

  useEffect(() => {
    void fetchGateways()
    const id = setInterval(() => void fetchGateways(), 5000)
    return () => clearInterval(id)
  }, [fetchGateways])

  const gatewayBySource = indexGatewaysBySource(gateways)
  const mixerInputBySource = mixerInputBySourceOf(productions)
  const [addOpen, setAddOpen] = useState(false)
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null)
  const [streamsSourceId, setStreamsSourceId] = useState<string | null>(null)
  // Focus goes back to the button that opened the side panel when it closes.
  const returnFocusRef = useRef<HTMLElement | null>(null)

  // Phone tier: nothing that changes state opens (ADR-001), so an open panel closes.
  useEffect(() => {
    if (isPhone && editTarget) closeEdit()
  }, [isPhone, editTarget, closeEdit])

  // Same locks as the row's Edit: not a gateway's source, not one a live production uses (except clips).
  useEditFromLink(linkEditId, sources, (src) => {
    if (!isPhone && !src.gatewayId && (!activeSourceIds.has(src.id) || src.streamType === 'clip')) openEdit(src)
  }, onEditOpened)

  const editOpenId = editTarget?.id ?? null
  const prevEditOpenId = useRef<string | null>(null)
  useEffect(() => {
    // Saving or closing the panel: give focus back to where it came from.
    if (prevEditOpenId.current !== null && editOpenId === null) {
      returnFocusRef.current?.focus()
      returnFocusRef.current = null
    }
    prevEditOpenId.current = editOpenId
  }, [editOpenId])

  function startEdit(src: Source, trigger: HTMLElement | null) {
    returnFocusRef.current = trigger
    openEdit(src)
  }

  const sorted = [...sources].sort((a, b) => a.name.localeCompare(b.name))
  const deleteTarget = deleteTargetId ? sources.find((s) => s.id === deleteTargetId) ?? null : null
  const streamsSource = streamsSourceId ? sources.find((s) => s.id === streamsSourceId) : null

  return (
    <div className={cn('grid gap-4 items-start min-h-0', editTarget ? 'grid-cols-[minmax(0,1fr)_minmax(340px,420px)]' : 'grid-cols-1')}>
      <div className="flex flex-col gap-3 min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          <p className="m-0 mr-auto text-[13px] text-[var(--nl-text-muted)]">{SOURCES_DESCRIPTION}</p>
          <span className="nl-mono text-[11px] text-[var(--nl-text-muted)]">
            {sources.length} sources · refreshed {timeSince(lastFetchedAt)}{isLoading ? ' · refreshing…' : ''}
          </span>
          {!isPhone && <NlButton variant="primary" onClick={() => setAddOpen(true)}>New source</NlButton>}
        </div>

        <div className="rounded-[var(--nl-radius-panel)] bg-[var(--nl-panel)] px-2.5 py-1 min-w-0">
          <table className="w-full table-fixed border-collapse text-[13px]">
            <caption className="sr-only">Sources</caption>
            <colgroup>
              <col className="w-[24%]" />
              <col className="w-[11%]" />
              <col />
              <col className="w-[20%]" />
              {!isPhone && <col className="w-[170px]" />}
            </colgroup>
            <thead>
              <tr className="text-left text-[11px] font-medium text-[var(--nl-text-muted)]">
                <th scope="col" className="py-2 px-2 font-medium">Name</th>
                <th scope="col" className="py-2 px-2 font-medium">Type</th>
                <th scope="col" className="py-2 px-2 font-medium">Address</th>
                <th scope="col" className="py-2 px-2 font-medium">Used in</th>
                {!isPhone && <th scope="col" className="py-2 px-2 font-medium"><span className="sr-only">Actions</span></th>}
              </tr>
            </thead>
            <tbody>
              {sorted.length === 0 && (
                <tr>
                  <td colSpan={isPhone ? 4 : 5} className="py-4 px-2 text-[var(--nl-text-muted)]">
                    {isLoading ? 'Loading sources…' : 'No sources yet.'}
                  </td>
                </tr>
              )}
              {sorted.map((src) => {
                const row = sourceRowState(src, activeSourceIds, mixerInputBySource, clipStates)
                const link = src.gatewayId ? gatewayBySource.get(src.id) : undefined
                const gateway = link?.gateway
                const gatewayOffline = row.gatewayOwned && (!gateway || gateway.health !== 'healthy')
                const uplink = link?.input?.uplink ?? null
                const ingest = isSrt(src.streamType) && src.address ? dialInAddress(src.address, src.connect, info?.stromHost) : null
                const usedIn = productionsUsingSource(src.id, productions)
                const warning = isSrt(src.streamType) ? srtConnectWarningText(src.connect) : null
                const address = row.gatewayOwned && uplink
                  ? `${(uplink.bitrateKbps / 1000).toFixed(1)} Mbps · ${uplink.rtt_ms} ms RTT${uplink.dropped > 0 ? ` · ${uplink.dropped} dropped` : ''}`
                  : STREAM_TYPE_HAS_ADDRESS[src.streamType]
                    ? (isSrt(src.streamType) && src.address ? srtRowLabel(src.address, src.connect, info?.stromHost, 'sender dials', offer.relays) : src.address)
                    : ''
                const selected = editTarget?.id === src.id
                return (
                  <tr
                    key={src.id}
                    className={cn(
                      'border-t border-[var(--nl-line)] align-top',
                      selected && 'bg-[var(--nl-accent-tint)] shadow-[inset_3px_0_0_var(--nl-accent)]',
                    )}
                  >
                    <td className="py-2 px-2 min-w-0">
                      <div className="flex flex-col gap-1 min-w-0">
                        <span className="font-semibold truncate" title={src.name}>{src.name}</span>
                        {gatewayOffline ? (
                          <NlStatus state="warning" label={`Gateway offline${gateway?.lastSeenAt ? `, last seen ${heartbeatAge(gateway.lastSeenAt)}` : ', never seen'}`} />
                        ) : row.inActiveProduction ? (
                          <NlStatus state="on" label="In a running production" />
                        ) : null}
                        {row.gatewayOwned && (
                          <span className="text-[11px] text-[var(--nl-text-muted)] truncate" title={gateway ? `Registered by gateway ${gateway.name}` : 'Registered by a gateway'}>
                            via {gateway?.name ?? 'gateway'}
                          </span>
                        )}
                        {canCheckSource(src.streamType) && <SourceCheckStatus source={src} state={checks.states[src.id]} />}
                      </div>
                    </td>
                    <td className="py-2 px-2">
                      <span className="nl-mono inline-block max-w-full truncate rounded-[var(--nl-radius-control)] bg-[var(--nl-button)] px-1.5 py-0.5 text-[11px]">
                        {STREAM_TYPE_LABELS[src.streamType]}
                      </span>
                    </td>
                    <td className="py-2 px-2 min-w-0">
                      <div className="flex flex-col gap-1 min-w-0">
                        {address ? (
                          <span className="nl-mono text-[11px] truncate" title={address}>
                            {address}
                            {src.latency != null && src.latency !== 125 && <span className="text-[var(--nl-text-muted)]"> · {src.latency} ms</span>}
                          </span>
                        ) : (
                          <span className="text-[11px] text-[var(--nl-text-muted)]">No address</span>
                        )}
                        {ingest && !row.gatewayOwned && <span><InlineCopyButton label="Copy address to send to" value={ingest} /></span>}
                        {warning && <span className="text-[11px] text-[var(--nl-warning)]">{warning}</span>}
                      </div>
                    </td>
                    <td className="py-2 px-2 min-w-0">
                      {usedIn.length > 0 ? (
                        <span className="block truncate" title={joinNames(usedIn.map((p) => p.name))} data-testid="used-in">
                          {joinNames(usedIn.map((p) => p.name))}
                        </span>
                      ) : (
                        <span className="text-[var(--nl-text-muted)]" data-testid="used-in">Not used</span>
                      )}
                    </td>
                    {!isPhone && (
                      <td className="py-1.5 px-2">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {canCheckSource(src.streamType) && (
                            <SourceCheckButton source={src} state={checks.states[src.id]} onCheck={() => void checks.run(src.id)} />
                          )}
                          {row.showAudioStreams && (
                            <NlButton size="sm" variant="ghost" onClick={() => setStreamsSourceId(src.id)} title="Show the audio streams this source carries" aria-label={`Audio streams of ${src.name}`}>
                              Tracks
                            </NlButton>
                          )}
                          <NlButton
                            size="sm"
                            selected={selected}
                            disabled={row.editLocked}
                            title={row.editTitle}
                            aria-label={`Edit ${src.name}`}
                            onClick={(e) => startEdit(src, e.currentTarget)}
                          >
                            Edit
                          </NlButton>
                          <NlButton
                            size="sm"
                            variant="ghost"
                            disabled={row.deleteLocked}
                            title={row.deleteTitle}
                            aria-label={`Delete ${src.name}`}
                            onClick={() => setDeleteTargetId(src.id)}
                          >
                            Delete
                          </NlButton>
                        </div>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {editTarget && !isPhone && (
        <div className="sticky top-0 min-w-0 max-h-[calc(100dvh-10rem)] flex flex-col">
          <NlSourceEditPanel editor={editor} stromHost={info?.stromHost} onClose={closeEdit} />
        </div>
      )}

      {streamsSource && <AudioStreamsModal source={streamsSource} onClose={() => setStreamsSourceId(null)} />}

      {deleteTarget && (
        <DeleteSourceDialog
          name={deleteTarget.name}
          message={deleteUsedInMessage(productionsUsingSource(deleteTarget.id, productions))}
          onCancel={() => setDeleteTargetId(null)}
          onDelete={() => {
            void removeSource(deleteTarget.id)
            if (editTarget?.id === deleteTarget.id) closeEdit()
            setDeleteTargetId(null)
          }}
        />
      )}

      <NewSourceDialog open={addOpen} onClose={() => setAddOpen(false)} />
    </div>
  )
}

/** Delete question; it names the productions that use the source. "Cancel" has focus. */
function DeleteSourceDialog({ name, message, onCancel, onDelete }: { name: string; message: string; onCancel: () => void; onDelete: () => void }) {
  const titleId = useId()
  const descId = useId()
  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onCancel() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onCancel])
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="w-full max-w-sm flex flex-col gap-3 p-4 rounded-[var(--nl-radius-panel)] bg-[var(--nl-popover)] text-[var(--nl-text)] font-[family-name:var(--nl-font-sans)]"
      >
        <h2 id={titleId} className="m-0 text-[15px] font-semibold normal-case tracking-normal">Delete {name}?</h2>
        <div id={descId} className="flex flex-col gap-2 text-[13px] text-[var(--nl-text-muted)]">
          {message && <p className="m-0 text-[var(--nl-text)]">{message}</p>}
          <p className="m-0">This cannot be undone.</p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <NlButton autoFocus onClick={onCancel}>Cancel</NlButton>
          <NlButton variant="primary" onClick={onDelete}>Delete</NlButton>
        </div>
      </div>
    </div>
  )
}
