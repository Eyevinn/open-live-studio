import { useEffect, useRef, useState } from 'react'
import { NlButton, NlStatus, NlTextField } from '@/components/new-look'
import { cn } from '@/lib/cn'
import { deleteUsedInMessage, joinNames, productionsUsingGraphic } from '@/lib/usedIn'
import { useGraphicsStore } from '@/store/graphics.store'
import { useProductionsStore } from '@/store/productions.store'
import { isValidGraphicUrl } from '../GraphicsPanel'
import { timeSince } from '../SourcesPanel'
import { NlDeleteDialog } from './NlDeleteDialog'
import { ErrorText, Hint, NlSidePanel, SIDE_PANEL_SLOT, TABLE_FRAME, tabGridClass } from './NlSidePanel'

/**
 * The Graphics tab of the new-look Inputs and outputs page (OL-117c,
 * studio#348): a table with "Used in" and whether a live production uses the
 * graphic, and New and Edit in a side panel so the list stays visible. Every
 * field and action of Classic's Graphics tab: name and address (a web page or
 * a PNG, JPEG, GIF or WebP data address), create, edit and delete; a graphic
 * in a live production cannot be edited or deleted, as in Classic. `isPhone`
 * makes it read-only (ADR-001).
 */

export const GRAPHICS_DESCRIPTION = 'Overlays (DSK) that productions can put over the program.'
export const GRAPHIC_URL_ERROR = 'Must be a valid http/https URL or data URI'
export const GRAPHIC_LOCKED = 'Cannot change a graphic that a live production uses'

interface Draft {
  /** Null for a new graphic. */
  id: string | null
  name: string
  url: string
}

interface NlGraphicsTabProps {
  isPhone: boolean
}

export function NlGraphicsTab({ isPhone }: NlGraphicsTabProps) {
  const { graphics, isLoading, lastFetchedAt, addGraphic, updateGraphic, removeGraphic, fetchAll } = useGraphicsStore()
  const productions = useProductionsStore((s) => s.productions)
  const fetchProductions = useProductionsStore((s) => s.fetchAll)

  useEffect(() => {
    void fetchAll()
    const id = setInterval(() => void fetchAll(), 15000)
    return () => clearInterval(id)
  }, [fetchAll])

  // "Used in" and the live lock are worked out from the productions list, so keep it current here.
  useEffect(() => {
    void fetchProductions()
    const id = setInterval(() => void fetchProductions(), 15000)
    return () => clearInterval(id)
  }, [fetchProductions])

  const [draft, setDraft] = useState<Draft | null>(null)
  const [urlError, setUrlError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)

  // Graphics used by an active or activating production, as in Classic.
  const liveGraphicIds = new Set(
    productions
      .filter((p) => p.status === 'active' || p.status === 'activating')
      .flatMap((p) => p.graphicAssignments.map((g) => g.graphicId)),
  )

  // Phone tier: nothing that changes state opens (ADR-001), so an open panel closes.
  useEffect(() => {
    if (isPhone && draft) setDraft(null)
  }, [isPhone, draft])

  // A graphic that goes live while it is open cannot be saved any more.
  const draftLocked = !!draft?.id && liveGraphicIds.has(draft.id)

  function open(next: Draft, trigger: HTMLElement | null) {
    returnFocusRef.current = trigger
    setDraft(next)
    setUrlError(null)
    setSaveError(null)
  }

  function close() {
    setDraft(null)
    setUrlError(null)
    setSaveError(null)
    returnFocusRef.current?.focus()
    returnFocusRef.current = null
  }

  async function save() {
    if (!draft || saving || draftLocked) return
    const name = draft.name.trim()
    const url = draft.url.trim()
    if (!name || !url) return
    if (!isValidGraphicUrl(url)) { setUrlError(GRAPHIC_URL_ERROR); return }
    setSaving(true)
    setSaveError(null)
    try {
      if (draft.id) await updateGraphic(draft.id, { name, url })
      else await addGraphic({ name, url })
      close()
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save the graphic')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(id: string) {
    setDeleteError(null)
    try {
      await removeGraphic(id)
      if (draft?.id === id) close()
      setDeleteTargetId(null)
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete the graphic')
    }
  }

  const sorted = [...graphics].sort((a, b) => a.name.localeCompare(b.name))
  const deleteTarget = deleteTargetId ? graphics.find((g) => g.id === deleteTargetId) ?? null : null
  const panelOpen = !isPhone && !!draft

  return (
    <div className={tabGridClass(panelOpen)}>
      <div className="flex flex-col gap-3 min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          <p className="m-0 mr-auto text-[13px] text-[var(--nl-text-muted)]">{GRAPHICS_DESCRIPTION}</p>
          <span className="nl-mono text-[11px] text-[var(--nl-text-muted)]">
            {graphics.length} graphics · refreshed {timeSince(lastFetchedAt)}{isLoading ? ' · refreshing…' : ''}
          </span>
          {!isPhone && (
            <NlButton variant="primary" onClick={(e) => open({ id: null, name: '', url: '' }, e.currentTarget)}>New graphic</NlButton>
          )}
        </div>

        <div className={TABLE_FRAME}>
          <table className="w-full table-fixed border-collapse text-[13px]">
            <caption className="sr-only">Graphics</caption>
            <colgroup>
              <col className="w-[20%]" />
              <col className="w-[8%]" />
              <col />
              <col className="w-[18%]" />
              <col className="w-[13%]" />
              {!isPhone && <col className="w-[150px]" />}
            </colgroup>
            <thead>
              <tr className="text-left text-[11px] font-medium text-[var(--nl-text-muted)]">
                <th scope="col" className="py-2 px-2 font-medium">Name</th>
                <th scope="col" className="py-2 px-2 font-medium">Type</th>
                <th scope="col" className="py-2 px-2 font-medium">Address</th>
                <th scope="col" className="py-2 px-2 font-medium">Used in</th>
                <th scope="col" className="py-2 px-2 font-medium">Status</th>
                {!isPhone && <th scope="col" className="py-2 px-2 font-medium"><span className="sr-only">Actions</span></th>}
              </tr>
            </thead>
            <tbody>
              {graphics.length === 0 && (
                <tr>
                  <td colSpan={isPhone ? 5 : 6} className="py-4 px-2 text-[var(--nl-text-muted)]">
                    {isLoading ? 'Loading graphics…' : 'No graphics yet. Add one to use as a DSK overlay.'}
                  </td>
                </tr>
              )}
              {sorted.map((g) => {
                const live = liveGraphicIds.has(g.id)
                const usedIn = joinNames(productionsUsingGraphic(g.id, productions).map((p) => p.name))
                const selected = draft?.id === g.id
                return (
                  <tr
                    key={g.id}
                    data-testid={`graphic-row-${g.id}`}
                    className={cn('border-t border-[var(--nl-line)] align-top', selected && 'bg-[var(--nl-accent-tint)] shadow-[inset_3px_0_0_var(--nl-accent)]')}
                  >
                    <td className="py-2 px-2 min-w-0"><span className="block font-semibold truncate" title={g.name}>{g.name}</span></td>
                    <td className="py-2 px-2">
                      <span className="nl-mono inline-block rounded-[var(--nl-radius-control)] bg-[var(--nl-button)] px-1.5 py-0.5 text-[11px]">DSK</span>
                    </td>
                    <td className="py-2 px-2 min-w-0"><span className="block nl-mono text-[11px] truncate" title={g.url}>{g.url}</span></td>
                    <td className="py-2 px-2 min-w-0">
                      {usedIn
                        ? <span className="block truncate" title={usedIn} data-testid="used-in">{usedIn}</span>
                        : <span className="text-[var(--nl-text-muted)]" data-testid="used-in">Not used</span>}
                    </td>
                    <td className="py-2 px-2" data-testid="graphic-status">
                      <NlStatus state={live ? 'on' : 'off'} label={live ? 'Live' : 'Not live'} />
                    </td>
                    {!isPhone && (
                      <td className="py-1.5 px-2">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <NlButton
                            size="sm"
                            selected={selected}
                            disabled={live}
                            title={live ? GRAPHIC_LOCKED : 'Edit graphic'}
                            aria-label={`Edit ${g.name}`}
                            onClick={(e) => open({ id: g.id, name: g.name, url: g.url }, e.currentTarget)}
                          >
                            Edit
                          </NlButton>
                          <NlButton
                            size="sm"
                            variant="ghost"
                            disabled={live}
                            title={live ? GRAPHIC_LOCKED : 'Delete graphic'}
                            aria-label={`Delete ${g.name}`}
                            onClick={() => { setDeleteError(null); setDeleteTargetId(g.id) }}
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

      {panelOpen && draft && (
        <div className={SIDE_PANEL_SLOT}>
          <NlSidePanel
            title={draft.id ? `Edit ${draft.name.trim() || 'graphic'}` : 'New graphic'}
            subtitle={<>Type: <span className="nl-mono">DSK</span></>}
            onClose={close}
            testId="nl-graphic-panel"
          >
            <NlTextField
              label="Name"
              autoFocus
              value={draft.name}
              placeholder="Lower Third"
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
            <NlTextField
              label="URL"
              value={draft.url}
              placeholder="https://example.com/overlay"
              hint="A web page (http or https), or a PNG, JPEG, GIF or WebP data address."
              onChange={(e) => { setDraft({ ...draft, url: e.target.value }); setUrlError(null) }}
            />
            {urlError && <ErrorText>{urlError}</ErrorText>}
            {draftLocked && <Hint>{GRAPHIC_LOCKED}. Stop the production to change it.</Hint>}
            {saveError && <ErrorText>{saveError}</ErrorText>}
            <div className="flex justify-end gap-2 pt-1">
              <NlButton onClick={close}>Cancel</NlButton>
              <NlButton
                variant="primary"
                onClick={() => { void save() }}
                disabled={saving || draftLocked || !draft.name.trim() || !draft.url.trim()}
              >
                {saving ? 'Saving…' : 'Save'}
              </NlButton>
            </div>
          </NlSidePanel>
        </div>
      )}

      {deleteTarget && (
        <NlDeleteDialog
          name={deleteTarget.name}
          message={deleteUsedInMessage(productionsUsingGraphic(deleteTarget.id, productions), 'graphic')}
          error={deleteError}
          onCancel={() => { setDeleteTargetId(null); setDeleteError(null) }}
          onDelete={() => { void handleDelete(deleteTarget.id) }}
        />
      )}
    </div>
  )
}
