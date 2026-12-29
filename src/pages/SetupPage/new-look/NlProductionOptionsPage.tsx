import { useState, type ReactNode } from 'react'
import { NlButton, NlPanel, NlSelectField, NlSurface, NlTextField } from '@/components/new-look'
import { cn } from '@/lib/cn'
import type { Production } from '@/store/productions.store'
import { isRecordingOutput, RECORDING_SLOT_HELP } from '@/lib/recordingOutput'
import { isTamsOutput } from '@/lib/tamsOutput'
import { RECORD_LIVE_NOTE } from '@/lib/input-recording'
import type { ProductionConfig } from '@/lib/api'
import {
  DSK_SLOTS, GfxSlotRow, GuestSlotBadge, GuestSlotsField, LIVE_OPTIONS_FOOTER, MAX_INPUTS, MAX_OUTPUTS, MIN_INPUTS,
  MinInputsNote, OutputSlotRow, mixerInput, RecordingTag, SlotRow, SourceAssignmentBadge, TamsTag, VIRTUAL_OUTPUT_ID,
  guestSlotsAvailable, isGuestSlotAssignment, useNewProduction, useProductionOptions,
} from '../ProductionsPanel'
import { NlPropertyFields } from './NlPropertyFields'
import { NlRecordingGrid, type RecordingGridRow } from './NlRecordingGrid'
import { NewOutputAction, NewSourceAction, newOutputConflict, newOutputSlot, newSourceSlot } from './NlCreateFromOptions'
import { OPTIONS_SECTIONS, SECTION_PROPERTIES, type OptionsSectionId } from './productionOptionsSections'
import { UnsavedChangesDialog, useUnsavedChangesGuard } from './UnsavedChanges'
import { NlReadyCheck } from './NlReadyCheck'
import { NlSourceCheck } from './NlSourceCheck'
import { useReadyCheck } from './useReadyCheck'
import { multiviewLayoutWarnings } from '@/lib/activation-warnings'

/**
 * Production options in the new look (OL-116a, #327): a page with sections
 * instead of Classic's one long window. It uses the same state and saving as
 * Classic (`useProductionOptions`, `useNewProduction` in ProductionsPanel), so
 * both looks give the same saved production, and a production made in either
 * opens in the other.
 */

const AIR_TIME_HINT = 'The production shows as On air from this time.'
const EDIT_UNSAVED_MESSAGE = 'The settings under Picture quality, Audio, Picture in picture and Advanced are not saved yet.'
const NEW_UNSAVED_MESSAGE = 'This production has not been created yet. If you leave, what you entered is lost.'

/** Under a section's description while the production runs (#319 item 6). */
export const DEACTIVATE_TO_CHANGE = 'Deactivate to change.'
const SECTION_LOCK_NOTES: Partial<Record<OptionsSectionId, string>> = {
  sources: 'Deactivate to change the sources. Which recordings they go to can still be changed; the change applies from the next activation.',
  guests: 'Deactivate to change the guest places. Which recordings they go to can still be changed; the change applies from the next activation.',
}

function lockNote(section: OptionsSectionId) {
  return SECTION_LOCK_NOTES[section] ?? DEACTIVATE_TO_CHANGE
}

/** "Input 3" for `video_in_2`. */
function inputLabel(pad: string) {
  return `Input ${parseInt(/(\d+)$/.exec(pad)?.[1] ?? '0', 10) + 1}`
}

function errorText(err: unknown, fallback: string) {
  return err instanceof Error && err.message ? err.message : fallback
}

// ---------------------------------------------------------------------------
// Layout: header, menu of sections, the open section
// ---------------------------------------------------------------------------

interface LayoutProps {
  title: string
  onBack: () => void
  headerControls?: ReactNode
  primary: ReactNode
  banner?: ReactNode
  section: OptionsSectionId
  onSection: (id: OptionsSectionId) => void
  /** The production runs: each section says what it takes to change it. */
  locked?: boolean
  children: ReactNode
}

function OptionsLayout({ title, onBack, headerControls, primary, banner, section, onSection, locked, children }: LayoutProps) {
  const current = OPTIONS_SECTIONS.find((s) => s.id === section) ?? OPTIONS_SECTIONS[0]!
  return (
    <NlSurface className="flex flex-col gap-4 p-4 rounded-[var(--nl-radius-panel)] min-h-full">
      <header className="flex flex-wrap items-end gap-3">
        <NlButton onClick={onBack}>Back</NlButton>
        <div className="mr-auto min-w-0">
          <h1 className="m-0 text-lg font-semibold normal-case tracking-normal truncate">{title}</h1>
          <p className="m-0 text-xs text-[var(--nl-text-muted)]">Production options</p>
        </div>
        {headerControls}
        {primary}
      </header>
      {banner}
      <div className="grid grid-cols-[200px_minmax(0,1fr)] gap-4 items-start">
        <nav aria-label="Production options sections" className="flex flex-col gap-0.5">
          {OPTIONS_SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSection(s.id)}
              aria-current={s.id === section ? 'page' : undefined}
              className={cn(
                'text-left h-8 px-3 rounded-[var(--nl-radius-control)] text-[13px] cursor-pointer border-0 font-[family-name:var(--nl-font-sans)]',
                'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--nl-accent)]',
                s.id === section
                  ? 'bg-[var(--nl-accent-tint)] text-[var(--nl-text)] font-semibold shadow-[inset_3px_0_0_var(--nl-accent)]'
                  : 'bg-transparent text-[var(--nl-text-muted)] hover:bg-[var(--nl-button)] hover:text-[var(--nl-text)]',
              )}
            >
              {s.label}
            </button>
          ))}
        </nav>
        <NlPanel aria-labelledby={`nl-section-${current.id}`} className="gap-3 p-4">
          <div>
            <h3 id={`nl-section-${current.id}`} className="m-0 text-[15px] font-semibold normal-case tracking-normal">{current.label}</h3>
            <p className="m-0 mt-1 text-xs text-[var(--nl-text-muted)]">{current.description}</p>
            {locked && <p role="note" className="m-0 mt-1 text-xs font-medium text-[var(--nl-warning)]">{lockNote(current.id)}</p>}
          </div>
          {children}
        </NlPanel>
      </div>
    </NlSurface>
  )
}

function Muted({ children }: { children: ReactNode }) {
  return <span className="text-xs text-[var(--nl-text-muted)] italic">{children}</span>
}

function SavedSettingsSelect({ configs, value, onChange, disabled }: { configs: ProductionConfig[]; value: string; onChange: (id: string) => void; disabled?: boolean }) {
  return (
    <NlSelectField label="Load saved settings" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} className="w-52">
      <option value="">— choose —</option>
      {configs.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
    </NlSelectField>
  )
}

/** Outputs of a running production: recordings are outputs, listed by name with the streams (#319 req. 4). */
function OutputList({ outputIds, catalogue }: { outputIds: string[]; catalogue: ReturnType<typeof useProductionOptions>['catalogueOutputs'] }) {
  if (outputIds.length === 0) return <Muted>No outputs</Muted>
  return (
    <ul className="m-0 p-0 list-none flex flex-col gap-2">
      {outputIds.map((outputId) => {
        const out = catalogue.find((o) => o.id === outputId)
        const label = outputId === VIRTUAL_OUTPUT_ID ? 'WHEP Output' : (out?.name ?? outputId)
        return (
          <li key={outputId} className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              {isRecordingOutput(out) && <RecordingTag />}
              {isTamsOutput(out) && <TamsTag />}
              <span className="text-[13px]">{label}</span>
            </div>
            {isRecordingOutput(out) && <p className="m-0 text-[11px] text-[var(--nl-text-muted)]" role="note">{RECORDING_SLOT_HELP}</p>}
          </li>
        )
      })}
    </ul>
  )
}

// ---------------------------------------------------------------------------
// An existing production
// ---------------------------------------------------------------------------

interface OptionsPageProps {
  production: Production
  onClose: () => void
  /** Section to open first (the ready check, #328, links straight to one). */
  initialSection?: OptionsSectionId
}

export function NlProductionOptionsPage({ production, onClose, initialSection = 'general' }: OptionsPageProps) {
  const o = useProductionOptions(production)
  const [section, setSection] = useState<OptionsSectionId>(initialSection)
  const [saveError, setSaveError] = useState<string | null>(null)
  // Everything else is saved as it changes, as in Classic (the name when the
  // field is left). Only the configuration values wait for Done.
  const { question, requestLeave } = useUnsavedChangesGuard(o.valuesDirty, onClose, o.saveValues)

  async function handleDone() {
    setSaveError(null)
    try {
      await o.saveValues()
      onClose()
    } catch (err) {
      setSaveError(errorText(err, 'Could not save the settings.'))
    }
  }

  // "+ New source" / "+ New output" (#329): the created item goes in the first
  // empty row, or a new one, with the same writes as picking it there.
  async function addNewSource(source: { id: string }) {
    const i = newSourceSlot(o.assignments, o.slotCount, MAX_INPUTS - o.guestSlotCount)
    if (i === null) throw new Error('All inputs are in use.')
    if (i === o.slotCount) o.setSlotCount((c) => c + 1)
    await o.handleChange(i, source.id)
  }
  async function addNewOutput(output: { id: string }) {
    const i = newOutputSlot(o.outputList, MAX_OUTPUTS)
    if (i === null) throw new Error('The production has the most outputs it can have.')
    const conflict = newOutputConflict(o.outputList, i, output.id)
    if (conflict) throw new Error(conflict)
    await o.handleOutputChange(i, output.id)
  }

  const ro = o.isActive
  const readyItems = useReadyCheck(production)
  const slotAssignments = production.sources.filter((s) => !isGuestSlotAssignment(s))

  /** A grid row per source on an input, in input order: the stored ones while live, else the rows being edited. */
  function recordRows(): RecordingGridRow[] {
    const pads = ro
      ? slotAssignments.map((s) => [s.mixerInput, s.sourceId] as const)
      : Array.from({ length: o.slotCount }, (_, i) => [mixerInput(i), o.assignments[mixerInput(i)] ?? ''] as const)
    return pads.filter(([, sourceId]) => sourceId).map(([pad, sourceId]) => {
      const t = o.sourceTargets(pad, sourceId)
      return {
        ...t,
        key: `${pad}:${sourceId}`,
        label: <><span className="text-xs text-[var(--nl-text-muted)] mr-2">{inputLabel(pad)}</span>{t.name}</>,
      }
    })
  }

  function body() {
    switch (section) {
      case 'general':
        return ro ? (
          <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[13px]">
            <dt className="text-[var(--nl-text-muted)]">Name</dt><dd className="m-0">{production.name}</dd>
            <dt className="text-[var(--nl-text-muted)]">Air time</dt>
            <dd className="m-0">{production.airTime ? new Date(production.airTime).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }) : <Muted>Not set</Muted>}</dd>
          </dl>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <NlTextField label="Name" value={o.prodName} onChange={(e) => o.setProdName(e.target.value)} onBlur={() => void o.handleNameBlur()} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
            <NlTextField label="Air time (optional)" type="datetime-local" hint={AIR_TIME_HINT} value={o.airTimeLocal} onChange={(e) => void o.handleAirTimeChange(e.target.value)} />
          </div>
        )
      case 'sources':
        return (
          <div className="flex flex-col gap-3">
            {o.sourceMoveError && <p role="alert" className="m-0 text-xs text-[var(--nl-warning)]">{o.sourceMoveError}</p>}
            {ro ? (
              slotAssignments.length === 0 ? <Muted>No sources</Muted> : slotAssignments.map((s) => (
                <SourceAssignmentBadge key={s.mixerInput} assignment={s} />
              ))
            ) : (
              <>
                {Array.from({ length: o.slotCount }, (_, i) => (
                  <SlotRow key={i} index={i} currentSourceId={o.assignments[mixerInput(i)] ?? ''} excludeIds={o.guestSlotSources} canRemove={o.slotCount > MIN_INPUTS} removeDisabledReasonId={o.minInputsNoteId} onChange={(id) => void o.handleChange(i, id)} onRemove={() => void o.handleRemove(i)}>
                    <NlSourceCheck sourceId={o.assignments[mixerInput(i)] ?? ''} />
                  </SlotRow>
                ))}
                <MinInputsNote id={o.minInputsNoteId} slotCount={o.slotCount} />
                <div className="flex flex-wrap items-center gap-2">
                  {o.slotCount < MAX_INPUTS - o.guestSlotCount && (
                    <NlButton size="sm" onClick={() => o.setSlotCount((c) => c + 1)}>Add existing source</NlButton>
                  )}
                  <NewSourceAction productionName={production.name} full={newSourceSlot(o.assignments, o.slotCount, MAX_INPUTS - o.guestSlotCount) === null} onCreated={addNewSource} />
                </div>
              </>
            )}
            <NlRecordingGrid
              idPrefix={`nl-record-${production.id}`}
              columns={o.recordingColumns}
              program={o.programTargets()}
              rows={recordRows()}
              live={ro}
              onOpenOutputs={() => setSection('outputs')}
            />
          </div>
        )
      case 'guests':
        return ro ? (
          o.guestSlotCount === 0 ? <Muted>None</Muted> : (
            <div className="flex flex-col gap-2">
              {o.hasRecordTargets && <p role="note" className="m-0 text-xs text-[var(--nl-warning)]">{RECORD_LIVE_NOTE}</p>}
              {o.guestSlotSources.map((sourceId, i) => (
                <div key={i} className="flex flex-col gap-0.5">
                  <GuestSlotBadge slotIndex={i} sourceId={sourceId} />
                  {o.recordToggle(o.guestSlotPad(i), sourceId, `Guest slot ${i + 1}`)}
                </div>
              ))}
            </div>
          )
        ) : (
          <GuestSlotsField
            showHeading={false}
            slots={o.guestSlotSources}
            maxAvailable={o.guestSlotsMax}
            usedSourceIds={Object.values(o.assignments).filter(Boolean)}
            onCountChange={(n) => void o.handleGuestSlotChange(n)}
            onSourceChange={(i, sourceId) => void o.handleGuestSlotSourceChange(i, sourceId)}
            renderSlotExtra={(i) => o.recordToggle(o.guestSlotPad(i), o.guestSlotSources[i] ?? '', `Guest slot ${i + 1}`)}
          />
        )
      case 'graphics':
        return (
          <div className="flex flex-col gap-2">
            {DSK_SLOTS.map((dskInput, i) => {
              const graphicId = o.gfxAssignments[dskInput] ?? ''
              const label = `Graphics layer ${i + 1}`
              if (ro) {
                const graphic = o.graphics.find((g) => g.id === graphicId)
                return <div key={dskInput} className="text-[13px]">{label}: {graphic ? graphic.name : <Muted>None</Muted>}</div>
              }
              return <GfxSlotRow key={dskInput} dskInput={dskInput} label={label} currentGraphicId={graphicId} onChange={(id) => void o.handleGfxChange(dskInput, id)} />
            })}
          </div>
        )
      case 'outputs':
        return ro ? <OutputList outputIds={o.outputList} catalogue={o.catalogueOutputs} /> : (
          <div className="flex flex-col gap-2">
            {o.outputList.length === 0 && <Muted>No outputs</Muted>}
            {o.outputList.map((id, i) => (
              <OutputSlotRow key={i} value={id} slotIndex={i} usedIds={o.outputList} canRemove onChange={(newId) => o.handleOutputChange(i, newId)} onRemove={() => void o.handleOutputRemove(i)} />
            ))}
            <div className="flex flex-wrap items-center gap-2">
              {o.outputList.length < MAX_OUTPUTS && (
                <NlButton size="sm" onClick={() => o.setOutputList((prev) => [...prev, ''])}>Add existing output</NlButton>
              )}
              <NewOutputAction productionName={production.name} full={newOutputSlot(o.outputList, MAX_OUTPUTS) === null} onCreated={addNewOutput} />
            </div>
          </div>
        )
      default:
        return <NlPropertyFields groups={SECTION_PROPERTIES[section] ?? []} properties={o.tProps} values={o.configValues} onChange={o.cfgOnChange} warnings={{ multiview_layout: multiviewLayoutWarnings(production) }} />
    }
  }

  return (
    <>
      <OptionsLayout
        title={production.name}
        onBack={requestLeave}
        section={section}
        onSection={setSection}
        locked={ro}
        headerControls={o.savedConfigs.length > 0 && (
          <SavedSettingsSelect configs={o.savedConfigs} value={o.selectedConfigId} onChange={o.handleConfigLoad} disabled={ro} />
        )}
        primary={<NlButton variant="primary" onClick={() => void handleDone()}>Done</NlButton>}
        banner={(
          <>
            {readyItems && <NlReadyCheck items={readyItems} onGo={setSection} />}
            {ro && <p role="note" className="m-0 px-3 py-2 rounded-[var(--nl-radius-control)] text-xs bg-[var(--nl-warning)] text-[var(--nl-warning-ink)]">{LIVE_OPTIONS_FOOTER}</p>}
            {saveError && <p role="alert" className="m-0 text-xs text-[var(--nl-warning)]">{saveError}</p>}
          </>
        )}
      >
        {body()}
      </OptionsLayout>
      {question && <UnsavedChangesDialog choice={question} message={EDIT_UNSAVED_MESSAGE} />}
    </>
  )
}

// ---------------------------------------------------------------------------
// A new production
// ---------------------------------------------------------------------------

export const MISSING_NAME = 'Give the production a name first.'
export const MISSING_CONFIG_NAME = 'Name the saved settings, or untick Save these settings.'

interface NewPageProps {
  onClose: () => void
  onCreated: () => void
}

export function NlNewProductionPage({ onClose, onCreated }: NewPageProps) {
  const n = useNewProduction()
  const [section, setSection] = useState<OptionsSectionId>('general')
  const [createError, setCreateError] = useState<string | null>(null)
  const { question, requestLeave } = useUnsavedChangesGuard(n.dirty && !n.saving, onClose)

  async function handleCreate() {
    if (n.saving) return
    // Say what is missing instead of a silent, disabled button.
    if (!n.name.trim()) {
      setSection('general')
      setCreateError(MISSING_NAME)
      return
    }
    if (n.saveAsConfig && !n.configName.trim()) {
      setCreateError(MISSING_CONFIG_NAME)
      return
    }
    setCreateError(null)
    try {
      if (await n.create()) onCreated()
    } catch (err) {
      setCreateError(errorText(err, 'Could not create the production.'))
    }
  }

  // "+ New source" / "+ New output" (#329): as for an existing production, but
  // only in the form; Create writes them with everything else.
  function addNewSource(source: { id: string }) {
    const i = newSourceSlot(n.assignments, n.slotCount, MAX_INPUTS - n.guestSlotCount)
    if (i === null) throw new Error('All inputs are in use.')
    if (i === n.slotCount) n.setSlotCount((c) => c + 1)
    n.setAssignment(i, source.id)
  }
  function addNewOutput(output: { id: string }) {
    const i = newOutputSlot(n.outputList, MAX_OUTPUTS)
    if (i === null) throw new Error('The production has the most outputs it can have.')
    const conflict = newOutputConflict(n.outputList, i, output.id)
    if (conflict) throw new Error(conflict)
    if (i === n.outputList.length) n.addOutput()
    n.setOutput(i, output.id)
  }

  function body() {
    switch (section) {
      case 'general':
        return (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <NlTextField label="Name" autoFocus placeholder="Evening News — May 1" value={n.name} onChange={(e) => n.setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void handleCreate() }} />
            <NlTextField label="Air time (optional)" type="datetime-local" hint={AIR_TIME_HINT} value={n.airTimeLocal} onChange={(e) => n.setAirTimeLocal(e.target.value)} />
          </div>
        )
      case 'sources':
        return n.sources.length === 0 ? (
          <div className="flex flex-col gap-3">
            <Muted>No sources available.</Muted>
            <div className="flex flex-wrap items-center gap-2">
              <NewSourceAction productionName={n.name} onCreated={addNewSource} />
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {Array.from({ length: n.slotCount }, (_, i) => (
              <SlotRow key={i} index={i} currentSourceId={n.assignments[mixerInput(i)] ?? ''} excludeIds={n.guestSlotSources} canRemove={n.slotCount > MIN_INPUTS} removeDisabledReasonId={n.minInputsNoteId} onChange={(id) => n.setAssignment(i, id)} onRemove={() => n.removeSlot(i)}>
                <NlSourceCheck sourceId={n.assignments[mixerInput(i)] ?? ''} />
              </SlotRow>
            ))}
            <MinInputsNote id={n.minInputsNoteId} slotCount={n.slotCount} />
            <div className="flex flex-wrap items-center gap-2">
              {n.slotCount < MAX_INPUTS - n.guestSlotCount && (
                <NlButton size="sm" onClick={() => n.setSlotCount((c) => c + 1)}>Add existing source</NlButton>
              )}
              <NewSourceAction productionName={n.name} full={newSourceSlot(n.assignments, n.slotCount, MAX_INPUTS - n.guestSlotCount) === null} onCreated={addNewSource} />
            </div>
          </div>
        )
      case 'guests':
        return (
          <GuestSlotsField
            showHeading={false}
            slots={n.guestSlotSources}
            maxAvailable={guestSlotsAvailable(n.slotCount)}
            usedSourceIds={Object.values(n.assignments).filter(Boolean)}
            onCountChange={n.setGuestSlotCount}
            onSourceChange={n.setGuestSlotSource}
          />
        )
      case 'graphics':
        return (
          <div className="flex flex-col gap-2">
            {DSK_SLOTS.map((dskInput, i) => (
              <GfxSlotRow key={dskInput} dskInput={dskInput} label={`Graphics layer ${i + 1}`} currentGraphicId={n.gfxAssignments[dskInput] ?? ''} onChange={(id) => n.setGraphic(dskInput, id)} />
            ))}
          </div>
        )
      case 'outputs':
        return (
          <div className="flex flex-col gap-2">
            {n.outputList.length === 0 && <Muted>No outputs</Muted>}
            {n.outputList.map((id, i) => (
              <OutputSlotRow key={i} value={id} slotIndex={i} usedIds={n.outputList} canRemove onChange={(newId) => n.setOutput(i, newId)} onRemove={() => n.removeOutput(i)} />
            ))}
            <div className="flex flex-wrap items-center gap-2">
              <NlButton size="sm" onClick={n.addOutput}>Add existing output</NlButton>
              <NewOutputAction productionName={n.name} full={newOutputSlot(n.outputList, MAX_OUTPUTS) === null} onCreated={addNewOutput} />
            </div>
          </div>
        )
      default:
        return <NlPropertyFields groups={SECTION_PROPERTIES[section] ?? []} properties={n.tProps} values={n.configValues} onChange={n.handlePropertyChange} />
    }
  }

  return (
    <>
      <OptionsLayout
        title="New production"
        onBack={requestLeave}
        section={section}
        onSection={setSection}
        headerControls={n.hasProperties && (
          <>
            <SavedSettingsSelect configs={n.savedConfigs} value={n.selectedConfigId} onChange={n.handleConfigSelect} />
            <label className="flex items-center gap-1.5 h-8 cursor-pointer select-none text-xs">
              <input type="checkbox" checked={n.saveAsConfig} onChange={(e) => n.setSaveAsConfig(e.target.checked)} className="accent-[var(--nl-accent)]" />
              Save these settings
            </label>
            {n.saveAsConfig && (
              <NlTextField label="Name of the saved settings" placeholder="HD Standard" value={n.configName} onChange={(e) => n.setConfigName(e.target.value)} className="w-52" />
            )}
          </>
        )}
        primary={<NlButton variant="primary" onClick={() => void handleCreate()} disabled={n.saving}>{n.saving ? 'Creating…' : 'Create'}</NlButton>}
        banner={createError && <p role="alert" className="m-0 text-xs text-[var(--nl-warning)]">{createError}</p>}
      >
        {body()}
      </OptionsLayout>
      {question && <UnsavedChangesDialog choice={question} message={NEW_UNSAVED_MESSAGE} />}
    </>
  )
}
