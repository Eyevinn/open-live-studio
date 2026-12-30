import { useState, useEffect, useId, type ReactNode } from 'react'
import { getProgramMode } from '@/store/programClock.store'
import { Link, useNavigate } from 'react-router'
import { ACTIVATION_POLL_TIMEOUT_MS, ActivationFailedError, useProductionsStore, type Production } from '@/store/productions.store'
import { useProductionStore } from '@/store/production.store'
import { useSourcesStore } from '@/store/sources.store'
import { useGraphicsStore } from '@/store/graphics.store'
import { useOutputsStore } from '@/store/outputs.store'
import { ApiError, productionsApi, productionConfigsApi, serverInfoApi } from '@/lib/api'
import type { ApiOutput, OutputFeeds, ProductionConfig, ProductionGraphicAssignment } from '@/lib/api'
import { PRODUCTION_PROPERTIES, type TemplateProperty } from '@/lib/production-schema'
import { Button } from '@/components/ui/Button'
import { InlineCopyButton } from '@/components/ui/InlineCopyButton'
import { dialInAddress, srtDirection, stripPassphrase } from '@/lib/srt'
import { isReturnOnlySlot } from '@/lib/guest-slots'
import { StatusDot } from '@/components/ui/StatusDot'
import { Modal } from '@/components/ui/Modal'
import { Tooltip } from '@/components/ui/Tooltip'
import { selectCls, inputCls, InfoTip, ConfigFieldGroup } from '@/components/ui/ProductionConfigFields'
import { useIsPhone } from '@/hooks/usePhoneLayout'
import { refreshServerInfo, useServerInfo } from '@/hooks/useServerInfo'
import { ONE_RECORDING_PER_PRODUCTION, RECORDING_SLOT_HELP, isRecordingOutput, recordingSlotConflict, recordsProgram } from '@/lib/recordingOutput'
import {
  RECORD_LIVE_NOTE, RECORD_NO_OUTPUT_WARNING, RECORD_UNSUPPORTED_SOURCE, isRecordableSource, recordingOutputMissing,
  publishedS3Cap, s3CapFromRefusal, s3CapNote, sourceRecordErrorMessage,
} from '@/lib/input-recording'
import { CaptureFlowIndicator, RecordingNowMark, RecordTargets, type RecordTarget } from './RecordTargets'
import { useTamsStatus } from '@/hooks/useTamsStatus'
import { useTamsDefaults } from '@/hooks/useTamsDefaults'
import {
  ONE_TAMS_PER_PRODUCTION, TAMS_LOWEST_INPUT_NOTE, TAMS_OUTPUT_LABEL, assignErrorMessage, feedSourceCapped, flowForFeed, isTamsOutput,
  maxInputsNote, tamsFeedsOf, tamsSlotConflict, toggleFeedSource, type FeedKey,
} from '@/lib/tamsOutput'
import { SaveProductionDialog } from './SaveConfigDialog'
import { RestoreConfigDialog } from './RestoreConfigDialog'
import { editLink, missingSecretsMessage, productionMissingSecrets, secretLabel } from '@/lib/configImport'
import { usePendingSecretsStore } from '@/store/pendingSecrets.store'
import { useStorageStore } from '@/store/storage.store'
import { useIntercomConnectionStore } from '@/store/intercomConnection.store'
import { ByLook } from '@/components/look/ByLook'
import { useLook } from '@/store/look.store'
import { NlButton, NlDialog } from '@/components/new-look'
import { cn } from '@/lib/cn'
import { NlNewProductionPage, NlProductionOptionsPage } from './new-look/NlProductionOptionsPage'
import type { OptionsSectionId } from './new-look/productionOptionsSections'
import { NlControlRoom } from '@/pages/ProductionsPage/control-room/NlControlRoom'
import { useOnControlRoomList } from '@/lib/controlRoomList'
import { assignmentsByPad, compactSources, compactTargets, shiftAssignments, sourceMoveErrorMessage, syncRemoveShift, type SourceMoveOps } from '@/lib/source-moves'

// ---------------------------------------------------------------------------
// Stream type labels — used for grouping source dropdowns
// ---------------------------------------------------------------------------

const STREAM_TYPE_LABELS = {
  srt: 'MPEG-TS/SRT',
  efp: 'EFP/SRT',
  whip: 'WHIP',
  html: 'HTML',
  test1: 'Pinwheel',
  test2: 'Colors',
} as const

// ---------------------------------------------------------------------------
// Shared select style
// ---------------------------------------------------------------------------

export const MAX_INPUTS = 16
export const MAX_OUTPUTS = 8
export const MIN_INPUTS = 2
/** Why an input's ✕ is disabled at MIN_INPUTS rows (OL-98, studio#292). The
 * mixer always has at least two inputs (Strom's minimum), so a row can only be
 * emptied, not removed. */
export const MIN_INPUTS_NOTE = 'A production needs at least two inputs. To empty one, choose "— unassigned —".'
// Guest slots (open-live#381, studio#163): reserved return-feed mixer inputs a
// guest invite can target. Capped at 4 to mirror the PiP-slots pattern
// (`num_pips`) rather than exposing the full MAX_INPUTS range.
const MAX_GUEST_SLOTS = 4

export function mixerInput(index: number) { return `video_in_${index}` }

/**
 * Guest slots are allocated from the TOP of the mixer-input range downward
 * (video_in_15, video_in_14, …), keeping them out of the way of the
 * contiguous 0-based range the regular Sources section manages — so growing
 * the guest-slot count never collides with a source's compacted pad index,
 * and vice versa (the two ranges are capped so they cannot overlap; see
 * `guestSlotsAvailable`).
 */
function guestSlotMixerInput(slotIndex: number) { return mixerInput(MAX_INPUTS - 1 - slotIndex) }

/** How many guest slots the mixer-input space has room for given the current
 * (non-guest) source count. */
export function guestSlotsAvailable(sourceSlotCount: number) {
  return Math.max(0, Math.min(MAX_GUEST_SLOTS, MAX_INPUTS - sourceSlotCount))
}

/** A source assignment IS a guest slot (open-live#381 item 1) exactly when it
 * carries `returnFeed` — the same test the backend uses. Kept out of the
 * regular Sources section (which manages contiguous 0-based mixer inputs) so
 * the two do not fight over pad indices. */
export function isGuestSlotAssignment(s: { returnFeed?: unknown }): boolean { return !!s.returnFeed }

/** Default guest-slot source: the guest publishes camera and mic from the
 * browser over WHIP. */
const GUEST_SLOT_WHIP = 'Whip'

/** Catalogue stream types a guest slot can take instead of WHIP: an encoder
 * (Larix/Moblin on a phone, an aid-station camera) that carries the guest's
 * picture and voice itself. The invite then grants the return only. */
const RETURN_ONLY_STREAM_TYPES = ['srt', 'efp'] as const

/** Guest-slot assignments in "Slot 1, Slot 2, …" order (Slot 1 is the highest
 * mixer input, matching `guestSlotMixerInput` and the Guests panel). */
function guestSlotAssignments<T extends { mixerInput: string; returnFeed?: unknown }>(sources: T[]): T[] {
  const index = (mi: string) => parseInt(/(\d+)$/.exec(mi)?.[1] ?? '0', 10)
  return sources.filter(isGuestSlotAssignment).sort((a, b) => index(b.mixerInput) - index(a.mixerInput))
}

// ---------------------------------------------------------------------------
// New-look parts of the production rows (OL-137 part 2, studio#404). Classic's
// markup below stays as it was; each row branches on `useLook() === 'new'`.
// ---------------------------------------------------------------------------

/** A row's select in the new look: the same control as `NlSelectField`, without its visible label. */
const NL_SELECT_CLS = cn(
  'w-full h-8 px-2 rounded-[var(--nl-radius-control)] border-0 bg-[var(--nl-field)] text-[var(--nl-text)] text-xs cursor-pointer',
  'font-[family-name:var(--nl-font-sans)] normal-case tracking-normal',
  'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--nl-accent)]',
  'disabled:opacity-50 disabled:cursor-not-allowed',
)
/** A select whose value is a problem (a missing source): the warning colour, not red (#310). */
const NL_SELECT_WARNING_CLS = 'text-[var(--nl-warning)] shadow-[inset_0_0_0_1.5px_var(--nl-warning)]'
const NL_NOTE_CLS = 'm-0 text-[11px] text-[var(--nl-text-muted)]'

/** Icon beside a problem; the text next to it says what is wrong. */
function NlWarningMark() {
  return <span aria-hidden="true" className="text-[var(--nl-warning)] text-xs leading-none shrink-0">⚠</span>
}

/** A row's ✕ in the new look: same label, title and rules as Classic's, no red on hover. */
function NlRemoveButton(props: { onClick: () => void; disabled: boolean; title: string; 'aria-label': string; 'aria-describedby'?: string }) {
  return (
    <NlButton variant="ghost" size="sm" className="w-7 px-0 shrink-0" {...props}>
      <span aria-hidden="true">✕</span>
    </NlButton>
  )
}

/** A problem the row refuses, in the warning colour with an icon (#310). */
function NlRowWarning({ children }: { children: ReactNode }) {
  return (
    <p className="m-0 flex items-start gap-1 text-[11px] text-[var(--nl-warning)]" role="alert">
      <NlWarningMark />
      <span>{children}</span>
    </p>
  )
}

// ---------------------------------------------------------------------------
// Source slot row — one input
// ---------------------------------------------------------------------------

interface SlotRowProps {
  index: number
  currentSourceId: string
  /** Catalogue sources a guest slot already uses; hidden here so one encoder
   * does not feed two mixer inputs (program-minus would close only one). */
  excludeIds?: string[]
  canRemove: boolean
  /** Id of the visible line that says why the row cannot be removed
   * (MinInputsNote); used as the disabled ✕ button's accessible description. */
  removeDisabledReasonId?: string
  onChange: (sourceId: string) => void
  onRemove: () => void
  /** Shown under the row, e.g. the Record toggle (studio#233). */
  children?: ReactNode
}

export function SlotRow({ index, currentSourceId, excludeIds = [], canRemove, removeDisabledReasonId, onChange, onRemove, children }: SlotRowProps) {
  const sources = useSourcesStore((s) => s.sources)
  const look = useLook()
  // The assigned source no longer exists (studio#260): show its id as the
  // flagged current value instead of a blank select, so it can be removed.
  const missing = !!currentSourceId && !sources.some((s) => s.id === currentSourceId) && !(currentSourceId in VIRTUAL_SOURCE_NAMES)
  const options = <SourceOptions sources={sources} currentSourceId={currentSourceId} excludeIds={excludeIds} missing={missing} />
  if (look === 'new') {
    return (
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          {missing && <NlWarningMark />}
          <select
            value={currentSourceId}
            onChange={(e) => onChange(e.target.value)}
            aria-label={`Input ${index + 1} source`}
            aria-invalid={missing || undefined}
            className={cn(NL_SELECT_CLS, 'flex-1', missing && NL_SELECT_WARNING_CLS)}
          >
            {options}
          </select>
          <NlRemoveButton
            onClick={onRemove}
            disabled={!canRemove}
            title={canRemove ? 'Remove input' : MIN_INPUTS_NOTE}
            aria-label={`Remove input ${index + 1}`}
            aria-describedby={canRemove ? undefined : removeDisabledReasonId}
          />
        </div>
        {children}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <select
          value={currentSourceId}
          onChange={(e) => onChange(e.target.value)}
          aria-label={`Input ${index + 1} source`}
          aria-invalid={missing || undefined}
          className={`${selectCls} flex-1${missing ? ' border-red-500 text-red-400' : ''}`}
        >
          {options}
        </select>
        <button
          type="button"
          onClick={onRemove}
          disabled={!canRemove}
          className="text-[--color-text-muted] hover:text-red-400 disabled:opacity-20 disabled:cursor-not-allowed text-sm px-1 transition-colors"
          title={canRemove ? 'Remove input' : MIN_INPUTS_NOTE}
          aria-label={`Remove input ${index + 1}`}
          aria-describedby={canRemove ? undefined : removeDisabledReasonId}
        >
          ✕
        </button>
      </div>
      {children}
    </div>
  )
}

/** The options of an input's source select; the same in both looks. */
function SourceOptions({ sources, currentSourceId, excludeIds, missing }: {
  sources: ReturnType<typeof useSourcesStore.getState>['sources']
  currentSourceId: string
  excludeIds: string[]
  missing: boolean
}) {
  return (
    <>
      <option value="">— unassigned —</option>
      {missing && <option value={currentSourceId}>{missingSourceLabel(currentSourceId)}</option>}
      {Object.entries(
        sources.filter((s) => s.id === currentSourceId || !excludeIds.includes(s.id)).sort((a, b) => a.name.localeCompare(b.name)).reduce<Record<string, typeof sources>>((acc, s) => {
          ;(acc[s.streamType] ??= []).push(s)
          return acc
        }, {}),
      )
        .sort(([a], [b]) => {
          const ORDER = ['srt', 'efp', 'html', 'whip']
          const ai = ORDER.indexOf(a), bi = ORDER.indexOf(b)
          if (ai !== -1 && bi !== -1) return ai - bi
          if (ai !== -1) return -1
          if (bi !== -1) return 1
          return a.localeCompare(b)
        })
        .map(([type, group]) => (
          <optgroup key={type} label={STREAM_TYPE_LABELS[type as keyof typeof STREAM_TYPE_LABELS] ?? type.toUpperCase()}>
            {group.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </optgroup>
        ))}
      <optgroup label="WebRTC">
        <option value="Whip">WHIP Input</option>
      </optgroup>
      <optgroup label="Virtual Sources">
        <option value="__test1__">Pinwheel</option>
        <option value="__test2__">Colors</option>
      </optgroup>
    </>
  )
}

/** Visible (not hover-only) reason the inputs' ✕ buttons are disabled; shown
 * under the input list in both production modals while at MIN_INPUTS rows. */
export function MinInputsNote({ id, slotCount }: { id: string; slotCount: number }) {
  if (slotCount > MIN_INPUTS) return null
  return <p id={id} className="text-xs text-[--color-text-muted]">{MIN_INPUTS_NOTE}</p>
}

// ---------------------------------------------------------------------------
// DSK graphic slot row
// ---------------------------------------------------------------------------

export const DSK_SLOTS = ['dsk_in_0', 'dsk_in_1'] as const

interface GfxSlotRowProps {
  dskInput: string
  currentGraphicId: string
  onChange: (graphicId: string) => void
  /** Accessible name of the select (the new look labels each layer, OL-116a). */
  label?: string
}

export function GfxSlotRow({ dskInput: _dskInput, currentGraphicId, onChange, label }: GfxSlotRowProps) {
  const graphics = useGraphicsStore((s) => s.graphics)
  const look = useLook()
  const options = (
    <>
      <option value="">— none —</option>
      {[...graphics].sort((a, b) => a.name.localeCompare(b.name)).map((g) => (
        <option key={g.id} value={g.id}>{g.name}</option>
      ))}
    </>
  )
  return (
    <div className="flex items-center gap-2">
      <select value={currentGraphicId} onChange={(e) => onChange(e.target.value)} className={look === 'new' ? cn(NL_SELECT_CLS, 'flex-1') : `${selectCls} flex-1`} aria-label={label}>
        {options}
      </select>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Guest slots field (open-live#381, studio#163)
// ---------------------------------------------------------------------------

interface GuestSlotsFieldProps {
  /** Source id per slot, Slot 1 first. Its length is the slot count. */
  slots: string[]
  /** Upper bound offered in the select — room left in the mixer-input space
   * after the current (non-guest) source count. */
  maxAvailable: number
  /** Catalogue source ids on ordinary inputs; not offered to a guest slot. */
  usedSourceIds: string[]
  onCountChange: (count: number) => void
  onSourceChange: (slotIndex: number, sourceId: string) => void
  /** Rendered under each slot, e.g. the Record toggle (studio#233). */
  renderSlotExtra?: (slotIndex: number) => ReactNode
  /** Classic's "Guest Slots" heading; the new look has its own (OL-116a). */
  showHeading?: boolean
}

const GUEST_SLOTS_HELP = "Reserved return-feed mixer inputs for guest calling. Invite a guest into a slot from the Guests panel once the production is active. A WHIP slot takes the guest's camera and mic from the browser. An SRT/EFP slot takes them from that encoder (a phone on cellular, say); the invite then plays the return only. Either way the guest hears a mix-minus (or full program) return."

export function GuestSlotsField({ slots, maxAvailable, usedSourceIds, onCountChange, onSourceChange, renderSlotExtra, showHeading = true }: GuestSlotsFieldProps) {
  const sources = useSourcesStore((s) => s.sources)
  const nl = useLook() === 'new'
  return (
    <div className="flex flex-col gap-2">
      {showHeading && (nl ? (
        // The new look shows help as a hint, not a hover-only "i" (as NlPropertyFields does, #383).
        <div className="flex flex-col gap-0.5">
          <span className="text-xs font-medium text-[var(--nl-text-muted)]">Guest slots</span>
          <p className={NL_NOTE_CLS}>{GUEST_SLOTS_HELP}</p>
        </div>
      ) : (
        <div className="flex items-center gap-1">
          <span className="text-xs uppercase tracking-wider text-orange-500">Guest Slots</span>
          <InfoTip text={GUEST_SLOTS_HELP} />
        </div>
      ))}
      <select
        value={Math.min(slots.length, maxAvailable)}
        onChange={(e) => onCountChange(parseInt(e.target.value, 10))}
        className={nl ? NL_SELECT_CLS : selectCls}
        aria-label="Guest slots"
      >
        {Array.from({ length: maxAvailable + 1 }, (_, n) => n).map((n) => (
          <option key={n} value={n}>{n === 0 ? 'None' : n}</option>
        ))}
      </select>
      {slots.slice(0, maxAvailable).map((sourceId, i) => {
        // A catalogue source can feed one mixer input: hide the ones on
        // ordinary inputs or on another guest slot.
        const taken = new Set([...usedSourceIds, ...slots.filter((_, j) => j !== i)])
        const options = sources
          .filter((s) => (RETURN_ONLY_STREAM_TYPES as readonly string[]).includes(s.streamType))
          .filter((s) => s.id === sourceId || !taken.has(s.id))
          .sort((a, b) => a.name.localeCompare(b.name))
        const known = sourceId === GUEST_SLOT_WHIP || options.some((s) => s.id === sourceId)
        const current = sources.find((s) => s.id === sourceId)
        return (
          <div key={i} className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <span className={nl ? 'text-xs text-[var(--nl-text-muted)] w-12 shrink-0' : 'text-xs text-[--color-text-muted] w-12 shrink-0'}>Slot {i + 1}</span>
              <select value={sourceId} onChange={(e) => onSourceChange(i, e.target.value)} className={nl ? cn(NL_SELECT_CLS, 'flex-1') : `${selectCls} flex-1`} aria-label={`Guest slot ${i + 1} source`}>
                <option value={GUEST_SLOT_WHIP}>WHIP (guest camera)</option>
                {RETURN_ONLY_STREAM_TYPES.map((type) => {
                  const group = options.filter((s) => s.streamType === type)
                  return group.length > 0 && (
                    <optgroup key={type} label={`${STREAM_TYPE_LABELS[type]} (return only)`}>
                      {group.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </optgroup>
                  )
                })}
                {!known && <option value={sourceId}>{current?.name ?? `${sourceId} (not in catalogue)`}</option>}
              </select>
            </div>
            {renderSlotExtra?.(i)}
          </div>
        )
      })}
      {maxAvailable < MAX_GUEST_SLOTS && (
        <p className={nl ? NL_NOTE_CLS : 'text-[10px] text-[--color-text-muted] italic'}>
          Reduce Source inputs to add more guest slots — each guest slot reserves a mixer input.
        </p>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Output slot row
// ---------------------------------------------------------------------------

export const VIRTUAL_OUTPUT_ID = '__whep__'


const OUTPUT_TYPE_LABELS: Record<string, string> = {
  mpegtssrt: 'MPEG-TS/SRT',
  efpsrt: 'EFP/SRT',
  rtmp: 'RTMP',
  recording: 'Recording',
  tams: TAMS_OUTPUT_LABEL,
}

const OUTPUTS_INFO = 'Output destinations for the programme signal: SRT transmitters, EFP encoders, RTMP platforms, a Recording to object storage, and a TAMS output.'

/** Why a slot may not hold `candidateId`: one Recording and one TAMS output per production. */
function outputSlotConflict(slotIds: string[], slotIndex: number, candidateId: string, outputs: Parameters<typeof recordingSlotConflict>[3]): string | null {
  return recordingSlotConflict(slotIds, slotIndex, candidateId, outputs) ?? tamsSlotConflict(slotIds, slotIndex, candidateId, outputs)
}

/** "Recording" tag on a production output slot (studio#219). */
export function RecordingTag() {
  const look = useLook()
  if (look === 'new') return <NlTag>Recording</NlTag>
  return (
    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-red-500/15 text-red-400 shrink-0">Recording</span>
  )
}

interface OutputSlotRowProps {
  value: string
  /** Index of this slot in `usedIds`. */
  slotIndex: number
  usedIds: string[]
  canRemove: boolean
  /** May reject (for example the server's one-TAMS `409`); the message is shown on the slot. */
  onChange: (id: string) => void | Promise<void>
  onRemove: () => void
}

export function OutputSlotRow({ value, slotIndex, usedIds, canRemove, onChange, onRemove }: OutputSlotRowProps) {
  const outputs = useOutputsStore((s) => s.outputs)
  const look = useLook()
  const [refused, setRefused] = useState<string | null>(null)
  const selected = outputs.find((o) => o.id === value)
  const isRecording = isRecordingOutput(selected)
  const otherRecordings = outputs.some((o) => isRecordingOutput(o) && o.id !== value)
  const isTams = isTamsOutput(selected)
  const otherTams = outputs.some((o) => isTamsOutput(o) && o.id !== value)

  async function handleChange(id: string) {
    // Only one Recording (studio#216 item 17) and one TAMS output (OL-83 §8.4) per production.
    const conflict = outputSlotConflict(usedIds, slotIndex, id, outputs)
    if (conflict) { setRefused(conflict); return }
    setRefused(null)
    try {
      await onChange(id)
    } catch (err) {
      // The server's message, shown the same way as the client-side refusal.
      setRefused(assignErrorMessage(err))
    }
  }

  const options = (
    <>
      <option value="">— none —</option>
      {Object.entries(
        [...outputs]
          .filter((o) => o.outputType !== 'whep')
          .filter((o) => o.id === value || !usedIds.includes(o.id))
          .sort((a, b) => a.name.localeCompare(b.name))
          .reduce<Record<string, typeof outputs>>((acc, o) => {
            ;(acc[o.outputType] ??= []).push(o)
            return acc
          }, {}),
      )
        .sort(([a], [b]) => {
          const ORDER = ['mpegtssrt', 'efpsrt', 'rtmp', 'recording', 'tams']
          const ai = ORDER.indexOf(a), bi = ORDER.indexOf(b)
          if (ai !== -1 && bi !== -1) return ai - bi
          if (ai !== -1) return -1
          if (bi !== -1) return 1
          return a.localeCompare(b)
        })
        .map(([type, group]) => (
          <optgroup key={type} label={OUTPUT_TYPE_LABELS[type] ?? type.toUpperCase()}>
            {group.map((o) => {
              const blocked = outputSlotConflict(usedIds, slotIndex, o.id, outputs) !== null
              const rule = isTamsOutput(o) ? 'one TAMS output per production' : 'one Recording per production'
              return (
                <option key={o.id} value={o.id} disabled={blocked}>
                  {blocked ? `${o.name} (${rule})` : o.name}
                </option>
              )
            })}
          </optgroup>
        ))}
    </>
  )

  if (look === 'new') {
    return (
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          {isRecording && <RecordingTag />}
          {isTams && <TamsTag />}
          <select value={value} onChange={(e) => void handleChange(e.target.value)} className={cn(NL_SELECT_CLS, 'flex-1')} aria-label={`Output ${slotIndex + 1}`}>
            {options}
          </select>
          <NlRemoveButton onClick={onRemove} disabled={!canRemove} title="Remove output" aria-label={`Remove output ${slotIndex + 1}`} />
        </div>
        {isRecording && <p className={NL_NOTE_CLS}>{RECORDING_SLOT_HELP}</p>}
        {isRecording && otherRecordings && <p className={NL_NOTE_CLS}>{ONE_RECORDING_PER_PRODUCTION}</p>}
        {isTams && otherTams && <p className={NL_NOTE_CLS}>{ONE_TAMS_PER_PRODUCTION}</p>}
        {refused && <NlRowWarning>{refused}</NlRowWarning>}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        {isRecording && <RecordingTag />}
        {isTams && <TamsTag />}
        <select value={value} onChange={(e) => void handleChange(e.target.value)} className={`${selectCls} flex-1`} aria-label={`Output ${slotIndex + 1}`}>
          {options}
        </select>
        <button
          type="button"
          onClick={onRemove}
          disabled={!canRemove}
          className="text-[--color-text-muted] hover:text-red-400 disabled:opacity-20 disabled:cursor-not-allowed text-sm px-1 transition-colors"
          title="Remove output"
        >
          ✕
        </button>
      </div>
      {isRecording && <p className="text-[10px] text-[--color-text-muted]">{RECORDING_SLOT_HELP}</p>}
      {isRecording && otherRecordings && <p className="text-[10px] text-[--color-text-muted]">{ONE_RECORDING_PER_PRODUCTION}</p>}
      {isTams && otherTams && <p className="text-[10px] text-[--color-text-muted]">{ONE_TAMS_PER_PRODUCTION}</p>}
      {refused && <p className="text-[10px] text-amber-400" role="alert">{refused}</p>}
    </div>
  )
}

/** A tag on an output in the new look: sentence case, no red (red means on air, #310). */
function NlTag({ children }: { children: ReactNode }) {
  return (
    <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-[var(--nl-radius-control)] bg-[var(--nl-button)] text-[var(--nl-text)] shrink-0">{children}</span>
  )
}

/** "TAMS" tag on a production output slot (OL-83). */
export function TamsTag() {
  const look = useLook()
  if (look === 'new') return <NlTag>TAMS</NlTag>
  return (
    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 shrink-0">TAMS</span>
  )
}

// ---------------------------------------------------------------------------
// Production options modal — sources, template, endpoints
// ---------------------------------------------------------------------------

/**
 * Footer shown while the production is live. The record choices (S3 and TAMS
 * per feed, OL-87) stay editable while live (they apply from the next
 * activation); everything else is read-only (OL-40).
 */
export const LIVE_OPTIONS_FOOTER =
  'This production is live. Only the record choices can be changed, and they apply from the next activation. Deactivate the production to change anything else.'

interface OptionsModalProps {
  production: Production
  onClose: () => void
}

/** The S3 and TAMS record boxes of one feed; null where the production has no such output. */
export interface RecordTargetPair {
  s3: RecordTarget | null
  tams: RecordTarget | null
}

/** One recording output of a production and how many sources it records against the backend's limit. */
export interface RecordingColumn {
  outputName: string
  /** Sources currently set to be recorded to this output, guest places included (as the backend counts them). */
  used: number
  /** How many of `used` are guest places, whose boxes are under Guests rather than in the Sources grid. */
  guestUsed: number
  /** The limit the backend reports; null when it reports none (or not yet). */
  max: number | null
}

/** The production's recording outputs: today at most one S3 (Recording) and one TAMS output. */
export interface RecordingColumns {
  s3: RecordingColumn | null
  tams: RecordingColumn | null
}

/**
 * State and saving for Production Options on an existing production (shared by
 * Classic's modal and the new look's page, OL-116a #327), so both looks write
 * the same production the same way. Sources, graphics, outputs, guest slots,
 * air time and record choices are saved as they change; the name on blur; the
 * configuration values only on `saveValues` (Classic's "Done").
 */
export function useProductionOptions(production: Production) {
  const { assignSource, unassignSource, setSourceRecord, setOutputFeeds, fetchAll, assignGraphic, unassignGraphic, updateValues, updateName, assignOutput, unassignOutput } = useProductionsStore()
  const minInputsNoteId = useId()
  const sources = useSourcesStore((s) => s.sources)
  const graphics = useGraphicsStore((s) => s.graphics)
  const catalogueOutputs = useOutputsStore((s) => s.outputs)
  const isActive = production.status === 'active'

  const [outputList, setOutputList] = useState<string[]>(() =>
    (production.outputAssignments ?? []).map((a) => a.outputId),
  )

  // airTime: store as datetime-local string (local time, no seconds) for the input,
  // convert to/from UTC ISO on save/load.
  const [airTimeLocal, setAirTimeLocal] = useState<string>(() => {
    if (!production.airTime) return ''
    const d = new Date(production.airTime)
    // Format as "YYYY-MM-DDTHH:MM" in local time for datetime-local input
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
  })

  async function handleAirTimeChange(val: string) {
    setAirTimeLocal(val)
    if (!val) {
      await useProductionsStore.getState().updateAirTime(production.id, null)
    } else {
      const d = new Date(val) // datetime-local parses as local time
      if (!isNaN(d.getTime())) {
        await useProductionsStore.getState().updateAirTime(production.id, d.toISOString())
      }
    }
  }

  async function handleOutputChange(index: number, newId: string) {
    if (outputSlotConflict(outputList, index, newId, catalogueOutputs)) return
    const oldId = outputList[index]
    const next = [...outputList]
    next[index] = newId
    setOutputList(next)
    if (oldId && oldId !== newId) await unassignOutput(production.id, oldId)
    if (newId && newId !== oldId) {
      try {
        await assignOutput(production.id, newId)
      } catch (err) {
        // Refused (for example the one-TAMS `409`): the old output is already
        // unassigned, so the slot is empty. The slot row shows the message.
        setOutputList((prev) => prev.map((v, i) => (i === index && v === newId ? '' : v)))
        throw err
      }
    }
  }

  async function handleOutputRemove(index: number) {
    const id = outputList[index]
    setOutputList((prev) => prev.filter((_, i) => i !== index))
    if (id) await unassignOutput(production.id, id)
  }

  const [prodName, setProdName] = useState(production.name)

  async function handleNameBlur() {
    const trimmed = prodName.trim()
    if (trimmed && trimmed !== production.name) await updateName(production.id, trimmed)
    else setProdName(production.name)
  }

  const sourceIds = new Set(sources.map((s) => s.id))
  const isValidSource = (sourceId: string) => sourceIds.has(sourceId) || sourceId in VIRTUAL_SOURCE_NAMES

  // Record rows (OL-87): Program and every source say where they are recorded,
  // S3 (a Recording output is assigned) and/or TAMS (a TAMS output is). Each
  // box writes through its own endpoint, so they stay editable while live
  // (applies from the next activation):
  //   Program S3   PATCH .../outputs/:recordingId { feeds: { program } } (OL-86)
  //   source S3    PUT .../sources/:mixerInput/record (OL-32)
  //   Program TAMS PATCH .../outputs/:tamsId { feeds: { program } }
  //   source TAMS  PATCH .../outputs/:tamsId { feeds: { sources } } (OL-82 §3.3)
  // The store holds what the last write stored; the prop is the fallback.
  const stored = useProductionsStore((s) => s.productions.find((p) => p.id === production.id)) ?? production
  const sourceName = (sourceId: string) => sources.find((s) => s.id === sourceId)?.name ?? VIRTUAL_SOURCE_NAMES[sourceId] ?? sourceId
  const assignedOf = (match: (o: ApiOutput | undefined) => boolean) => stored.outputAssignments.find(
    (a) => outputList.includes(a.outputId) && match(catalogueOutputs.find((o) => o.id === a.outputId)),
  )
  const recordingAssignment = assignedOf(isRecordingOutput)
  const tamsAssignment = assignedOf(isTamsOutput)
  const tamsOutputId = tamsAssignment?.outputId
  const tamsStatus = useTamsStatus(production.id, isActive && !!tamsOutputId)
  const tamsDefaults = useTamsDefaults(!!tamsOutputId)
  const tamsFeeds = tamsFeedsOf(tamsAssignment?.feeds)
  // The TAMS sources still on a pad: a removed source's id can linger in the
  // stored feeds, but it is never sent again (see the TAMS onChange below), so
  // it neither counts towards the limit nor shows in the limit hint.
  const tamsFeedSources = tamsFeeds.sources.filter((id) => stored.sources.some((s) => s.sourceId === id))
  const tamsMaxInputs = tamsStatus?.defaults.maxInputs ?? tamsDefaults?.defaults.maxInputs
  const tamsFlows = tamsStatus?.outputId === tamsOutputId ? tamsStatus?.status.flows : undefined
  const recordedNow = new Set((production.inputRecordings ?? []).map((r) => r.mixerInput))
  // The S3 input-recording limit is published as server-info
  // `recording.maxInputs` (OL-89/OL-90). Older backends omit it: there it is
  // learned from the first `record-cap-reached` refusal instead. Read again
  // each time Production Options opens.
  const { info: serverInfo } = useServerInfo()
  useEffect(() => { void refreshServerInfo() }, [])
  const [learnedS3Cap, setS3Cap] = useState<number | null>(null)
  const s3Cap = publishedS3Cap(serverInfo) ?? learnedS3Cap
  const s3RecordedCount = stored.sources.filter((a) => a.record === 'transcode').length
  const guestSourceIds = new Set(stored.sources.filter(isGuestSlotAssignment).map((a) => a.sourceId))
  const hasRecordTargets = !!recordingAssignment || !!tamsAssignment

  function saveFeeds(outputId: string, feeds: Partial<OutputFeeds>) {
    return setOutputFeeds(production.id, outputId, feeds).then(() => undefined)
  }
  function captureIndicator(feed: FeedKey, name: string, ticked: boolean) {
    if (!isActive || !ticked) return null
    const flow = flowForFeed(tamsFlows, feed)
    return flow ? <CaptureFlowIndicator flow={flow} name={name} /> : null
  }

  /** The S3 and TAMS boxes of Program (null when the output is not assigned). */
  function programTargets(): RecordTargetPair {
    return {
      s3: recordingAssignment ? {
        checked: recordsProgram(recordingAssignment),
        onChange: (next) => saveFeeds(recordingAssignment.outputId, { program: next }),
        errorMessage: (err) => assignErrorMessage(err),
      } : null,
      tams: tamsAssignment ? {
        checked: tamsFeeds.program,
        onChange: (next) => saveFeeds(tamsAssignment.outputId, { program: next }),
        errorMessage: (err) => assignErrorMessage(err),
        status: captureIndicator({ role: 'pgm' }, 'Program', tamsFeeds.program),
      } : null,
    }
  }

  function programRecordRow() {
    return <RecordTargets idPrefix={`record-${production.id}-program`} name="Program" {...programTargets()} />
  }

  /** The S3 and TAMS boxes of the source `sourceId` on `pad`, with the name they are labelled by. */
  function sourceTargets(pad: string, sourceId: string, label?: string): RecordTargetPair & { name: string } {
    const assignment = stored.sources.find((s) => s.mixerInput === pad)
    // Disabled until the assignment for this source is stored.
    const isStored = !!assignment && assignment.sourceId === sourceId
    const s3On = isStored && assignment.record === 'transcode'
    const recordable = isRecordableSource(sourceId, sources)
    const name = label ?? sourceName(sourceId)
    const tamsOn = tamsFeeds.sources.includes(sourceId)
    const tamsCapped = feedSourceCapped({ ...tamsFeeds, sources: tamsFeedSources }, sourceId, tamsMaxInputs)
    const onSeveralPads = stored.sources.filter((s) => s.sourceId === sourceId).length > 1
    return {
      name,
      s3: recordingAssignment ? {
        checked: s3On,
        pending: !isStored,
        blockedReason: !recordable
          ? RECORD_UNSUPPORTED_SOURCE
          : s3Cap !== null && s3RecordedCount >= s3Cap ? s3CapNote(s3Cap) : null,
        onChange: async (next) => {
          try {
            await setSourceRecord(production.id, pad, next ? 'transcode' : 'off')
          } catch (err) {
            const cap = s3CapFromRefusal(err, s3RecordedCount)
            if (cap !== null) setS3Cap(cap)
            throw err
          }
        },
        errorMessage: sourceRecordErrorMessage,
        status: isActive && recordedNow.has(pad) ? <RecordingNowMark /> : null,
      } : null,
      tams: tamsAssignment ? {
        checked: tamsOn,
        pending: !isStored,
        blockedReason: tamsCapped && tamsMaxInputs !== undefined ? maxInputsNote(tamsMaxInputs) : null,
        hint: onSeveralPads ? TAMS_LOWEST_INPUT_NOTE : undefined,
        onChange: (next) => saveFeeds(tamsAssignment.outputId, {
          // Defensive: never send a source id that is no longer on a pad.
          sources: toggleFeedSource(tamsFeedSources, sourceId, next),
        }),
        errorMessage: (err) => assignErrorMessage(err),
        status: captureIndicator({ role: 'iso', sourceId }, name, tamsOn),
      } : null,
    }
  }

  function recordToggle(pad: string, sourceId: string, label?: string) {
    if (!sourceId) return null
    const { name, s3, tams } = sourceTargets(pad, sourceId, label)
    return <RecordTargets key={`${pad}:${sourceId}`} idPrefix={`record-${production.id}-${pad}`} name={name} s3={s3} tams={tams} />
  }

  // The recording outputs and the limits the backend reports for them
  // (OL-116d): S3 input recording from server-info `recording.maxInputs`
  // (or a refusal), TAMS sources from `tams-defaults`/`tams-status`.
  const recordingColumns: RecordingColumns = {
    s3: recordingAssignment ? {
      outputName: catalogueOutputs.find((o) => o.id === recordingAssignment.outputId)?.name ?? recordingAssignment.outputId,
      used: s3RecordedCount,
      guestUsed: stored.sources.filter((a) => isGuestSlotAssignment(a) && a.record === 'transcode').length,
      max: s3Cap,
    } : null,
    tams: tamsAssignment ? {
      outputName: catalogueOutputs.find((o) => o.id === tamsAssignment.outputId)?.name ?? tamsAssignment.outputId,
      used: tamsFeedSources.length,
      guestUsed: tamsFeedSources.filter((id) => guestSourceIds.has(id)).length,
      max: tamsMaxInputs ?? null,
    } : null,
  }

  const guestSlotPad = (i: number) => guestSlotAssignments(production.sources)[i]?.mixerInput ?? guestSlotMixerInput(i)

  // Non-guest assignments by pad. Guest slots (returnFeed assignments) are
  // excluded — they live in their own reserved range at the top of the
  // mixer-input space (guestSlotMixerInput) and are managed by the Guest Slots
  // field below.
  //
  // An assignment whose source no longer exists (an orphan, studio#260) is
  // still a slot: the production card counts it and the mixer still has the
  // pad. It is shown as its own row at its own pad, marked missing, so it can
  // be removed — and compaction never moves it or overwrites its pad.
  const padIndex = (mi: string) => parseInt(/(\d+)$/.exec(mi)?.[1] ?? '0', 10)
  const byPad = (a: { mixerInput: string }, b: { mixerInput: string }) => padIndex(a.mixerInput) - padIndex(b.mixerInput)
  const slotSources = production.sources.filter((s) => !isGuestSlotAssignment(s))
  const orphanPads = new Set(slotSources.filter((s) => !isValidSource(s.sourceId)).map((s) => s.mixerInput))
  // Valid sources in pad order, compacted onto the lowest free pads (skipping
  // orphan pads). Non-contiguous gaps arise when remove+shift backend writes
  // partially fail.
  // A running mixer keeps the inputs it was built with, so while the production
  // is active or activating every source stays on, and is shown at, its stored pad.
  const validSources = slotSources.filter((s) => !orphanPads.has(s.mixerInput)).sort(byPad)
  const validTargets = isActive || production.status === 'activating'
    ? validSources.map((s) => s.mixerInput)
    : compactTargets(validSources, orphanPads)

  const [assignments, setAssignments] = useState<Record<string, string>>(() => ({
    ...assignmentsByPad(slotSources.filter((s) => orphanPads.has(s.mixerInput))),
    ...Object.fromEntries(validSources.map((s, i) => [validTargets[i] ?? mixerInput(i), s.sourceId])),
  }))
  const [slotCount, setSlotCount] = useState(() => slotCountFor(Object.keys(assignments)))

  /** Rows needed to show every pad in `pads` (at least MIN_INPUTS). */
  function slotCountFor(pads: string[]) {
    return Math.max(MIN_INPUTS, ...pads.map((p) => padIndex(p) + 1))
  }

  // Shown when a remove-shift or compaction could not be saved completely.
  const [sourceMoveError, setSourceMoveError] = useState<string | null>(null)
  const sourceMoveOps: SourceMoveOps = {
    assign: (a) => assignSource(production.id, a),
    unassign: (pad) => unassignSource(production.id, pad),
    setRecord: (pad, record) => setSourceRecord(production.id, pad, record),
  }
  // After a failed move, show the pads as the backend now has them (the store
  // mirrors every write that succeeded) instead of the optimistic shift.
  // Orphans are kept too: they are still slots (studio#260).
  async function showSavedSources(err: unknown) {
    setSourceMoveError(sourceMoveErrorMessage(err))
    await fetchAll()
    const saved = useProductionsStore.getState().productions.find((p) => p.id === production.id)?.sources ?? production.sources
    const kept = saved.filter((s) => !isGuestSlotAssignment(s))
    setAssignments(assignmentsByPad(kept))
    setSlotCount(slotCountFor(kept.map((s) => s.mixerInput)))
  }

  // On open: fix any non-contiguous pad indices in the DB (ghost cleanup is handled server-side on source deletion).
  // Orphan pads stay where they are (studio#260).
  // Sequential, and `record` (OL-32) is re-applied only after the old pad is
  // cleared, so the record cap is never exceeded (see source-moves.ts).
  useEffect(() => {
    if (!validSources.some((s, i) => s.mixerInput !== validTargets[i])) return
    void compactSources(validSources, sourceMoveOps, orphanPads).then((err) => (err ? showSavedSources(err) : undefined))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [gfxAssignments, setGfxAssignments] = useState<Record<string, string>>(() =>
    Object.fromEntries((production.graphicAssignments ?? []).map((g) => [g.dskInput, g.graphicId]))
  )

  // Guest slots (open-live#381, studio#163): one source id per existing
  // returnFeed assignment, Slot 1 first.
  const [guestSlotSources, setGuestSlotSources] = useState(() => guestSlotAssignments(production.sources).map((s) => s.sourceId))
  const guestSlotCount = guestSlotSources.length
  const guestSlotsMax = guestSlotsAvailable(slotCount)

  async function handleGuestSlotChange(next: number) {
    const prev = guestSlotCount
    setGuestSlotSources((cur) => next > prev ? [...cur, ...Array<string>(next - prev).fill(GUEST_SLOT_WHIP)] : cur.slice(0, next))
    if (next > prev) {
      for (let i = prev; i < next; i++) {
        await assignSource(production.id, {
          mixerInput: guestSlotMixerInput(i),
          sourceId: GUEST_SLOT_WHIP,
          returnFeed: { synced: 'program-minus' },
        })
      }
    } else if (next < prev) {
      for (let i = next; i < prev; i++) {
        await unassignSource(production.id, guestSlotMixerInput(i))
      }
    }
  }

  // Swapping the source re-assigns the same mixer input, so the slot is never
  // without a source and its invites (pinned to the mixer input) still apply.
  async function handleGuestSlotSourceChange(slotIndex: number, sourceId: string) {
    const slot = guestSlotAssignments(production.sources)[slotIndex]
    const pad = slot?.mixerInput ?? guestSlotMixerInput(slotIndex)
    const returnFeed = slot?.returnFeed ?? { synced: 'program-minus' as const }
    setGuestSlotSources((cur) => cur.map((id, i) => i === slotIndex ? sourceId : id))
    await assignSource(production.id, { mixerInput: pad, sourceId, returnFeed })
  }

  async function handleChange(index: number, sourceId: string) {
    const pad = mixerInput(index)
    setAssignments((prev) => ({ ...prev, [pad]: sourceId }))
    if (sourceId) {
      await assignSource(production.id, { mixerInput: pad, sourceId })
    } else {
      await unassignSource(production.id, pad)
    }
  }

  async function handleRemove(index: number) {
    if (slotCount <= MIN_INPUTS) return

    // A row whose source no longer exists (studio#260) is cleared with a DELETE
    // on its own pad first; the rows below then shift up as usual.
    const removedPad = mixerInput(index)
    const removedSrc = assignments[removedPad]
    const removingOrphan = !!removedSrc && !isValidSource(removedSrc)
    const before = { ...assignments }
    if (removingOrphan) delete before[removedPad]

    // Shift all assignments after the removed index down by 1, clear the last slot
    const newAssignments = shiftAssignments(assignments, index, slotCount)
    // `record` (OL-32) of each pad before the shift, so a source keeps its
    // setting when it moves down one pad (POST .../sources replaces it).
    const recordBefore = new Map(production.sources.map((s) => [s.mixerInput, s.record]))

    setAssignments(newAssignments)
    setSlotCount((c) => c - 1)
    setSourceMoveError(null)

    // Sync backend for every slot that changed — sequential to avoid CouchDB 409 conflicts
    // when multiple writes race on the same document revision. `record` is
    // re-applied after the moves, so the record cap is never exceeded.
    if (removingOrphan) {
      try {
        await sourceMoveOps.unassign(removedPad)
      } catch (err) {
        await showSavedSources(err)
        return
      }
      recordBefore.delete(removedPad)
    }
    const err = await syncRemoveShift(before, newAssignments, index, slotCount, recordBefore, sourceMoveOps)
    if (err) await showSavedSources(err)
  }

  async function handleGfxChange(dskInput: string, graphicId: string) {
    setGfxAssignments((prev) => ({ ...prev, [dskInput]: graphicId }))
    if (graphicId) {
      await assignGraphic(production.id, { dskInput, graphicId })
    } else {
      await unassignGraphic(production.id, dskInput)
    }
  }

  const [configValues, setConfigValues] = useState<Record<string, string | number | boolean>>(() => {
    if (production.values && Object.keys(production.values).length > 0) return { ...production.values }
    return Object.fromEntries(PRODUCTION_PROPERTIES.map((p) => [p.id, p.default]))
  })
  const [valuesDirty, setValuesDirty] = useState(false)
  const [savedConfigs, setSavedConfigs] = useState<ProductionConfig[]>([])
  const [selectedConfigId, setSelectedConfigId] = useState<string>('')

  useEffect(() => {
    void productionConfigsApi.list().then(setSavedConfigs).catch(() => setSavedConfigs([]))
  }, [])

  function handleValueChange(id: string, value: string | number | boolean) {
    setConfigValues((prev) => ({ ...prev, [id]: value }))
    setValuesDirty(true)
  }

  function handleConfigLoad(cfgId: string) {
    setSelectedConfigId(cfgId)
    if (!cfgId) return
    const cfg = savedConfigs.find((c) => c._id === cfgId)
    if (cfg) { setConfigValues({ ...cfg.values }); setValuesDirty(true) }
  }

  const tProps = PRODUCTION_PROPERTIES
  const cfgOnChange = isActive ? undefined : handleValueChange

  /** Saves the configuration values when they were changed (Classic's "Done"). */
  async function saveValues() {
    if (valuesDirty) await updateValues(production.id, configValues)
  }

  return {
    isActive, minInputsNoteId, graphics, catalogueOutputs,
    prodName, setProdName, handleNameBlur, airTimeLocal, handleAirTimeChange,
    sourceMoveError, hasRecordTargets, programRecordRow, recordToggle, programTargets, sourceTargets, recordingColumns,
    slotCount, setSlotCount, assignments, handleChange, handleRemove,
    gfxAssignments, handleGfxChange,
    guestSlotSources, guestSlotCount, guestSlotsMax, guestSlotPad, handleGuestSlotChange, handleGuestSlotSourceChange,
    outputList, setOutputList, handleOutputChange, handleOutputRemove,
    configValues, valuesDirty, handleValueChange, cfgOnChange, savedConfigs, selectedConfigId, handleConfigLoad, tProps,
    saveValues,
  }
}

export function ProductionOptionsModal({ production, onClose }: OptionsModalProps) {
  const {
    isActive, minInputsNoteId, graphics, catalogueOutputs,
    prodName, setProdName, handleNameBlur, airTimeLocal, handleAirTimeChange,
    sourceMoveError, hasRecordTargets, programRecordRow, recordToggle,
    slotCount, setSlotCount, assignments, handleChange, handleRemove,
    gfxAssignments, handleGfxChange,
    guestSlotSources, guestSlotCount, guestSlotsMax, guestSlotPad, handleGuestSlotChange, handleGuestSlotSourceChange,
    outputList, setOutputList, handleOutputChange, handleOutputRemove,
    cfgOnChange, savedConfigs, selectedConfigId, handleConfigLoad, tProps, configValues,
    saveValues,
  } = useProductionOptions(production)

  return (
    <Modal
      open
      title="Production Options"
      onClose={onClose}
      className="max-w-6xl"
      footer={
        <div className="flex items-center justify-between">
          {isActive && <span className="text-xs text-[--color-text-muted] italic">{LIVE_OPTIONS_FOOTER}</span>}
          <Button variant="active" onClick={() => { void saveValues(); onClose() }} className="ml-auto">Done</Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">

        {/* Two-column split: left = General+Sources+Graphics+Outputs, right = Configuration */}
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] divide-x divide-[--color-border]">

          {/* Col 1: Setup (General · Sources · Graphics · Outputs) */}
          <div className="flex flex-col gap-4 pr-8">

            <div className="w-fit border-b border-orange-500 pb-1.5">
              <span className="text-sm uppercase tracking-wider text-orange-500">Setup</span>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs uppercase tracking-wider text-orange-500">General</span>
              <div className="flex flex-col gap-2">
                <div>
                  <div className="flex items-center gap-1 mb-1">
                    <label className="text-xs text-[--color-text-muted]">Name</label>
                    <InfoTip text="The name of this production, displayed in the productions list." />
                  </div>
                  {isActive
                    ? <span className="text-sm text-[--color-text-primary]">{production.name}</span>
                    : <input className={inputCls} value={prodName} onChange={(e) => setProdName(e.target.value)} onBlur={() => void handleNameBlur()} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
                  }
                </div>
                <div>
                  <div className="flex items-center gap-1 mb-1">
                    <label className="text-xs text-[--color-text-muted]">Air Time <span className="font-normal normal-case">(optional)</span></label>
                    <InfoTip text="Optional scheduled air time. An 'On Air' badge appears on the production card once this time is reached." />
                  </div>
                  {isActive
                    ? <span className="text-sm text-[--color-text-primary] font-mono">{production.airTime ? new Date(production.airTime).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }) : <span className="text-[--color-text-muted] italic text-xs">Not set</span>}</span>
                    : <input type="datetime-local" value={airTimeLocal} onChange={(e) => void handleAirTimeChange(e.target.value)} className={`${selectCls} [color-scheme:dark]`} />
                  }
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1">
                <span className="text-xs uppercase tracking-wider text-orange-500">Sources</span>
                <InfoTip text="Camera feeds and other inputs assigned to mixer slots. Each source connects to a video input on the vision mixer." />
              </div>
              {sourceMoveError && <p role="alert" className="text-xs text-red-400">{sourceMoveError}</p>}
              {/* Once for every record row (OL-87 item 4). */}
              {isActive && hasRecordTargets && <p role="note" className="text-[10px] text-amber-400">{RECORD_LIVE_NOTE}</p>}
              {hasRecordTargets && (
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs text-[--color-text-primary]">Program</span>
                  {programRecordRow()}
                </div>
              )}
              {isActive ? (
                <div className="flex flex-col gap-1.5">
                  {production.sources.filter((s) => !isGuestSlotAssignment(s)).length === 0
                    ? <span className="text-xs text-[--color-text-muted] italic">No sources assigned</span>
                    : production.sources.filter((s) => !isGuestSlotAssignment(s)).map((s) => (
                        <div key={s.mixerInput} className="flex flex-col gap-0.5">
                          <SourceAssignmentBadge assignment={s} />
                          {recordToggle(s.mixerInput, s.sourceId)}
                        </div>
                      ))
                  }
                </div>
              ) : (
                <>
                  <div className="flex flex-col gap-2">
                    {Array.from({ length: slotCount }, (_, i) => (
                      <SlotRow key={i} index={i} currentSourceId={assignments[mixerInput(i)] ?? ''} excludeIds={guestSlotSources} canRemove={slotCount > MIN_INPUTS} removeDisabledReasonId={minInputsNoteId} onChange={(sourceId) => void handleChange(i, sourceId)} onRemove={() => void handleRemove(i)}>
                        {recordToggle(mixerInput(i), assignments[mixerInput(i)] ?? '')}
                      </SlotRow>
                    ))}
                  </div>
                  <MinInputsNote id={minInputsNoteId} slotCount={slotCount} />
                  {slotCount < MAX_INPUTS - guestSlotCount && (
                    <button type="button" onClick={() => setSlotCount((c) => c + 1)} className="text-xs text-[--color-accent] hover:opacity-80 text-left transition-opacity">+ New Input</button>
                  )}
                </>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1">
                <span className="text-xs uppercase tracking-wider text-orange-500">Graphics (DSK)</span>
                <InfoTip text="Downstream Keyers composite graphic overlays over the programme output after the vision mixer." />
              </div>
              {isActive ? (
                <div className="flex flex-col gap-1.5">
                  {DSK_SLOTS.map((dskInput) => {
                    const graphicId = gfxAssignments[dskInput]
                    const graphic = graphics.find((g) => g.id === graphicId)
                    return (
                      <div key={dskInput} className="flex items-center gap-2">
                        {graphic ? <span className="text-xs text-[--color-text-primary]">{graphic.name}</span> : <span className="text-xs text-[--color-text-muted] italic">None</span>}
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {DSK_SLOTS.map((dskInput) => (
                    <GfxSlotRow key={dskInput} dskInput={dskInput} currentGraphicId={gfxAssignments[dskInput] ?? ''} onChange={(graphicId) => void handleGfxChange(dskInput, graphicId)} />
                  ))}
                </div>
              )}
            </div>

            {isActive ? (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-1">
                  <span className="text-xs uppercase tracking-wider text-orange-500">Guest Slots</span>
                  <InfoTip text="Reserved return-feed mixer inputs for guest calling. Invite a guest into a slot from the Guests panel." />
                </div>
                {guestSlotCount === 0
                  ? <span className="text-xs text-[--color-text-muted] italic">None</span>
                  : (
                    <div className="flex flex-col gap-1.5">
                      {guestSlotSources.map((sourceId, i) => (
                        <div key={i} className="flex flex-col gap-0.5">
                          <GuestSlotBadge slotIndex={i} sourceId={sourceId} />
                          {recordToggle(guestSlotPad(i), sourceId, `Guest slot ${i + 1}`)}
                        </div>
                      ))}
                    </div>
                  )}
              </div>
            ) : (
              <GuestSlotsField
                slots={guestSlotSources}
                maxAvailable={guestSlotsMax}
                usedSourceIds={Object.values(assignments).filter(Boolean)}
                onCountChange={(n) => void handleGuestSlotChange(n)}
                onSourceChange={(i, sourceId) => void handleGuestSlotSourceChange(i, sourceId)}
                renderSlotExtra={(i) => recordToggle(guestSlotPad(i), guestSlotSources[i] ?? '', `Guest slot ${i + 1}`)}
              />
            )}

            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1">
                <span className="text-xs uppercase tracking-wider text-orange-500">Outputs</span>
                <InfoTip text={OUTPUTS_INFO} />
              </div>
              {isActive ? (
                <div className="flex flex-col gap-1.5">
                  {outputList.length === 0
                    ? <span className="text-xs text-[--color-text-muted] italic">No outputs assigned</span>
                    : outputList.map((outputId) => {
                        const out = catalogueOutputs.find((o) => o.id === outputId)
                        const label = outputId === VIRTUAL_OUTPUT_ID ? 'WHEP Output' : (out?.name ?? outputId)
                        return (
                          <div key={outputId} className="flex flex-col gap-1">
                            <div className="flex items-center gap-2">
                              {isRecordingOutput(out) && <RecordingTag />}
                              {isTamsOutput(out) && <TamsTag />}
                              <span className="text-xs text-[--color-text-primary]">{label}</span>
                            </div>
                            {/* The recorder is wired at activation (studio#216 item 16). */}
                            {isRecordingOutput(out) && <p className="text-[10px] text-amber-400" role="note">{RECORDING_SLOT_HELP}</p>}
                          </div>
                        )
                      })
                  }
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {outputList.map((id, i) => (
                    <OutputSlotRow key={i} value={id} slotIndex={i} usedIds={outputList} canRemove={true} onChange={(newId) => handleOutputChange(i, newId)} onRemove={() => void handleOutputRemove(i)} />
                  ))}
                  {outputList.length < MAX_OUTPUTS && (
                    <button type="button" onClick={() => setOutputList((prev) => [...prev, ''])} className="text-xs text-[--color-accent] hover:opacity-80 text-left transition-opacity">+ New Output</button>
                  )}
                </div>
              )}
            </div>

          </div>

          {/* Col 2: Configuration (Strom · PGM | Multiviewer · Audio · PiP) */}
          <div className="flex flex-col gap-4 pl-8">

            <div className="flex items-center gap-3">
              <span className="text-sm uppercase tracking-wider text-orange-500 border-b border-orange-500 pb-0.5">Configuration</span>
              {savedConfigs.length > 0 && (
                <select value={selectedConfigId} onChange={(e) => handleConfigLoad(e.target.value)} className="px-2 py-1 rounded bg-[--color-surface-raised] border border-[--color-border-strong] text-xs text-[--color-text-primary] focus:outline-none focus:border-orange-500 appearance-none cursor-pointer" disabled={isActive}>
                  <option value="">— load saved config —</option>
                  {savedConfigs.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
                </select>
              )}
            </div>

            <div className="grid grid-cols-2">
              <div className="flex flex-col gap-4 pr-6">
                <ConfigFieldGroup label="Strom" ids={['mix_latency', 'clock']} properties={tProps} values={configValues} onChange={cfgOnChange} />
                <ConfigFieldGroup label="PGM" ids={['pgm_resolution', 'pgm_framerate', 'bitrate']} properties={tProps} values={configValues} onChange={cfgOnChange} />
              </div>
              <div className="flex flex-col gap-4 pl-6">
                <ConfigFieldGroup label="Multiviewer" ids={['multiview_resolution', 'multiview_framerate', 'multiview_bitrate', 'swap_pvw_pgm']} properties={tProps} values={configValues} onChange={cfgOnChange} />
                <ConfigFieldGroup label="Audio" ids={['num_aux_buses', 'num_groups', 'ebu_main']} properties={tProps} values={configValues} onChange={cfgOnChange} />
                <ConfigFieldGroup label="Picture in Picture" ids={['num_pips']} properties={tProps} values={configValues} onChange={cfgOnChange} />
              </div>
            </div>

          </div>
        </div>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// New production modal — name + template + initial source assignments
// ---------------------------------------------------------------------------

interface CreateModalProps {
  onClose: () => void
  onCreated: () => void
}

function defaultConfigValues(properties: TemplateProperty[]): Record<string, string | number | boolean> {
  return Object.fromEntries(properties.map((p) => [p.id, p.default]))
}

/**
 * State and creating for a new production (shared by Classic's "New
 * Production" modal and the new look's page, OL-116a #327). Nothing is written
 * until `create`, which writes the production in the same order in both looks.
 */
export function useNewProduction() {
  const { fetchAll } = useProductionsStore()
  const minInputsNoteId = useId()
  const sources = useSourcesStore((s) => s.sources)

  const [name, setName] = useState('')
  const [assignments, setAssignments] = useState<Record<string, string>>({})
  const [gfxAssignments, setGfxAssignments] = useState<Record<string, string>>({})
  const [outputList, setOutputList] = useState<string[]>([])
  const [airTimeLocal, setAirTimeLocal] = useState('')
  const [slotCount, setSlotCount] = useState(MIN_INPUTS)
  // Guest slots (open-live#381, studio#163): default 0, alongside Sources/Graphics/PiP.
  // One source id per slot, Slot 1 first.
  const [guestSlotSources, setGuestSlotSources] = useState<string[]>([])
  const guestSlotCount = guestSlotSources.length
  const [saving, setSaving] = useState(false)

  const [configValues, setConfigValues] = useState<Record<string, string | number | boolean>>(() =>
    defaultConfigValues(PRODUCTION_PROPERTIES)
  )
  const [savedConfigs, setSavedConfigs] = useState<ProductionConfig[]>([])
  const [selectedConfigId, setSelectedConfigId] = useState<string>('')
  const [saveAsConfig, setSaveAsConfig] = useState(false)
  const [configName, setConfigName] = useState('')

  const hasProperties = PRODUCTION_PROPERTIES.length > 0

  // Load saved configs on mount
  useEffect(() => {
    void productionConfigsApi.list().then(setSavedConfigs).catch(() => setSavedConfigs([]))
  }, [])

  function handleConfigSelect(cfgId: string) {
    setSelectedConfigId(cfgId)
    if (!cfgId) return
    const cfg = savedConfigs.find((c) => c._id === cfgId)
    if (cfg) setConfigValues({ ...cfg.values })
  }

  function handlePropertyChange(id: string, value: string | number | boolean) {
    setConfigValues((prev) => ({ ...prev, [id]: value }))
    setSelectedConfigId('') // deselect saved config when user edits manually
  }

  function setAssignment(index: number, sourceId: string) {
    setAssignments((prev) => ({ ...prev, [mixerInput(index)]: sourceId }))
  }

  /** Removes input row `index`; the rows below move up one. */
  function removeSlot(index: number) {
    setAssignments((prev) => {
      const n = { ...prev }
      for (let j = index; j < slotCount - 1; j++) {
        const next = mixerInput(j + 1)
        const curr = mixerInput(j)
        if (n[next]) { n[curr] = n[next] } else { delete n[curr] }
      }
      delete n[mixerInput(slotCount - 1)]
      return n
    })
    setSlotCount((c) => c - 1)
  }

  function setGraphic(dskInput: string, graphicId: string) {
    setGfxAssignments((prev) => ({ ...prev, [dskInput]: graphicId }))
  }

  function setGuestSlotCount(n: number) {
    setGuestSlotSources((cur) => n > cur.length ? [...cur, ...Array<string>(n - cur.length).fill(GUEST_SLOT_WHIP)] : cur.slice(0, n))
  }

  function setGuestSlotSource(index: number, sourceId: string) {
    setGuestSlotSources((cur) => cur.map((id, j) => j === index ? sourceId : id))
  }

  function setOutput(index: number, outputId: string) {
    setOutputList((prev) => prev.map((v, j) => j === index ? outputId : v))
  }

  function removeOutput(index: number) {
    setOutputList((prev) => prev.filter((_, j) => j !== index))
  }

  function addOutput() {
    setOutputList((prev) => [...prev, ''])
  }

  /** Whether anything was entered that `create` would save. */
  const dirty = name.trim() !== '' || airTimeLocal !== '' || slotCount !== MIN_INPUTS
    || Object.values(assignments).some(Boolean) || Object.values(gfxAssignments).some(Boolean)
    || outputList.length > 0 || guestSlotSources.length > 0 || saveAsConfig
    || JSON.stringify(configValues) !== JSON.stringify(defaultConfigValues(PRODUCTION_PROPERTIES))

  /** Creates the production. Resolves `false` when there is no name; rejects when a write fails. */
  async function create(): Promise<boolean> {
    if (!name.trim()) return false
    setSaving(true)
    try {
      if (saveAsConfig && configName.trim() && hasProperties) {
        await productionConfigsApi.create({
          name: configName.trim(),
          values: configValues,
        })
      }

      const prod = await productionsApi.create({ name: name.trim() })
      const airTimeIso = airTimeLocal ? new Date(airTimeLocal).toISOString() : undefined
      const updateBody: { values?: Record<string, string | number | boolean>; airTime?: string } = {}
      if (hasProperties && Object.keys(configValues).length > 0) updateBody.values = configValues
      if (airTimeIso) updateBody.airTime = airTimeIso
      if (Object.keys(updateBody).length > 0) await productionsApi.update(prod.id, updateBody)
      for (const [pad, sourceId] of Object.entries(assignments)) {
        if (sourceId) await productionsApi.assignSource(prod.id, { mixerInput: pad, sourceId })
      }
      for (const [dskInput, graphicId] of Object.entries(gfxAssignments)) {
        if (graphicId) await productionsApi.assignGraphic(prod.id, { dskInput, graphicId } as ProductionGraphicAssignment)
      }
      for (const outputId of outputList) {
        if (outputId) await productionsApi.assignOutput(prod.id, outputId)
      }
      for (const [i, sourceId] of guestSlotSources.slice(0, guestSlotsAvailable(slotCount)).entries()) {
        await productionsApi.assignSource(prod.id, {
          mixerInput: guestSlotMixerInput(i),
          sourceId,
          returnFeed: { synced: 'program-minus' },
        })
      }
      await fetchAll()
      return true
    } finally {
      setSaving(false)
    }
  }

  return {
    minInputsNoteId, sources, name, setName, airTimeLocal, setAirTimeLocal,
    slotCount, setSlotCount, assignments, setAssignment, removeSlot,
    gfxAssignments, setGraphic,
    guestSlotSources, guestSlotCount, setGuestSlotCount, setGuestSlotSource,
    outputList, setOutput, removeOutput, addOutput,
    configValues, handlePropertyChange, savedConfigs, selectedConfigId, handleConfigSelect,
    saveAsConfig, setSaveAsConfig, configName, setConfigName, hasProperties, tProps: PRODUCTION_PROPERTIES,
    saving, dirty, create,
  }
}

function CreateProductionModal({ onClose, onCreated }: CreateModalProps) {
  const {
    minInputsNoteId, sources, name, setName, airTimeLocal, setAirTimeLocal,
    slotCount, setSlotCount, assignments, setAssignment, removeSlot,
    gfxAssignments, setGraphic,
    guestSlotSources, guestSlotCount, setGuestSlotCount, setGuestSlotSource,
    outputList, setOutput, removeOutput, addOutput,
    configValues, handlePropertyChange, savedConfigs, selectedConfigId, handleConfigSelect,
    saveAsConfig, setSaveAsConfig, configName, setConfigName, hasProperties, tProps,
    saving, create,
  } = useNewProduction()

  async function handleCreate() {
    if (await create()) onCreated()
  }

  return (
    <Modal
      open
      title="New Production"
      onClose={onClose}
      className="max-w-6xl"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="active" onClick={() => void handleCreate()} disabled={!name.trim() || (saveAsConfig && !configName.trim()) || saving}>
            {saving ? 'Creating…' : 'Create'}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">

        {/* Two-column split: left = General+Sources+Graphics+Outputs, right = Configuration */}
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] divide-x divide-[--color-border]">

          {/* Col 1: Setup (General · Sources · Graphics · Outputs) */}
          <div className="flex flex-col gap-4 pr-8">

            <div className="w-fit border-b border-orange-500 pb-1.5">
              <span className="text-sm uppercase tracking-wider text-orange-500">Setup</span>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs uppercase tracking-wider text-orange-500">General</span>
              <div className="flex flex-col gap-2">
                <div>
                  <div className="flex items-center gap-1 mb-1">
                    <label className="text-xs text-[--color-text-muted]">Name</label>
                    <InfoTip text="The name of this production, displayed in the productions list." />
                  </div>
                  <input type="text" value={name} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !saving) void handleCreate() }} placeholder="Evening News — May 1" className={inputCls} />
                </div>
                <div>
                  <div className="flex items-center gap-1 mb-1">
                    <label className="text-xs text-[--color-text-muted]">Air Time <span className="font-normal normal-case">(optional)</span></label>
                    <InfoTip text="Optional scheduled air time. An 'On Air' badge appears on the production card once this time is reached." />
                  </div>
                  <input type="datetime-local" value={airTimeLocal} onChange={(e) => setAirTimeLocal(e.target.value)} className={`${selectCls} [color-scheme:dark]`} />
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1">
                <span className="text-xs uppercase tracking-wider text-orange-500">Sources</span>
                <InfoTip text="Camera feeds and other inputs assigned to mixer slots. Each source connects to a video input on the vision mixer." />
              </div>
              {sources.length === 0 ? (
                <p className="text-xs text-[--color-text-muted] py-1">No sources available.</p>
              ) : (
                <>
                  <div className="flex flex-col gap-2">
                    {Array.from({ length: slotCount }, (_, i) => (
                      <SlotRow key={i} index={i} currentSourceId={assignments[mixerInput(i)] ?? ''} excludeIds={guestSlotSources} canRemove={slotCount > MIN_INPUTS} removeDisabledReasonId={minInputsNoteId}
                        onChange={(sourceId) => setAssignment(i, sourceId)}
                        onRemove={() => removeSlot(i)}
                      />
                    ))}
                  </div>
                  <MinInputsNote id={minInputsNoteId} slotCount={slotCount} />
                  {slotCount < MAX_INPUTS - guestSlotCount && (
                    <button type="button" onClick={() => setSlotCount((c) => c + 1)} className="text-xs text-[--color-accent] hover:opacity-80 text-left transition-opacity">+ New Input</button>
                  )}
                </>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1">
                <span className="text-xs uppercase tracking-wider text-orange-500">Graphics (DSK)</span>
                <InfoTip text="Downstream Keyers composite graphic overlays over the programme output after the vision mixer." />
              </div>
              <div className="flex flex-col gap-2">
                {DSK_SLOTS.map((dskInput) => (
                  <GfxSlotRow key={dskInput} dskInput={dskInput} currentGraphicId={gfxAssignments[dskInput] ?? ''} onChange={(graphicId) => setGraphic(dskInput, graphicId)} />
                ))}
              </div>
            </div>

            <GuestSlotsField
              slots={guestSlotSources}
              maxAvailable={guestSlotsAvailable(slotCount)}
              usedSourceIds={Object.values(assignments).filter(Boolean)}
              onCountChange={setGuestSlotCount}
              onSourceChange={setGuestSlotSource}
            />

            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1">
                <span className="text-xs uppercase tracking-wider text-orange-500">Outputs</span>
                <InfoTip text={OUTPUTS_INFO} />
              </div>
              <div className="flex flex-col gap-2">
                {outputList.map((id, i) => (
                  <OutputSlotRow key={i} value={id} slotIndex={i} usedIds={outputList} canRemove={true} onChange={(newId) => setOutput(i, newId)} onRemove={() => removeOutput(i)} />
                ))}
                <button type="button" onClick={addOutput} className="text-xs text-[--color-accent] hover:opacity-80 text-left transition-opacity">+ New Output</button>
              </div>
            </div>

          </div>

          {/* Col 2: Configuration (Strom · PGM | Multiviewer · Audio · PiP) */}
          {hasProperties && (
            <div className="flex flex-col gap-4 pl-8">

              <div className="flex items-center gap-3">
                <span className="text-sm uppercase tracking-wider text-orange-500 border-b border-orange-500 pb-0.5">Configuration</span>
                <select value={selectedConfigId} onChange={(e) => handleConfigSelect(e.target.value)} className="px-2 py-1 rounded bg-[--color-surface-raised] border border-[--color-border-strong] text-xs text-[--color-text-primary] focus:outline-none focus:border-orange-500 appearance-none cursor-pointer">
                  <option value="">— load saved config —</option>
                  {savedConfigs.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
                </select>
                <label className="flex items-center gap-1.5 cursor-pointer select-none shrink-0">
                  <span className="text-xs text-[--color-text-muted]">Save</span>
                  <input type="checkbox" checked={saveAsConfig} onChange={(e) => setSaveAsConfig(e.target.checked)} className="accent-orange-500" />
                </label>
              </div>
              {saveAsConfig && (
                <input type="text" value={configName} onChange={(e) => setConfigName(e.target.value)} placeholder="Config name, e.g. HD Standard" className={inputCls} />
              )}

              <div className="grid grid-cols-2">
                <div className="flex flex-col gap-4 pr-6">
                  <ConfigFieldGroup label="Strom" ids={['mix_latency', 'clock']} properties={tProps} values={configValues} onChange={handlePropertyChange} />
                  <ConfigFieldGroup label="PGM" ids={['pgm_resolution', 'pgm_framerate', 'bitrate']} properties={tProps} values={configValues} onChange={handlePropertyChange} />
                </div>
                <div className="flex flex-col gap-4 pl-6">
                  <ConfigFieldGroup label="Multiviewer" ids={['multiview_resolution', 'multiview_framerate', 'multiview_bitrate', 'swap_pvw_pgm']} properties={tProps} values={configValues} onChange={handlePropertyChange} />
                  <ConfigFieldGroup label="Audio" ids={['num_aux_buses', 'num_groups', 'ebu_main']} properties={tProps} values={configValues} onChange={handlePropertyChange} />
                  <ConfigFieldGroup label="Picture in Picture" ids={['num_pips']} properties={tProps} values={configValues} onChange={handlePropertyChange} />
                </div>
              </div>

            </div>
          )}

        </div>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Productions panel
// ---------------------------------------------------------------------------

/**
 * Message for a failed activate/deactivate. A fetch that rejects without an
 * HTTP response (Safari: "TypeError: Load failed") does not mean the backend
 * stopped: deactivation keeps running server-side, so say so instead of
 * inviting an immediate retry. An accepted activation that went back to
 * inactive names the production and the backend's reason when it sent one
 * (studio#394).
 */
function statusErrorMessage(err: unknown, action: 'activate' | 'deactivate', name = 'The production'): string {
  if (err instanceof ActivationFailedError) {
    if (err.timedOut) {
      return `${name} did not start within ${Math.round(ACTIVATION_POLL_TIMEOUT_MS / 1000)} seconds. It may still be starting; check its status before trying again.`
    }
    return err.reason ? `${name} did not start: ${err.reason}` : `${name} did not start.`
  }
  if (err instanceof ApiError) return err.message
  const verb = action === 'activate' ? 'activating' : 'deactivating'
  return `Lost contact with the server while ${verb}. It may still finish; check the production's status before trying again.`
}

/**
 * The copy buttons of a running production (studio#241): WHIP in per input,
 * the program's WHEP address and each output's address. Shared by Classic's
 * list and the new-look control room (OL-115).
 */
export function ProductionEndpointPills({ production, outputs, stromHost }: { production: Production; outputs: readonly ApiOutput[]; stromHost?: string }) {
  // The new look writes the labels in sentence case (OL-137 part 4, #406);
  // Classic's stay as they were. The addresses are the same.
  const isNewLook = useLook() === 'new'
  const IN = isNewLook ? 'in' : 'IN'
  const OUT = isNewLook ? 'out' : 'OUT'
  return (
    <>
      {production.whipEndpoints?.filter((ep) => !production.sources.some((s) => s.mixerInput === ep.mixerInput && isGuestSlotAssignment(s))).map((ep) => {
        const idx = /(\d+)$/.exec(ep.mixerInput)?.[1]
        return (
          <InlineCopyButton
            key={ep.mixerInput}
            label={`WHIP ${IN}: Input ${idx !== undefined ? parseInt(idx, 10) + 1 : ep.mixerInput}`}
            value={ep.url}
          />
        )
      })}
      {production.pgmWhepEndpoint && (
        <InlineCopyButton label={isNewLook ? 'WHEP out: Program' : 'WHEP OUT: PGM'} value={production.pgmWhepEndpoint} />
      )}
      {production.outputAssignments?.flatMap((a) => {
        const out = outputs.find((o) => o.id === a.outputId)
        if (!out || out.outputType === 'whep' || !out.url) return []
        // A caller output: where Strom sends it, without the passphrase.
        // A listener or relay output: the address viewers dial (listener
        // falls back to the Strom host); nothing to copy while unknown.
        const dial = srtDirection(out.url) === 'caller'
          ? stripPassphrase(out.url)
          : dialInAddress(out.url, out.connect, stromHost)
        if (!dial) return []
        return [<InlineCopyButton key={a.outputId} label={`SRT ${OUT}: ${out.name}`} value={dial} />]
      })}
      {production.whepOutputUrls?.map((w) => {
        const out = outputs.find((o) => o.id === w.outputId)
        return <InlineCopyButton key={w.outputId} label={`WHEP ${OUT}: ${out?.name ?? 'Output'}`} value={w.url} />
      })}
    </>
  )
}

export function ProductionsPanel() {
  // Phone tier (<768px): read-only. Hide every state-mutating control (#105).
  const isPhone = useIsPhone()
  const isNewLook = useLook() === 'new'
  const { productions, isLoading, removeProduction, updateStatus, fetchAll, pendingStatus } = useProductionsStore()
  const { activeProductionId, setActiveProduction } = useProductionStore()
  const outputs = useOutputsStore((s) => s.outputs)
  const navigate = useNavigate()
  // Items a config restore left without a secret (studio#266): a production
  // that uses one warns before activation until the secret is set.
  const sources = useSourcesStore((s) => s.sources)
  const storageConnections = useStorageStore((s) => s.connections)
  const intercomStatus = useIntercomConnectionStore((s) => s.status)
  const pendingSecrets = usePendingSecretsStore((s) => s.items)
  const prunePendingSecrets = usePendingSecretsStore((s) => s.prune)
  useEffect(() => {
    prunePendingSecrets({ sources, outputs, storage: storageConnections, intercom: intercomStatus })
  }, [prunePendingSecrets, sources, outputs, storageConnections, intercomStatus])

  const fetchSources = useSourcesStore((s) => s.fetchAll)
  const fetchGraphics = useGraphicsStore((s) => s.fetchAll)
  const fetchOutputs = useOutputsStore((s) => s.fetchAll)

  const [stromHost, setStromHost] = useState<string | undefined>(undefined)


  const hasActiveProductions = productions.some((p) => p.status === 'active')

  useEffect(() => {
    void fetchAll()
    void fetchSources()
    void fetchGraphics()
    void fetchOutputs()
    void serverInfoApi.get().then((info) => setStromHost(info.stromHost)).catch(() => {})
  }, [fetchAll, fetchSources, fetchGraphics, fetchOutputs])

  useEffect(() => {
    // Poll at 5s when there are active productions (to catch subscriber drops quickly),
    // 15s otherwise
    const interval = hasActiveProductions ? 5000 : 15000
    const id = setInterval(() => void fetchAll(), interval)
    return () => clearInterval(id)
  }, [fetchAll, hasActiveProductions])

  // Ticks every second so on-air pills update in real time
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  const [addOpen, setAddOpen] = useState(false)
  const [optionsId, setOptionsId] = useState<string | null>(null)
  /** The section the new-look options page opens at (the control room's ready check, OL-115). */
  const [optionsSection, setOptionsSection] = useState<OptionsSectionId | undefined>(undefined)
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null)
  const [saveFileId, setSaveFileId] = useState<string | null>(null)
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [deactivateTarget, setDeactivateTarget] = useState<Production | null>(null)
  const [statusError, setStatusError] = useState<{ prodId: string; message: string } | null>(null)

  // Control room in the new-look menu always goes back to the list, also from
  // Production options or New production (OL-124a, #368). Unsaved changes
  // there have already been asked about by useUnsavedChangesGuard.
  useOnControlRoomList(() => {
    setOptionsId(null)
    setAddOpen(false)
  })

  async function handleDelete(id: string) {
    await removeProduction(id)
    if (activeProductionId === id) setActiveProduction(null)
    setDeleteTargetId(null)
  }

  function handleDeactivateClick(id: string) {
    const prod = productions.find((p) => p.id === id) ?? null
    setDeactivateTarget(prod)
  }

  const optionsProd = optionsId ? productions.find((p) => p.id === optionsId) : null
  const deleteTarget = deleteTargetId ? productions.find((p) => p.id === deleteTargetId) : null
  const saveFileProd = saveFileId ? productions.find((p) => p.id === saveFileId) : null

  /** Clears the row's error when its production is activated or deactivated again (or dismissed). */
  const clearStatusError = (id: string) => setStatusError((e) => (e?.prodId === id ? null : e))

  function activate(id: string) {
    clearStatusError(id)
    const name = productions.find((p) => p.id === id)?.name
    // Only a production that reached `active` becomes the selected one: a
    // failed activation rejects (studio#394) and shows the error on its row.
    updateStatus(id, 'active')
      .then(() => setActiveProduction(id))
      .catch((err: unknown) => setStatusError({ prodId: id, message: statusErrorMessage(err, 'activate', name) }))
  }

  function missingSecretsOf(prod: Production) {
    return productionMissingSecrets(prod, pendingSecrets, { sources, outputs, storage: storageConnections, intercom: intercomStatus })
  }

  // Dialogs both looks use (the control room asks before deactivating as Classic does, #318 item 7).
  // Shared by both looks' Deactivate dialog: the logic is the same in each.
  const cancelDeactivate = () => setDeactivateTarget(null)
  const cancelDelete = () => setDeleteTargetId(null)
  function confirmDeactivate(target: Production) {
    const id = target.id
    setDeactivateTarget(null)
    clearStatusError(id)
    updateStatus(id, 'inactive')
      .then(() => {
        if (useProductionStore.getState().activeProductionId === id) setActiveProduction(null)
      })
      .catch((err: unknown) => {
        setStatusError({ prodId: id, message: statusErrorMessage(err, 'deactivate') })
        void fetchAll()
      })
  }

  const sharedDialogs = (
    <>
      {/* Deactivate confirmation modal. New look (OL-124c, #370): same question, count and buttons in NlDialog; Cancel has focus. */}
      {deactivateTarget && (isNewLook ? (
        <NlDialog
          title="Deactivate production"
          onCancel={cancelDeactivate}
          actions={<>
            <NlButton autoFocus onClick={cancelDeactivate}>Cancel</NlButton>
            <NlButton variant="primary" onClick={() => confirmDeactivate(deactivateTarget)}>Deactivate</NlButton>
          </>}
        >
          <p className="m-0 text-[var(--nl-text)]">
            Deactivate <span className="font-semibold">{deactivateTarget.name}</span>? This will stop the live production.
          </p>
          <p className="m-0">
            Active users: <span className={(deactivateTarget.subscriberCount ?? 0) > 0 ? 'font-semibold text-[var(--nl-warning)]' : ''}>{deactivateTarget.subscriberCount ?? 0}</span>
          </p>
        </NlDialog>
      ) : (
        <Modal open title="Deactivate Production" onClose={cancelDeactivate} className="max-w-sm">
          <div className="flex flex-col gap-4">
            <p className="text-sm text-[--color-text-primary]">
              Deactivate <span className="font-semibold">{deactivateTarget.name}</span>? This will stop the live production.
            </p>
            <p className="text-sm text-[--color-text-secondary]">
              Active users: <span className={(deactivateTarget.subscriberCount ?? 0) > 0 ? 'font-semibold text-orange-400' : ''}>{deactivateTarget.subscriberCount ?? 0}</span>
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={cancelDeactivate}>Cancel</Button>
              <Button variant="danger" onClick={() => confirmDeactivate(deactivateTarget)}>
                Deactivate
              </Button>
            </div>
          </div>
        </Modal>
      ))}

      {/* Delete confirmation modal */}
      {deleteTarget && (isNewLook ? (
        <NlDialog
          title="Delete production"
          onCancel={cancelDelete}
          actions={<>
            <NlButton autoFocus onClick={cancelDelete}>Cancel</NlButton>
            <NlButton variant="primary" onClick={() => void handleDelete(deleteTarget.id)}>Delete</NlButton>
          </>}
        >
          <p className="m-0 text-[var(--nl-text)]">
            Delete <span className="font-semibold">{deleteTarget.name}</span>? This cannot be undone.
          </p>
        </NlDialog>
      ) : (
        <Modal open title="Delete Production" onClose={cancelDelete} className="max-w-sm">
          <div className="flex flex-col gap-4">
            <p className="text-sm text-[--color-text-primary]">
              Delete <span className="font-semibold">{deleteTarget.name}</span>? This cannot be undone.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={cancelDelete}>Cancel</Button>
              <Button variant="danger" onClick={() => void handleDelete(deleteTarget.id)}>Delete</Button>
            </div>
          </div>
        </Modal>
      ))}

      {/* Restore from file (studio#266) */}
      {restoreOpen && <RestoreConfigDialog onClose={() => setRestoreOpen(false)} />}

      {/* Save to file (studio#265) */}
      {saveFileProd && (
        <SaveProductionDialog production={saveFileProd} onClose={() => setSaveFileId(null)} />
      )}

    </>
  )

  // New look (OL-116a, #327): Production options and New production are a
  // page with sections in place of the list, not a modal. The list itself is
  // the control room (OL-115, #318). Classic is unchanged.
  const newLookPage = optionsProd
    ? <NlProductionOptionsPage key={optionsProd.id} production={optionsProd} initialSection={optionsSection} onClose={() => setOptionsId(null)} />
    : addOpen
      ? <NlNewProductionPage onClose={() => setAddOpen(false)} onCreated={() => { setAddOpen(false); void fetchAll() }} />
      : (
        <>
          <NlControlRoom
            productions={productions}
            outputs={outputs}
            pendingStatus={pendingStatus}
            isPhone={isPhone}
            isLoading={isLoading}
            stromHost={stromHost}
            statusError={statusError}
            onDismissStatusError={clearStatusError}
            missingSecretsOf={missingSecretsOf}
            onNew={() => setAddOpen(true)}
            onRestore={() => setRestoreOpen(true)}
            onOptions={(id, section) => { setOptionsSection(section); setOptionsId(id) }}
            onActivate={activate}
            onDeactivate={handleDeactivateClick}
            onSaveFile={setSaveFileId}
            onDelete={setDeleteTargetId}
          />
          {sharedDialogs}
        </>
      )

  const panel = (
    <div className="flex flex-col gap-3">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs text-[--color-text-muted] font-mono">
            {productions.length} productions
          </span>
          {isLoading && <span className="text-xs text-[--color-accent]">Refreshing…</span>}
        </div>
        {!isPhone && (
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setRestoreOpen(true)}>Restore from file</Button>
            <Button size="sm" variant="active" onClick={() => setAddOpen(true)}>+ New Production</Button>
          </div>
        )}
      </div>

      {/* Production list */}
      <div className="flex flex-col gap-2">
        {[...productions].sort((a, b) => a.name.localeCompare(b.name)).map((prod) => {
          const pending = pendingStatus[prod.id]
          const isActive = prod.status === 'active'
          const isActivating = prod.status === 'activating' || pending === 'activate'
          // Excludes guest slots (returnFeed assignments) — they are not camera/source inputs.
          const assignedCount = prod.sources.filter((s) => !isGuestSlotAssignment(s)).length
          const airStartMs = prod.airTime ? new Date(prod.airTime).getTime() : null
          const programMode = getProgramMode(airStartMs, now)
          const isOnAir = programMode === 'onair'
          const missingSecrets = !isActive && !isActivating
            ? missingSecretsOf(prod)
            : []

          // Idle countdown — driven entirely by backend-supplied expiry timestamp
          const idleRemainingMs = isActive && prod.idleExpiresAt != null ? Math.max(0, prod.idleExpiresAt - now) : null
          const idleRemainingSec = idleRemainingMs !== null ? Math.ceil(idleRemainingMs / 1000) : null
          const isDeactivating = idleRemainingMs === 0 || pending === 'deactivate'
          const idleCountdown = idleRemainingSec !== null && !isDeactivating
            ? `${Math.floor(idleRemainingSec / 60)}:${String(idleRemainingSec % 60).padStart(2, '0')}`
            : null

          return (
            <div
              key={prod.id}
              className={`flex items-center gap-3 px-4 py-3 rounded border transition-colors ${
                isActivating
                  ? 'bg-[--color-surface-3] border-[--color-border] cursor-not-allowed'
                  : isActive
                  ? 'bg-[--color-surface-3] border-[--color-accent] hover:border-orange-400 cursor-pointer'
                  : 'bg-[--color-surface-3] border-[--color-border] hover:border-orange-500 cursor-pointer'
              }`}
              onClick={() => {
                if (isActivating || isDeactivating) return
                if (isActive) void navigate(`/studio?production=${prod.id}`)
                // Phone tier: opening the options/config modal would expose a
                // state-mutating form, so inactive rows are inert at <768px (#105).
                else if (!isPhone) { setOptionsSection(undefined); setOptionsId(prod.id) }
              }}
            >
              <StatusDot
                color={isActive ? 'red' : isActivating ? 'yellow' : 'gray'}
                pulse={isActivating || isDeactivating}
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-[--color-text-primary] truncate">
                    {prod.name}
                  </span>
                  {!isActive && !isActivating && prod.autoDeactivated && (
                    <span className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-widest bg-zinc-700 text-zinc-400 border border-zinc-600 leading-none">
                      <svg width="7" height="7" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="shrink-0">
                        <path d="M12 2a10 10 0 1 0 0 20A10 10 0 0 0 12 2zm.75 5.25v5.5l4 2.25-.75 1.25-4.5-2.75V7.25h1.25z"/>
                      </svg>
                      Idle timeout
                    </span>
                  )}
                  {isActive && isOnAir && (
                    <span className="shrink-0 inline-flex items-center justify-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-widest bg-red-600 text-white leading-none">
                      <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse shrink-0" />
                      On Air
                    </span>
                  )}
                  {isActive && (
                    <span className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-widest bg-zinc-700 text-zinc-300 leading-none">
                      <svg width="8" height="8" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="shrink-0">
                        <circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/>
                      </svg>
                      {prod.subscriberCount ?? 0}
                    </span>
                  )}
                  {isActive && idleRemainingSec !== null && idleRemainingSec <= 60 && (prod.subscriberCount ?? 0) === 0 && (
                    <span className="shrink-0 inline-flex items-center justify-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-widest bg-amber-600 text-white leading-none font-mono">
                      <svg width="8" height="8" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
                        <circle cx="12" cy="12" r="9" stroke="white" strokeWidth="2.5"/>
                        <path d="M12 7v5l3 3" stroke="white" strokeWidth="2.5" strokeLinecap="round"/>
                      </svg>
                      {isDeactivating ? 'De-activating…' : `IDLE: De-activating in ${idleCountdown}`}
                    </span>
                  )}
                  {prod.deletionWarnings && prod.deletionWarnings.length > 0 && (() => {
                    const byType = prod.deletionWarnings!.reduce<Record<string, string[]>>((acc, w) => {
                      ;(acc[w.type] ??= []).push(w.name)
                      return acc
                    }, {})
                    return (
                      <Tooltip
                        className="shrink-0 text-yellow-400 cursor-default"
                        content={
                          <div className="bg-zinc-800 border border-zinc-600 rounded px-3 py-2 text-xs text-left shadow-lg w-56">
                            <p className="font-semibold text-white mb-1.5">The following have been deleted:</p>
                            {byType['source'] && byType['source'].map((n, i) => (
                              <p key={i} className="text-zinc-200">
                                {i === 0 && <span className="text-zinc-400 uppercase tracking-wider text-[10px]">Sources: </span>}
                                {i > 0 && <span className="text-zinc-400 uppercase tracking-wider text-[10px] invisible">Sources: </span>}
                                {n}
                              </p>
                            ))}
                            {byType['output'] && byType['output'].map((n, i) => (
                              <p key={i} className="text-zinc-200">
                                {i === 0 && <span className="text-zinc-400 uppercase tracking-wider text-[10px]">Outputs: </span>}
                                {i > 0 && <span className="text-zinc-400 uppercase tracking-wider text-[10px] invisible">Outputs: </span>}
                                {n}
                              </p>
                            ))}
                            {byType['graphic'] && byType['graphic'].map((n, i) => (
                              <p key={i} className="text-zinc-200">
                                {i === 0 && <span className="text-zinc-400 uppercase tracking-wider text-[10px]">Graphics: </span>}
                                {i > 0 && <span className="text-zinc-400 uppercase tracking-wider text-[10px] invisible">Graphics: </span>}
                                {n}
                              </p>
                            ))}
                          </div>
                        }
                      >
                        <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4" aria-label="Deletion warning">
                          <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
                        </svg>
                      </Tooltip>
                    )
                  })()}
                  {isActive && prod.activationWarnings && prod.activationWarnings.length > 0 && (
                    <Tooltip
                      className="shrink-0 text-amber-400 cursor-default"
                      content={
                        <div className="bg-zinc-800 border border-zinc-600 rounded px-3 py-2 text-xs text-left shadow-lg w-56">
                          <p className="font-semibold text-white mb-1.5">Activation warnings:</p>
                          {prod.activationWarnings.map((w, i) => (
                            <p key={i} className="text-zinc-200">
                              {w.message}
                            </p>
                          ))}
                        </div>
                      }
                    >
                      <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4" aria-label="Activation warning">
                        <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
                      </svg>
                    </Tooltip>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-1.5 min-w-0">
                  <span className="text-xs text-[--color-text-muted] truncate">
                    {assignedCount > 0 ? `${assignedCount} ${assignedCount === 1 ? 'source' : 'sources'}` : 'No sources'}
                  </span>
                  {/* Guest-slot WHIP endpoints are excluded — guests connect via their
                      per-invite guest-page link (Guests panel), not this manual-WHIP
                      copy affordance meant for regular "WHIP Input" sources. */}
                  {isActive && <ProductionEndpointPills production={prod} outputs={outputs} stromHost={stromHost} />}
                </div>
                {!isActive && recordingOutputMissing(prod.sources, (prod.outputAssignments ?? []).map((a) => a.outputId), outputs) && (
                  <p role="alert" className="text-xs text-amber-400 mt-0.5">{RECORD_NO_OUTPUT_WARNING}</p>
                )}
                {missingSecrets.length > 0 && (
                  <p role="alert" className="text-xs text-amber-400 mt-0.5" title={missingSecretsMessage(missingSecrets)}>
                    Set before going live:{' '}
                    {missingSecrets.map((m, i) => (
                      <span key={`${m.kind}:${m.id}`}>
                        {i > 0 && '; '}
                        <Link to={editLink(m.kind, m.id)} onClick={(e) => e.stopPropagation()} className="underline hover:text-orange-400">
                          {m.name}
                        </Link>
                        {' '}({m.fields.map((f) => secretLabel(f, m.kind)).join(', ')})
                      </span>
                    ))}
                  </p>
                )}
                {statusError?.prodId === prod.id && (
                  <div role="alert" className="flex items-start gap-2 text-xs text-red-400 mt-0.5">
                    <span className="min-w-0">{statusError.message}</span>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); clearStatusError(prod.id) }}
                      aria-label={`Dismiss error for ${prod.name}`}
                      className="shrink-0 underline text-[--color-text-muted] hover:text-[--color-text-primary]"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
              <div className="flex gap-2 shrink-0">
                {isActive && (
                  <Link
                    to={`/studio?production=${prod.id}`}
                    onClick={(e) => { e.stopPropagation(); if (isDeactivating) e.preventDefault() }}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium border transition-colors ${isDeactivating ? 'opacity-40 pointer-events-none bg-[--color-accent]/10 text-[--color-accent] border-[--color-accent]/30' : 'bg-[--color-accent]/10 text-[--color-accent] border-[--color-accent]/30 hover:bg-[--color-accent]/20'}`}
                  >
                    <svg width="12" height="12" viewBox="0 2 24 24" fill="none" aria-hidden="true">
                      <rect x="3" y="8" width="18" height="13" rx="1.5" stroke="var(--color-accent)" strokeWidth="1.5" />
                      <path d="M3 12h18" stroke="var(--color-accent)" strokeWidth="1.5" />
                      <path d="M7 8L5 12" stroke="var(--color-accent)" strokeWidth="1.5" strokeLinecap="round" />
                      <path d="M11 8L9 12" stroke="var(--color-accent)" strokeWidth="1.5" strokeLinecap="round" />
                      <path d="M15 8l-2 4" stroke="var(--color-accent)" strokeWidth="1.5" strokeLinecap="round" />
                      <path d="M19 8l-2 4" stroke="var(--color-accent)" strokeWidth="1.5" strokeLinecap="round" />
                    </svg>
                    Studio
                  </Link>
                )}
                {/* Read-only shortcut to this production's recordings (studio#220). */}
                <Link
                  to={`/setup?tab=recordings&production=${encodeURIComponent(prod.id)}`}
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center px-2 py-1 rounded text-xs font-medium text-[--color-text-muted] hover:text-orange-500 hover:bg-[--color-surface-raised] transition-colors"
                >
                  Recordings
                </Link>
                {/* Phone tier (<768px): hide state-mutating controls
                    (activate/deactivate, options/config, delete). The read-only
                    Studio link and status stay glanceable (#105). */}
                {!isPhone && (isActive ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={isActivating || isDeactivating}
                    onClick={(e) => { e.stopPropagation(); handleDeactivateClick(prod.id) }}
                    className="text-orange-500 hover:text-orange-400 border-transparent"
                  >
                    {isDeactivating ? 'De-activating…' : 'Deactivate'}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={isActivating || isDeactivating}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (!isActivating) activate(prod.id)
                    }}
                    className="text-orange-500 hover:text-orange-400 border-transparent"
                  >
                    {isActivating ? 'Activating...' : 'Activate'}
                  </Button>
                ))}
                {!isPhone && (
                <>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={(e) => { e.stopPropagation(); setOptionsSection(undefined); setOptionsId(prod.id) }}
                  disabled={isActivating || isDeactivating}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5" aria-hidden="true">
                    <path d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28Z" />
                    <path d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
                  </svg>
                  Options
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={(e) => { e.stopPropagation(); setSaveFileId(prod.id) }}
                >
                  Save to file
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={(e) => { e.stopPropagation(); setDeleteTargetId(prod.id) }}
                  disabled={isActive || isActivating}
                  className="text-white hover:text-red-400"
                  title={isActive ? 'Deactivate production before deleting' : undefined}
                >
                  Delete
                </Button>
                </>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {/* Create modal */}
      {addOpen && (
        <CreateProductionModal
          onClose={() => setAddOpen(false)}
          onCreated={() => { setAddOpen(false); void fetchAll() }}
        />
      )}

      {sharedDialogs}

      {/* Options modal */}
      {optionsProd && (
        <ProductionOptionsModal
          production={optionsProd}
          onClose={() => setOptionsId(null)}
        />
      )}
    </div>
  )

  return <ByLook classic={panel} newLook={newLookPage} />
}

// ---------------------------------------------------------------------------
// Small badge showing mixerInput → source name
// ---------------------------------------------------------------------------

const VIRTUAL_SOURCE_NAMES: Record<string, string> = {
  'Whip': 'WHIP',
  '__test1__': 'Pinwheel',
  '__test2__': 'Colors',
}

/** Label of an assignment whose source no longer exists (studio#260). */
function missingSourceLabel(sourceId: string): string {
  return `Missing source (${sourceId})`
}


export function GuestSlotBadge({ slotIndex, sourceId }: { slotIndex: number; sourceId: string }) {
  const sources = useSourcesStore((s) => s.sources)
  const name = sources.find((src) => src.id === sourceId)?.name ?? VIRTUAL_SOURCE_NAMES[sourceId] ?? sourceId
  const look = useLook()
  if (look === 'new') {
    return (
      <div className="flex items-center gap-2 text-[13px]">
        <span className="text-xs text-[var(--nl-text-muted)]">Slot {slotIndex + 1}</span>
        <span className="text-[var(--nl-text)]">{name}</span>
        {isReturnOnlySlot(sourceId, sources) && <span className="text-xs text-[var(--nl-text-muted)]">return only</span>}
      </div>
    )
  }
  return (
    <div className="flex items-center gap-1.5 text-xs">
      <span className="text-[--color-text-muted]">Slot {slotIndex + 1}</span>
      <span className="text-[--color-text-primary]">{name}</span>
      {isReturnOnlySlot(sourceId, sources) && <span className="text-[--color-text-muted] italic">return only</span>}
    </div>
  )
}

export function SourceAssignmentBadge({ assignment }: { assignment: { sourceId: string; mixerInput: string } }) {
  const source = useSourcesStore((s) => s.sources.find((src) => src.id === assignment.sourceId))
  const virtualName = VIRTUAL_SOURCE_NAMES[assignment.sourceId]
  const look = useLook()
  if (look === 'new') {
    if (!source && !virtualName) {
      return (
        <div className="flex items-center gap-1.5 text-[13px]">
          <NlWarningMark />
          <span className="text-[var(--nl-warning)]">{missingSourceLabel(assignment.sourceId)}</span>
        </div>
      )
    }
    return (
      <div className="flex items-center gap-1.5 text-[13px]">
        <span className="text-[var(--nl-text)]">{source?.name ?? virtualName}</span>
      </div>
    )
  }
  if (!source && !virtualName) {
    return (
      <div className="flex items-center gap-1.5 text-xs">
        <span className="text-red-400">{missingSourceLabel(assignment.sourceId)}</span>
      </div>
    )
  }
  const name = source?.name ?? virtualName
  return (
    <div className="flex items-center gap-1.5 text-xs">
      <span className="text-[--color-text-primary]">{name}</span>
    </div>
  )
}
