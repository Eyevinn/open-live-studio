import { useEffect, useRef, useState } from 'react'
import { NlButton } from '@/components/new-look'
import { InlineCopyButton } from '@/components/ui/InlineCopyButton'
import { RTMP_PLATFORM_LABELS } from '@/components/ui/RtmpDestinationFields'
import { useEditFromLink } from '@/hooks/useEditFromLink'
import { useServerInfo } from '@/hooks/useServerInfo'
import { cn } from '@/lib/cn'
import { plainOutputStatus } from '@/lib/outputStatus'
import { recordingStorageLabel, storageSelection } from '@/lib/recordingOutput'
import { dialInAddress, srtConnectWarningText, srtRowLabel } from '@/lib/srt'
import { TAMS_NEXT_ACTIVATION, tamsSettingsSummary, tamsStorageLabel } from '@/lib/tamsOutput'
import { deleteUsedInMessage, joinNames, productionsUsingOutput } from '@/lib/usedIn'
import type { ApiStorageConnection, SrtRelayEndpoint } from '@/lib/api'
import { useOutputsStore, type Output } from '@/store/outputs.store'
import { useProductionsStore } from '@/store/productions.store'
import { useStorageStore } from '@/store/storage.store'
import { NewOutputDialog, OUTPUT_TYPE_LABELS, editLockedWhileLive, useOutputEditor } from '../OutputsPanel'
import { timeSince } from '../SourcesPanel'
import { NlDeleteDialog } from './NlDeleteDialog'
import { NlOutputDetailsPanel, NlOutputEditPanel, OutputStatusMark } from './NlOutputPanel'

/**
 * The Outputs tab of the new-look Inputs and outputs page (OL-117b,
 * studio#347): a table with the most important columns, "Used in" and the
 * status in plain words (Running, Problem, Not running, Not used). Editing
 * opens in a side panel so the list stays visible; an output that cannot be
 * edited while live opens read-only there, so a Problem can be read. Locks,
 * deleting and creating work as in Classic's Outputs tab; `isPhone` makes it
 * read-only (ADR-001).
 */

export const OUTPUTS_DESCRIPTION = 'Where the program goes: streams, recordings and TAMS.'

export const OUTPUT_EDIT_LOCKED = 'Cannot edit output in an active production'

interface DestinationContext {
  storageConnections: ApiStorageConnection[]
  storageLoaded: boolean
  stromHost?: string
  relays: SrtRelayEndpoint[]
}

/** Where the output goes, as one line: the SRT address, the RTMP platform and URL, or the storage. */
export function outputDestination(o: Output, ctx: DestinationContext): string {
  if (o.outputType === 'recording') {
    return `Storage: ${ctx.storageLoaded ? recordingStorageLabel(o.connectionId, ctx.storageConnections) : (storageSelection(o.connectionId) || 'Default')}`
  }
  if (o.outputType === 'tams') {
    const summary = tamsSettingsSummary(o)
    return `Storage: ${ctx.storageLoaded ? tamsStorageLabel(o.connectionId, ctx.storageConnections) : (o.connectionId ?? '(none)')}${summary ? ` · ${summary}` : ''}`
  }
  if (o.rtmp) return `${RTMP_PLATFORM_LABELS[o.rtmp.platform]} · ${o.rtmp.ingestUrl} · ${o.rtmp.streamKeySet ? 'key set' : 'no key'}`
  if (o.url) return srtRowLabel(o.url, o.connect, ctx.stromHost, 'viewers dial', ctx.relays)
  return ''
}

interface NlOutputsTabProps {
  isPhone: boolean
  /** Switches to the Storage tab (the "No storage available" link). */
  onOpenStorage?: () => void
  /** Open this output in the side panel once it is loaded (`?edit=<id>`, studio#266). */
  editId?: string | null
  onEditOpened?: () => void
  /**
   * Show this output and its error (`?focus=<id>`): the control room's link
   * on "1 of N has a problem" (OL-115, studio#318). Opens it read-only in the
   * side panel (on a phone the error is read in the row) and scrolls to it.
   */
  focusId?: string | null
}

export function NlOutputsTab({ isPhone, onOpenStorage, editId: linkEditId, onEditOpened, focusId }: NlOutputsTabProps) {
  const { outputs, isLoading, lastFetchedAt, removeOutput, fetchAll } = useOutputsStore()
  const productions = useProductionsStore((s) => s.productions)
  const fetchProductions = useProductionsStore((s) => s.fetchAll)
  const storageConnections = useStorageStore((s) => s.connections)
  const storageLoaded = useStorageStore((s) => s.loaded)
  const fetchStorage = useStorageStore((s) => s.fetchAll)
  const { info } = useServerInfo()
  const editor = useOutputEditor()
  const { editTarget, openEdit, closeEdit, activeOutputIds, offer, notice, setNotice } = editor

  useEffect(() => {
    void fetchAll()
    const id = setInterval(() => void fetchAll(), 15000)
    return () => clearInterval(id)
  }, [fetchAll])

  // "Used in" and the status are worked out from the productions list, so keep it current here.
  useEffect(() => {
    void fetchProductions()
    const id = setInterval(() => void fetchProductions(), 15000)
    return () => clearInterval(id)
  }, [fetchProductions])

  // Connection names for Recording and TAMS rows and the storage selector.
  useEffect(() => { void fetchStorage() }, [fetchStorage])

  const [addOpen, setAddOpen] = useState(false)
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  /** The output open read-only in the side panel (it cannot be edited now). */
  const [detailsId, setDetailsId] = useState<string | null>(null)
  // Focus goes back to the button that opened the side panel when it closes.
  const returnFocusRef = useRef<HTMLElement | null>(null)

  // Phone tier: nothing that changes state opens (ADR-001), so an open editor closes.
  useEffect(() => {
    if (isPhone && editTarget) closeEdit()
  }, [isPhone, editTarget, closeEdit])

  // Same lock as the row's Edit: not while a production that uses it is live (a TAMS output aside).
  useEditFromLink(linkEditId, outputs, (o) => {
    if (!isPhone && (!activeOutputIds.has(o.id) || !editLockedWhileLive(o))) { setDetailsId(null); openEdit(o) }
  }, onEditOpened)

  // `?focus=<id>`: once that output is in the list, show it read-only (once per id).
  const focusLoaded = !!focusId && outputs.some((o) => o.id === focusId)
  const focusShown = useRef<string | null>(null)
  useEffect(() => {
    if (!focusLoaded || !focusId || focusShown.current === focusId) return
    focusShown.current = focusId
    if (!isPhone) setDetailsId(focusId)
    document.getElementById(`output-row-${focusId}`)?.scrollIntoView?.({ block: 'center' })
  }, [focusLoaded, focusId, isPhone])

  const panelOpenId = editTarget?.id ?? detailsId
  const prevPanelOpenId = useRef<string | null>(null)
  useEffect(() => {
    // Saving or closing the panel: give focus back to where it came from.
    if (prevPanelOpenId.current !== null && panelOpenId === null) {
      returnFocusRef.current?.focus()
      returnFocusRef.current = null
    }
    prevPanelOpenId.current = panelOpenId
  }, [panelOpenId])

  function startEdit(o: Output, trigger: HTMLElement | null) {
    returnFocusRef.current = trigger
    setDetailsId(null)
    openEdit(o)
  }

  function showDetails(o: Output, trigger: HTMLElement | null) {
    returnFocusRef.current = trigger
    if (editTarget) closeEdit()
    setDetailsId(o.id)
  }

  async function handleDelete(id: string) {
    setDeleteError(null)
    try {
      await removeOutput(id)
      if (editTarget?.id === id) closeEdit()
      if (detailsId === id) setDetailsId(null)
      setDeleteTargetId(null)
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete output')
    }
  }

  const ctx: DestinationContext = { storageConnections, storageLoaded, stromHost: info?.stromHost, relays: offer.relays }
  const deleteTarget = deleteTargetId ? outputs.find((o) => o.id === deleteTargetId) ?? null : null
  const detailsOutput = detailsId && !editTarget ? outputs.find((o) => o.id === detailsId) ?? null : null
  const editOutput = editTarget ? outputs.find((o) => o.id === editTarget.id) : undefined
  const panelOpen = !isPhone && (!!editTarget || !!detailsOutput)

  return (
    <div className={cn('grid gap-4 items-start min-h-0', panelOpen ? 'grid-cols-[minmax(0,1fr)_minmax(340px,420px)]' : 'grid-cols-1')}>
      <div className="flex flex-col gap-3 min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          <p className="m-0 mr-auto text-[13px] text-[var(--nl-text-muted)]">{OUTPUTS_DESCRIPTION}</p>
          <span className="nl-mono text-[11px] text-[var(--nl-text-muted)]">
            {outputs.length} outputs · refreshed {timeSince(lastFetchedAt)}{isLoading ? ' · refreshing…' : ''}
          </span>
          {!isPhone && <NlButton variant="primary" onClick={() => setAddOpen(true)}>New output</NlButton>}
        </div>

        {notice && (
          <div role="status" className="flex items-center gap-3 rounded-[var(--nl-radius-control)] bg-[var(--nl-button)] shadow-[inset_3px_0_0_var(--nl-warning)] px-3 py-2 text-[13px]">
            <span className="mr-auto">{notice}</span>
            <NlButton size="sm" variant="ghost" onClick={() => setNotice(null)}>Dismiss</NlButton>
          </div>
        )}

        <div className="rounded-[var(--nl-radius-panel)] bg-[var(--nl-panel)] px-2.5 py-1 min-w-0">
          <table className="w-full table-fixed border-collapse text-[13px]">
            <caption className="sr-only">Outputs</caption>
            <colgroup>
              <col className="w-[20%]" />
              <col className="w-[11%]" />
              <col />
              <col className="w-[17%]" />
              <col className="w-[13%]" />
              {!isPhone && <col className="w-[150px]" />}
            </colgroup>
            <thead>
              <tr className="text-left text-[11px] font-medium text-[var(--nl-text-muted)]">
                <th scope="col" className="py-2 px-2 font-medium">Name</th>
                <th scope="col" className="py-2 px-2 font-medium">Type</th>
                <th scope="col" className="py-2 px-2 font-medium">Destination</th>
                <th scope="col" className="py-2 px-2 font-medium">Used in</th>
                <th scope="col" className="py-2 px-2 font-medium">Status</th>
                {!isPhone && <th scope="col" className="py-2 px-2 font-medium"><span className="sr-only">Actions</span></th>}
              </tr>
            </thead>
            <tbody>
              {outputs.length === 0 && (
                <tr>
                  <td colSpan={isPhone ? 5 : 6} className="py-4 px-2 text-[var(--nl-text-muted)]">
                    {isLoading ? 'Loading outputs…' : 'No outputs yet. Add one to send program video to an external destination.'}
                  </td>
                </tr>
              )}
              {outputs.map((o) => {
                const inActiveProd = activeOutputIds.has(o.id)
                const editLocked = inActiveProd && editLockedWhileLive(o)
                const view = plainOutputStatus(o, productions)
                const usedIn = joinNames(productionsUsingOutput(o.id, productions).map((p) => p.name))
                const destination = outputDestination(o, ctx)
                const viewer = o.url ? dialInAddress(o.url, o.connect, info?.stromHost) : null
                const warning = o.url ? srtConnectWarningText(o.connect) : null
                const selected = panelOpenId === o.id
                const firstError = view.errors[0]?.error
                return (
                  <tr
                    key={o.id}
                    id={`output-row-${o.id}`}
                    data-testid={`output-row-${o.id}`}
                    aria-current={o.id === focusId || undefined}
                    className={cn(
                      'border-t border-[var(--nl-line)] align-top',
                      selected && 'bg-[var(--nl-accent-tint)] shadow-[inset_3px_0_0_var(--nl-accent)]',
                    )}
                  >
                    <td className="py-2 px-2 min-w-0">
                      <span className="block font-semibold truncate" title={o.name}>{o.name}</span>
                    </td>
                    <td className="py-2 px-2">
                      <span className="nl-mono inline-block max-w-full truncate rounded-[var(--nl-radius-control)] bg-[var(--nl-button)] px-1.5 py-0.5 text-[11px]">
                        {OUTPUT_TYPE_LABELS[o.outputType]}
                      </span>
                    </td>
                    <td className="py-2 px-2 min-w-0">
                      <div className="flex flex-col gap-1 min-w-0">
                        {destination
                          ? <span className="nl-mono text-[11px] truncate" title={destination}>{destination}</span>
                          : <span className="text-[11px] text-[var(--nl-text-muted)]">No address</span>}
                        {viewer && <span><InlineCopyButton label="Copy viewer address" value={viewer} /></span>}
                        {warning && <span className="text-[11px] text-[var(--nl-warning)]">{warning}</span>}
                      </div>
                    </td>
                    <td className="py-2 px-2 min-w-0">
                      {usedIn
                        ? <span className="block truncate" title={usedIn} data-testid="used-in">{usedIn}</span>
                        : <span className="text-[var(--nl-text-muted)]" data-testid="used-in">Not used</span>}
                    </td>
                    <td className="py-2 px-2 min-w-0" data-testid="output-status">
                      <OutputStatusMark view={view} />
                      {/* No side panel below 768 px: the error is read in the row. */}
                      {isPhone && firstError && <span className="block mt-1 text-[11px] text-[var(--nl-text-muted)] break-words">{firstError}</span>}
                    </td>
                    {!isPhone && (
                      <td className="py-1.5 px-2">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {editLocked ? (
                            <NlButton
                              size="sm"
                              selected={selected}
                              title={`${OUTPUT_EDIT_LOCKED}. Shows its status.`}
                              aria-label={`Details of ${o.name}`}
                              onClick={(e) => showDetails(o, e.currentTarget)}
                            >
                              Details
                            </NlButton>
                          ) : (
                            <NlButton
                              size="sm"
                              selected={selected}
                              title={inActiveProd ? `Edit output (${TAMS_NEXT_ACTIVATION.toLowerCase()})` : 'Edit output'}
                              aria-label={`Edit ${o.name}`}
                              onClick={(e) => startEdit(o, e.currentTarget)}
                            >
                              Edit
                            </NlButton>
                          )}
                          <NlButton
                            size="sm"
                            variant="ghost"
                            disabled={inActiveProd}
                            title={inActiveProd ? 'Output is in an active production' : 'Delete output'}
                            aria-label={`Delete ${o.name}`}
                            onClick={() => { setDeleteError(null); setDeleteTargetId(o.id) }}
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

      {panelOpen && (
        <div className="sticky top-0 min-w-0 max-h-[calc(100dvh-10rem)] flex flex-col">
          {editTarget ? (
            <NlOutputEditPanel
              editor={editor}
              view={plainOutputStatus(editOutput ?? { id: editTarget.id }, productions)}
              stromHost={info?.stromHost}
              onClose={closeEdit}
              onOpenStorage={onOpenStorage}
            />
          ) : detailsOutput && (
            <NlOutputDetailsPanel
              output={detailsOutput}
              view={plainOutputStatus(detailsOutput, productions)}
              destination={outputDestination(detailsOutput, ctx)}
              viewer={detailsOutput.url ? dialInAddress(detailsOutput.url, detailsOutput.connect, info?.stromHost) : null}
              usedIn={joinNames(productionsUsingOutput(detailsOutput.id, productions).map((p) => p.name))}
              lockedReason={`${OUTPUT_EDIT_LOCKED}. Stop the production to change it.`}
              onClose={() => setDetailsId(null)}
            />
          )}
        </div>
      )}

      {deleteTarget && (
        <NlDeleteDialog
          name={deleteTarget.name}
          message={deleteUsedInMessage(productionsUsingOutput(deleteTarget.id, productions), 'output')}
          error={deleteError}
          onCancel={() => { setDeleteTargetId(null); setDeleteError(null) }}
          onDelete={() => { void handleDelete(deleteTarget.id) }}
        />
      )}

      <NewOutputDialog open={addOpen} onClose={() => setAddOpen(false)} onOpenStorage={onOpenStorage} />
    </div>
  )
}
