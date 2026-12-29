import { useId, type KeyboardEvent, type ReactNode } from 'react'
import { NlButton, NlPanel, NlSelectField, NlTextField } from '@/components/new-look'
import type { PipConfig, PipTransforms } from '@/store/production.store'
import {
  CROP_HANDLES, CROP_HANDLE_ANCHORS, GRID_DIVISIONS, HANDLES, HANDLE_ANCHORS, ZONE_COLORS,
  useCropEditor, usePipEditor, type PipEditor,
} from '../pip-editor'
import { HideButton } from './panel-parts'
import { NEW_LOOK_PANEL_HELP } from '../panelHelp'

/**
 * New-look PiP editor (OL-113, #316), shown with `?look=new`. Same state and
 * commands as Classic's PipPanel (`usePipEditor`, `useCropEditor`): choose the
 * PiP, drag zones, sources, crop and zoom, border, background, lock and snap,
 * and the warning for a PiP without a background.
 *
 * It follows the panel's width (container queries): in a narrow panel the
 * settings sit under the picture, and from 640 px they move beside it (so a
 * 900 px panel always shows them side by side). Zones are fractions of the
 * frame, so where a zone ends up on the program does not depend on the panel
 * size. A focused zone moves with the arrow keys.
 */

const FIELDS = ['x', 'y', 'w', 'h'] as const
const FIELD_LABEL: Record<(typeof FIELDS)[number], string> = { x: 'X', y: 'Y', w: 'Width', h: 'Height' }

const gridLines = (prefix: string) => (
  <>
    {Array.from({ length: GRID_DIVISIONS - 1 }, (_, i) => i + 1).map((i) => (
      <div key={`${prefix}v${i}`} aria-hidden="true" style={{ position: 'absolute', top: 0, bottom: 0, left: `${(i / GRID_DIVISIONS) * 100}%`, width: 1, background: i % 3 === 0 ? 'rgba(139,92,246,0.4)' : 'rgba(139,92,246,0.15)', pointerEvents: 'none' }} />
    ))}
    {Array.from({ length: GRID_DIVISIONS - 1 }, (_, i) => i + 1).map((i) => (
      <div key={`${prefix}h${i}`} aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, top: `${(i / GRID_DIVISIONS) * 100}%`, height: 1, background: i % 3 === 0 ? 'rgba(139,92,246,0.4)' : 'rgba(139,92,246,0.15)', pointerEvents: 'none' }} />
    ))}
  </>
)

/** Picture on one side, settings on the other when the panel is wide enough; stacked otherwise. */
function Beside({ picture, settings, label }: { picture: ReactNode; settings: ReactNode; label: string }) {
  return (
    <section aria-label={label} data-testid="pip-beside" className="flex flex-col @[640px]:flex-row gap-3 min-w-0">
      <div className="flex-1 min-w-0 flex flex-col gap-2">{picture}</div>
      <div className="flex flex-col gap-2 min-w-0 @[640px]:w-[280px] @[640px]:shrink-0">{settings}</div>
    </section>
  )
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer select-none">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="w-4 h-4 cursor-pointer accent-[var(--nl-accent)]" />
      {label}
    </label>
  )
}

function SourceChips({ ed }: { ed: PipEditor }) {
  const zoneOf = (idx: number) => ed.draft.zones.findIndex((z) => z.sources.includes(idx))
  return (
    <div role="group" aria-label={ed.draft.zones.length === 0 ? 'Sources' : `Sources in zone ${ed.activeZoneIdx + 1}`} className="flex flex-col gap-1">
      <span className="text-xs font-medium text-[var(--nl-text-muted)]">
        {ed.draft.zones.length === 0 ? 'Sources (pick one to start a zone)' : `Sources in zone ${ed.activeZoneIdx + 1}`}
      </span>
      <div className="flex flex-wrap gap-1">
        {ed.inputSlots.map((slot) => {
          const asBg = ed.isUsedAsBg(slot.idx)
          const zone = zoneOf(slot.idx)
          const inOther = !ed.isInActiveZone(slot.idx) && zone >= 0
          return (
            <NlButton
              key={slot.idx}
              size="sm"
              selected={ed.isInActiveZone(slot.idx)}
              disabled={asBg}
              title={asBg ? 'Used as the background' : inOther ? `In zone ${zone + 1}; pick to move it here` : undefined}
              onClick={() => ed.handleSourceClick(slot.idx)}
            >
              {slot.name}{asBg ? ' · background' : inOther ? ` · zone ${zone + 1}` : ''}
            </NlButton>
          )
        })}
      </div>
    </div>
  )
}

function ZoneCanvas({ ed }: { ed: PipEditor }) {
  const onZoneKey = (e: KeyboardEvent<HTMLDivElement>, zIdx: number) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (!d || zIdx !== ed.activeZoneIdx) return
    e.preventDefault()
    ed.nudgeActiveZone(d[0]!, d[1]!)
  }
  return (
    <div
      ref={ed.canvasRef}
      className="relative select-none w-full rounded-[var(--nl-radius-control)]"
      style={{ aspectRatio: '16/9', background: 'var(--nl-field)', outline: '1px solid var(--nl-line)', overflow: 'visible' }}
    >
      {ed.draft.zones.map((zone, zIdx) => {
        const r = zone.rect ?? { x: 0, y: 0, w: 1, h: 1 }
        const isActive = zIdx === ed.activeZoneIdx
        const color = ZONE_COLORS[zIdx % ZONE_COLORS.length]!
        return (
          <div
            key={zIdx}
            role="button"
            tabIndex={0}
            aria-pressed={isActive}
            aria-label={`Zone ${zIdx + 1}. Drag to move, or use the arrow keys when selected.`}
            onFocus={() => ed.setActiveZoneIdx(zIdx)}
            onKeyDown={(e) => onZoneKey(e, zIdx)}
            onMouseDown={(e) => ed.startDrag(e, zIdx, null)}
            className="focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--nl-accent)]"
            style={{
              position: 'absolute', left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%`,
              border: `2px solid ${color}`, background: isActive ? `${color}33` : `${color}11`, cursor: 'move', boxSizing: 'border-box',
            }}
          >
            <span className="nl-mono" style={{ position: 'absolute', top: 0, left: 0, fontSize: 10, fontWeight: 700, padding: '1px 4px', color, background: 'rgba(0,0,0,0.65)', pointerEvents: 'none' }}>
              Zone {zIdx + 1}{zone.sources.length > 0 ? `: ${zone.sources.map((s) => ed.slotByIdx.get(s)?.name ?? String(s + 1)).join(', ')}` : ''}
            </span>
            {zone.rect === null && (
              <span style={{ position: 'absolute', inset: 4, border: `1px dashed ${color}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color }}>Auto</span>
            )}
          </div>
        )
      })}
      {gridLines('z')}
      {ed.activeRect && HANDLES.map((h) => {
        const a = HANDLE_ANCHORS[h]!
        const r = ed.activeRect!
        return (
          <div
            key={h}
            aria-hidden="true"
            onMouseDown={(e) => ed.startDrag(e, ed.activeZoneIdx, h)}
            style={{
              position: 'absolute', left: `${(r.x + a.xFrac * r.w) * 100}%`, top: `${(r.y + a.yFrac * r.h) * 100}%`, transform: 'translate(-50%, -50%)',
              width: 10, height: 10, borderRadius: 2, background: ZONE_COLORS[ed.activeZoneIdx % ZONE_COLORS.length], border: '1px solid rgba(0,0,0,0.5)', cursor: a.cursor, zIndex: 20,
            }}
          />
        )
      })}
      {ed.draft.bg !== null && (
        <span className="text-[11px]" style={{ position: 'absolute', bottom: 4, left: 4, color: 'var(--nl-text)', background: 'rgba(0,0,0,0.6)', padding: '1px 4px', borderRadius: 3 }}>
          Background: {ed.slotByIdx.get(ed.draft.bg)?.name ?? String(ed.draft.bg + 1)}
        </span>
      )}
      {ed.draft.zones.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center p-2 text-center">
          <span className="text-xs text-[var(--nl-text-muted)]">Pick a source to add a zone</span>
        </div>
      )}
    </div>
  )
}

function ZoneSettings({ ed }: { ed: PipEditor }) {
  return (
    <>
      <NlSelectField
        label="Background"
        hint="Source shown behind the zones"
        value={ed.draft.bg ?? ''}
        onChange={(e) => ed.setBg(e.target.value === '' ? null : parseInt(e.target.value, 10))}
      >
        <option value="">None</option>
        {ed.inputSlots.map((slot) => (
          <option key={slot.idx} value={slot.idx} disabled={ed.isInAnyZone(slot.idx)}>{slot.name}</option>
        ))}
      </NlSelectField>

      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[var(--nl-text-muted)]">Zones</span>
          <NlButton size="sm" onClick={ed.addZone}>Add zone</NlButton>
        </div>
        {ed.draft.zones.map((zone, zIdx) => (
          <div key={zIdx} className="flex items-end gap-1 min-w-0">
            <NlButton
              size="sm"
              selected={zIdx === ed.activeZoneIdx}
              onClick={() => ed.setActiveZoneIdx(zIdx)}
              className="shrink-0"
            >
              <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 2, background: ZONE_COLORS[zIdx % ZONE_COLORS.length] }} />
              Zone {zIdx + 1}
            </NlButton>
            <NlTextField
              label={`Max sources, zone ${zIdx + 1}`}
              className="flex-1 [&>label]:sr-only"
              inputMode="numeric"
              pattern="[0-9]*"
              placeholder="No limit"
              value={zone.capacity ?? ''}
              onChange={(e) => {
                const v = e.target.value === '' ? null : parseInt(e.target.value, 10)
                ed.setZoneCapacity(zIdx, Number.isFinite(v) ? v : null)
              }}
            />
            <NlButton size="sm" variant="ghost" aria-label={`Remove zone ${zIdx + 1}`} onClick={() => ed.removeZone(zIdx)}>Remove</NlButton>
          </div>
        ))}
      </div>

      {ed.activeRect && (
        <div role="group" aria-label={`Position of zone ${ed.activeZoneIdx + 1} in program pixels`} className="flex flex-col gap-2">
          <div className="grid grid-cols-2 @[360px]:grid-cols-4 gap-1">
            {FIELDS.map((f) => (
              <NlTextField
                key={f}
                label={FIELD_LABEL[f]}
                inputMode="numeric"
                value={ed.zoneFieldValue(f)}
                onFocus={ed.startZoneFieldEdit}
                onChange={(e) => ed.editZoneField(f, e.target.value)}
                onBlur={(e) => ed.endZoneFieldEdit(f, e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') ed.endZoneFieldEdit(f, e.currentTarget.value) }}
              />
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <BorderColor ed={ed} />
            <NlTextField
              key={`border-w-${ed.activeZoneIdx}`}
              label="Border width"
              className="w-24"
              inputMode="numeric"
              defaultValue={ed.borderWidth}
              onBlur={(e) => ed.commitBorderWidth(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') ed.commitBorderWidth(e.currentTarget.value) }}
            />
            <Check label="Snap to grid" checked={ed.snapEnabled} onChange={ed.setSnapEnabled} />
          </div>
        </div>
      )}
    </>
  )
}

function BorderColor({ ed }: { ed: PipEditor }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium text-[var(--nl-text-muted)]">Border colour</label>
      <input
        id={id}
        key={ed.activeZoneIdx}
        type="color"
        defaultValue={ed.borderColor.slice(0, 7)}
        onChange={(e) => ed.setBorderColor(e.target.value)}
        className="w-12 h-8 cursor-pointer rounded-[var(--nl-radius-control)] border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-[var(--nl-accent)]"
      />
    </div>
  )
}

function NlCropEditor({ ed, inputIdx, transforms, onChange }: { ed: PipEditor; inputIdx: number; transforms: PipTransforms; onChange: (t: PipTransforms) => void }) {
  const crop = useCropEditor({ inputIdx, transforms, onChange, srcW: ed.cropSrcW, srcH: ed.cropSrcH, lockAspect: ed.cropLockAspect })
  const { rect, box } = crop
  const zoomId = useId()

  const picture = (
    <div
      ref={crop.canvasRef}
      className="relative select-none w-full rounded-[var(--nl-radius-control)]"
      style={{ aspectRatio: `${ed.cropSrcW}/${ed.cropSrcH}`, background: 'var(--nl-field)', outline: '1px solid var(--nl-line)', overflow: 'visible' }}
    >
      <div style={{ position: 'absolute', top: 0, left: 0, width: `${box.left}%`, bottom: 0, background: 'rgba(0,0,0,0.55)', pointerEvents: 'none' }} />
      <div style={{ position: 'absolute', top: 0, right: 0, width: `${100 - box.left - box.width}%`, bottom: 0, background: 'rgba(0,0,0,0.55)', pointerEvents: 'none' }} />
      <div style={{ position: 'absolute', top: 0, left: `${box.left}%`, width: `${box.width}%`, height: `${box.top}%`, background: 'rgba(0,0,0,0.55)', pointerEvents: 'none' }} />
      <div style={{ position: 'absolute', bottom: 0, left: `${box.left}%`, width: `${box.width}%`, height: `${100 - box.top - box.height}%`, background: 'rgba(0,0,0,0.55)', pointerEvents: 'none' }} />
      {gridLines('c')}
      <div
        aria-hidden="true"
        onMouseDown={(e) => crop.startDrag(e, 'move')}
        style={{ position: 'absolute', left: `${box.left}%`, top: `${box.top}%`, width: `${box.width}%`, height: `${box.height}%`, border: '2px solid var(--nl-accent)', background: 'rgba(139,92,246,0.18)', boxSizing: 'border-box', cursor: 'move' }}
      />
      {CROP_HANDLES.map((h) => {
        const a = CROP_HANDLE_ANCHORS[h]!
        return (
          <div
            key={h}
            aria-hidden="true"
            onMouseDown={(e) => crop.startDrag(e, 'resize', h)}
            style={{ position: 'absolute', left: `${box.left + a.xFrac * box.width}%`, top: `${box.top + a.yFrac * box.height}%`, transform: 'translate(-50%, -50%)', width: 10, height: 10, borderRadius: 2, background: 'var(--nl-accent)', border: '1px solid rgba(0,0,0,0.5)', cursor: a.cursor, zIndex: 10 }}
          />
        )
      })}
      <span className="nl-mono" style={{ position: 'absolute', left: `${box.left}%`, top: `${box.top}%`, margin: '2px 0 0 2px', fontSize: 10, color: 'var(--nl-text)', background: 'rgba(0,0,0,0.6)', padding: '1px 3px', pointerEvents: 'none' }}>
        {rect.w}×{rect.h}
      </span>
    </div>
  )

  const settings = (
    <>
      <div className="flex items-end gap-1">
        <NlSelectField
          label="Crop and zoom source"
          className="flex-1"
          value={ed.cropSourceIdx ?? ''}
          onChange={(e) => ed.setSelectedSourceIdx(e.target.value === '' ? null : parseInt(e.target.value, 10))}
        >
          {ed.cropSourceOptions.map(({ idx, label }) => <option key={idx} value={idx}>{label}</option>)}
        </NlSelectField>
        <NlButton aria-label="Reset crop and zoom" onClick={crop.resetCrop}>Reset</NlButton>
      </div>
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between">
          <label htmlFor={zoomId} className="text-xs font-medium text-[var(--nl-text-muted)]">Zoom</label>
          <span className="nl-mono text-[11px]">{crop.zoomFrac < 0.999 ? `${Math.round(1 / crop.zoomFrac * 10) / 10}×` : '1×'}</span>
        </div>
        <input
          id={zoomId}
          type="range"
          min={1.05 - crop.maxZoomFrac}
          max={1}
          step={0.01}
          value={1.05 - crop.zoomFrac}
          onChange={(e) => crop.handleZoom(1.05 - parseFloat(e.target.value))}
          className="w-full h-1 cursor-pointer"
        />
      </div>
      <div role="group" aria-label="Crop in source pixels" className="grid grid-cols-2 @[360px]:grid-cols-4 gap-1">
        {FIELDS.map((f) => (
          <NlTextField
            key={f}
            label={`Crop ${FIELD_LABEL[f].toLowerCase()}`}
            inputMode="numeric"
            value={crop.fieldVal(f)}
            onFocus={() => crop.startEditField(f)}
            onChange={(e) => crop.editField(f, e.target.value)}
            onBlur={(e) => crop.endEditField(f, e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') crop.endEditField(f, e.currentTarget.value) }}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-3">
        <Check label="Lock aspect" checked={crop.aspectLocked} onChange={crop.setAspectLock} />
        <Check label="Snap to grid" checked={crop.snapEnabled} onChange={crop.setSnapEnabled} />
      </div>
    </>
  )

  return <Beside label="Crop and zoom" picture={picture} settings={settings} />
}

interface NlPipPanelProps {
  onApply: (pipIdx: number, config: PipConfig) => void
  onPopOut?: () => void
  onHide: () => void
}

export function NlPipPanel({ onApply, onPopOut, onHide }: NlPipPanelProps) {
  const ed = usePipEditor(onApply)

  const actions = (
    <>
      {onPopOut && <NlButton size="sm" variant="ghost" onClick={onPopOut} aria-label="Pop out the PiP editor">Pop out</NlButton>}
      <HideButton panelName="PiP editor" onHide={onHide} />
    </>
  )

  if (ed.pips.length === 0) {
    return (
      <NlPanel title="PiP editor" help={NEW_LOOK_PANEL_HELP.pip} className="flex-1" actions={actions}>
        <p className="m-0 text-xs text-[var(--nl-text-muted)]">No PiP slots in this flow.</p>
      </NlPanel>
    )
  }

  return (
    <NlPanel title="PiP editor" help={NEW_LOOK_PANEL_HELP.pip} className="flex-1 @container" actions={actions}>
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-1">
          {ed.pips.length > 1 && (
            <div role="group" aria-label="PiP to edit" className="flex flex-wrap gap-1">
              {ed.pips.map((_, i) => (
                <NlButton key={i} size="sm" selected={ed.editingPipIdx === i} onClick={() => ed.selectPip(i)}>PiP {i + 1}</NlButton>
              ))}
            </div>
          )}
          <NlButton size="sm" className="ml-auto" selected={ed.editMode} onClick={ed.toggleEditMode}>
            {ed.editMode ? 'Done' : 'Edit layout'}
          </NlButton>
        </div>

        {ed.showsBlackBehind && (
          <p
            role="status"
            className="m-0 rounded-[var(--nl-radius-control)] bg-[var(--nl-warning)] text-[var(--nl-warning-ink)] px-2 py-1 text-xs font-semibold"
          >
            Warning: no background. The zones do not cover the frame, so the program shows black behind this PiP.
          </p>
        )}

        {ed.editMode ? (
          <>
            <Beside
              label="Zones"
              picture={<><SourceChips ed={ed} /><ZoneCanvas ed={ed} /></>}
              settings={<ZoneSettings ed={ed} />}
            />
            {ed.activeZoneSources.length > 0 && (
              <NlCropEditor
                ed={ed}
                inputIdx={ed.cropInputIdx ?? ed.activeZoneSources[0]!}
                transforms={ed.draft.transforms ?? {}}
                onChange={ed.setCropTransforms}
              />
            )}
          </>
        ) : (
          <>
            {ed.draft.zones.length > 0 ? (
              <div role="group" aria-label="Zones" className="grid grid-cols-1 @[520px]:grid-cols-2 gap-1">
                {ed.draft.zones.map((zone, zIdx) => {
                  const names = zone.sources.map((s) => ed.slotByIdx.get(s)?.name ?? String(s + 1))
                  return (
                    <NlButton
                      key={zIdx}
                      selected={zIdx === ed.activeZoneIdx}
                      onClick={() => ed.setActiveZoneIdx(zIdx)}
                      className="justify-start h-auto min-h-8 py-1 text-left"
                    >
                      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 2, background: ZONE_COLORS[zIdx % ZONE_COLORS.length], flexShrink: 0 }} />
                      <span className="shrink-0">Zone {zIdx + 1}</span>
                      {zone.capacity !== null && <span className="nl-mono text-[11px] text-[var(--nl-text-muted)]">{zone.sources.length}/{zone.capacity}</span>}
                      <span className="min-w-0 truncate font-normal text-[var(--nl-text-muted)]">{names.length > 0 ? names.join(', ') : 'Empty'}</span>
                    </NlButton>
                  )
                })}
              </div>
            ) : (
              <p className="m-0 text-xs text-[var(--nl-text-muted)]">Pick a source below to fill this PiP.</p>
            )}
            <SourceChips ed={ed} />
          </>
        )}
      </div>
    </NlPanel>
  )
}
