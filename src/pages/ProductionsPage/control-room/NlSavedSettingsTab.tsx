import { useEffect, useRef, useState } from 'react'
import { NlButton, NlTextField } from '@/components/new-look'
import { cn } from '@/lib/cn'
import { productionConfigsApi, type ProductionConfig } from '@/lib/api'
import { PRODUCTION_PROPERTIES } from '@/lib/production-schema'
import { defaultSettingValues, savedSettingsSummary, type SettingValue } from '@/lib/savedSettings'
import { NlDeleteDialog } from '@/pages/SetupPage/new-look/NlDeleteDialog'
import { NlPropertyFields } from '@/pages/SetupPage/new-look/NlPropertyFields'
import { ErrorText, NlSidePanel, SIDE_PANEL_SLOT, TABLE_FRAME, tabGridClass } from '@/pages/SetupPage/new-look/NlSidePanel'
import { OPTIONS_SECTIONS, SECTION_PROPERTIES, type PropertyGroup } from '@/pages/SetupPage/new-look/productionOptionsSections'

/**
 * Saved settings in the new-look control room (OL-117d, studio#349): Classic's
 * Configs tab (ConfigsPanel) with the table and side-panel pattern of the
 * Inputs and outputs page. The same requests as Classic
 * (`/api/v1/production-configs`) and the same values, so saved settings made
 * in one look are the same in the other and in "Load saved settings" of
 * Production options. `isPhone` makes it read-only (ADR-001).
 */

export const SAVED_SETTINGS_LABEL = 'Saved settings'
export const SAVED_SETTINGS_DESCRIPTION = 'Picture, audio and other settings that a new production or Production options can start from.'
export const SAVED_SETTINGS_EMPTY = 'No saved settings yet.'

/**
 * Every value Classic's config form shows, under the headings of the new-look
 * Production options sections (Multiviewer tiles included, which only the new
 * look has a control for).
 */
export const SAVED_SETTINGS_GROUPS: readonly PropertyGroup[] = OPTIONS_SECTIONS.flatMap((section) =>
  (SECTION_PROPERTIES[section.id] ?? []).map((group) => ({ heading: group.heading ?? section.label, ids: group.ids })),
)

interface Draft {
  /** Null for new saved settings. */
  id: string | null
  name: string
  values: Record<string, SettingValue>
}

const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback)

export function NlSavedSettingsTab({ isPhone }: { isPhone: boolean }) {
  const [configs, setConfigs] = useState<ProductionConfig[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    let cancelled = false
    setIsLoading(true)
    productionConfigsApi.list()
      .then((data) => { if (!cancelled) { setConfigs(data); setLoadError(null) } })
      .catch((err: unknown) => { if (!cancelled) setLoadError(errorText(err, 'Could not load the saved settings')) })
      .finally(() => { if (!cancelled) setIsLoading(false) })
    return () => { cancelled = true }
  }, [])

  // Phone tier: nothing that changes state opens (ADR-001), so an open panel closes.
  useEffect(() => {
    if (isPhone && draft) setDraft(null)
  }, [isPhone, draft])

  function open(next: Draft, trigger: HTMLElement | null) {
    returnFocusRef.current = trigger
    setDraft(next)
    setSaveError(null)
  }

  function close() {
    setDraft(null)
    setSaveError(null)
    returnFocusRef.current?.focus()
    returnFocusRef.current = null
  }

  async function save() {
    if (!draft || saving) return
    const name = draft.name.trim()
    if (!name) return
    setSaving(true)
    setSaveError(null)
    try {
      if (draft.id) {
        const updated = await productionConfigsApi.update(draft.id, { name, values: draft.values })
        setConfigs((prev) => prev.map((c) => (c._id === updated._id ? updated : c)))
      } else {
        const created = await productionConfigsApi.create({ name, values: draft.values })
        setConfigs((prev) => [...prev, created])
      }
      close()
    } catch (err) {
      setSaveError(errorText(err, 'Could not save the settings'))
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(id: string) {
    setDeleteError(null)
    try {
      await productionConfigsApi.remove(id)
      setConfigs((prev) => prev.filter((c) => c._id !== id))
      if (draft?.id === id) close()
      setDeleteTargetId(null)
    } catch (err) {
      setDeleteError(errorText(err, 'Could not delete the settings'))
    }
  }

  const sorted = [...configs].sort((a, b) => a.name.localeCompare(b.name))
  const deleteTarget = deleteTargetId ? configs.find((c) => c._id === deleteTargetId) ?? null : null
  const panelOpen = !isPhone && !!draft

  return (
    <div className={tabGridClass(panelOpen)}>
      <div className="flex flex-col gap-3 min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          <p className="m-0 mr-auto text-[13px] text-[var(--nl-text-muted)]">{SAVED_SETTINGS_DESCRIPTION}</p>
          {isLoading && <span className="text-[11px] text-[var(--nl-text-muted)]">Loading…</span>}
          {!isPhone && (
            <NlButton variant="primary" onClick={(e) => open({ id: null, name: '', values: defaultSettingValues() }, e.currentTarget)}>
              New saved settings
            </NlButton>
          )}
        </div>

        {loadError && <ErrorText>{loadError}</ErrorText>}

        <div className={TABLE_FRAME}>
          <table className="w-full table-fixed border-collapse text-[13px]">
            <caption className="sr-only">{SAVED_SETTINGS_LABEL}</caption>
            <colgroup>
              <col className="w-[35%]" />
              <col />
              {!isPhone && <col className="w-[150px]" />}
            </colgroup>
            <thead>
              <tr className="text-left text-[11px] font-medium text-[var(--nl-text-muted)]">
                <th scope="col" className="py-2 px-2 font-medium">Name</th>
                <th scope="col" className="py-2 px-2 font-medium">Settings</th>
                {!isPhone && <th scope="col" className="py-2 px-2 font-medium"><span className="sr-only">Actions</span></th>}
              </tr>
            </thead>
            <tbody>
              {configs.length === 0 && (
                <tr>
                  <td colSpan={isPhone ? 2 : 3} className="py-4 px-2 text-[var(--nl-text-muted)]">
                    {isLoading ? 'Loading saved settings…' : SAVED_SETTINGS_EMPTY}
                  </td>
                </tr>
              )}
              {sorted.map((cfg) => {
                const selected = draft?.id === cfg._id
                const summary = savedSettingsSummary(cfg.values)
                return (
                  <tr
                    key={cfg._id}
                    data-testid={`saved-settings-row-${cfg._id}`}
                    className={cn('border-t border-[var(--nl-line)] align-top', selected && 'bg-[var(--nl-accent-tint)] shadow-[inset_3px_0_0_var(--nl-accent)]')}
                  >
                    <td className="py-2 px-2 min-w-0"><span className="block font-semibold truncate" title={cfg.name}>{cfg.name}</span></td>
                    <td className="py-2 px-2 min-w-0"><span className="block nl-mono text-[11px] truncate" title={summary}>{summary}</span></td>
                    {!isPhone && (
                      <td className="py-1.5 px-2">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <NlButton
                            size="sm"
                            selected={selected}
                            aria-label={`Edit ${cfg.name}`}
                            onClick={(e) => open({ id: cfg._id, name: cfg.name, values: { ...cfg.values } }, e.currentTarget)}
                          >
                            Edit
                          </NlButton>
                          <NlButton
                            size="sm"
                            variant="ghost"
                            aria-label={`Delete ${cfg.name}`}
                            onClick={() => { setDeleteError(null); setDeleteTargetId(cfg._id) }}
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
            title={draft.id ? `Edit ${draft.name.trim() || 'saved settings'}` : 'New saved settings'}
            subtitle="Productions that started from these settings keep their own copy."
            onClose={close}
            testId="nl-saved-settings-panel"
          >
            <NlTextField
              label="Name"
              autoFocus
              value={draft.name}
              placeholder="HD Standard"
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter') void save() }}
            />
            <NlPropertyFields
              groups={SAVED_SETTINGS_GROUPS}
              properties={PRODUCTION_PROPERTIES}
              values={draft.values}
              onChange={(id, value) => setDraft({ ...draft, values: { ...draft.values, [id]: value } })}
            />
            {saveError && <ErrorText>{saveError}</ErrorText>}
            <div className="flex justify-end gap-2 pt-1">
              <NlButton onClick={close}>Cancel</NlButton>
              <NlButton variant="primary" onClick={() => { void save() }} disabled={saving || !draft.name.trim()}>
                {saving ? 'Saving…' : 'Save'}
              </NlButton>
            </div>
          </NlSidePanel>
        </div>
      )}

      {deleteTarget && (
        <NlDeleteDialog
          name={deleteTarget.name}
          message="Productions that started from these settings keep their own copy."
          error={deleteError}
          onCancel={() => { setDeleteTargetId(null); setDeleteError(null) }}
          onDelete={() => { void handleDelete(deleteTarget._id) }}
        />
      )}
    </div>
  )
}
