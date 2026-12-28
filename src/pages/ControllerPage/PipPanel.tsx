import { createPortal } from 'react-dom'
import type { PipConfig, PipTransforms } from '@/store/production.store'
import { cn } from '@/lib/cn'
import { Tooltip } from '@/components/ui/Tooltip'
import { CROP_HANDLES, CROP_HANDLE_ANCHORS, GRID_DIVISIONS, HANDLES, HANDLE_ANCHORS, ZONE_COLORS, useCropEditor, usePipEditor } from './pip-editor'

interface PipPanelProps {
  onApply: (pipIdx: number, config: PipConfig) => void
  className?: string
}



function CropEditor({
  inputIdx,
  transforms,
  onChange,
  srcW = 1920,
  srcH = 1080,
  headerSlot,
  className,
  canvasStyle,
  lockAspect,
  controlsContainer,
  layout,
}: {
  inputIdx: number
  transforms: PipTransforms
  onChange: (transforms: PipTransforms) => void
  srcW?: number
  srcH?: number
  headerSlot?: React.ReactNode
  className?: string
  canvasStyle?: React.CSSProperties
  lockAspect?: number
  controlsContainer?: Element | null
  layout?: (parts: { header: React.ReactNode; canvas: React.ReactNode; zoom: React.ReactNode; controls: React.ReactNode }) => React.ReactNode
}) {
  const {
    rect, box, canvasRef, startDrag, snapEnabled, setSnapEnabled, aspectLocked, setAspectLock,
    resetCrop, zoomFrac, maxZoomFrac, handleZoom, fieldVal, startEditField, editField, endEditField,
  } = useCropEditor({ inputIdx, transforms, onChange, srcW, srcH, lockAspect })
  const { left: boxLP, top: boxTP, width: boxWP, height: boxHP } = box


  const controls = (
    <div className="flex items-end gap-1 w-full">
      {(['x','y','w','h'] as const).map((f) => (
        <label key={f} className="flex flex-col items-center gap-0.5 flex-1">
          <span className="text-[8px] text-zinc-500 uppercase">{f}</span>
          <input
            type="text"
            inputMode="numeric"
            value={fieldVal(f)}
            onFocus={() => startEditField(f)}
            onChange={(e) => editField(f, e.target.value)}
            onBlur={(e) => endEditField(f, e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') endEditField(f, (e.target as HTMLInputElement).value) }}
            className="w-full bg-zinc-950 border border-zinc-700 text-zinc-200 text-[10px] text-center px-0.5 py-0.5 focus:outline-none focus:border-zinc-500"
          />
        </label>
      ))}
      <label className="flex flex-col items-center gap-0.5 shrink-0 cursor-pointer select-none">
        <span className="text-[8px] text-zinc-500 uppercase">Lock</span>
        <input
          type="checkbox"
          checked={aspectLocked}
          onChange={(e) => setAspectLock(e.target.checked)}
          className="w-[18px] h-[18px] accent-orange-500 cursor-pointer"
        />
      </label>
      <label className="flex flex-col items-center gap-0.5 shrink-0 cursor-pointer select-none">
        <span className="text-[8px] text-zinc-500 uppercase">Snap</span>
        <input
          type="checkbox"
          checked={snapEnabled}
          onChange={(e) => setSnapEnabled(e.target.checked)}
          className="w-[18px] h-[18px] accent-orange-500 cursor-pointer"
        />
      </label>
    </div>
  )

  const headerEl = (
    <div className="flex items-center gap-2">
      <span className="text-[9px] text-zinc-500 uppercase tracking-wider shrink-0">Crop / Zoom</span>
      <div className="flex-1 min-w-0">{headerSlot}</div>
      <button
        onClick={resetCrop}
        className="px-2 py-0.5 text-[10px] font-bold border border-zinc-700 text-zinc-500 hover:text-orange-400 hover:border-zinc-500 shrink-0"
      >
        Reset
      </button>
    </div>
  )

  const canvasEl = (
    <div
      ref={canvasRef}
      className="relative select-none w-full"
      style={{ aspectRatio: `${srcW}/${srcH}`, background: '#0a0a0a', outline: '1px solid #3f3f46', overflow: 'visible', ...canvasStyle }}
    >
        {/* Masked (cropped-out) overlay — four rects */}
        <div style={{ position:'absolute', top:0, left:0, width:`${boxLP}%`, bottom:0, background:'rgba(0,0,0,0.55)', pointerEvents:'none' }} />
        <div style={{ position:'absolute', top:0, right:0, width:`${100-boxLP-boxWP}%`, bottom:0, background:'rgba(0,0,0,0.55)', pointerEvents:'none' }} />
        <div style={{ position:'absolute', top:0, left:`${boxLP}%`, width:`${boxWP}%`, height:`${boxTP}%`, background:'rgba(0,0,0,0.55)', pointerEvents:'none' }} />
        <div style={{ position:'absolute', bottom:0, left:`${boxLP}%`, width:`${boxWP}%`, height:`${100-boxTP-boxHP}%`, background:'rgba(0,0,0,0.55)', pointerEvents:'none' }} />

        {/* Grid overlay — rendered after masked overlays so lines are visible everywhere */}
        {Array.from({ length: GRID_DIVISIONS - 1 }, (_, i) => i + 1).map((i) => (
          <div key={`cv${i}`} style={{ position: 'absolute', top: 0, bottom: 0, left: `${(i / GRID_DIVISIONS) * 100}%`, width: 1, background: i % 3 === 0 ? 'rgba(6,182,212,0.45)' : 'rgba(6,182,212,0.18)', pointerEvents: 'none' }} />
        ))}
        {Array.from({ length: GRID_DIVISIONS - 1 }, (_, i) => i + 1).map((i) => (
          <div key={`ch${i}`} style={{ position: 'absolute', left: 0, right: 0, top: `${(i / GRID_DIVISIONS) * 100}%`, height: 1, background: i % 3 === 0 ? 'rgba(6,182,212,0.45)' : 'rgba(6,182,212,0.18)', pointerEvents: 'none' }} />
        ))}

        {/* Crop box */}
        <div
          style={{
            position: 'absolute',
            left: `${boxLP}%`, top: `${boxTP}%`, width: `${boxWP}%`, height: `${boxHP}%`,
            border: '2px solid #f97316',
            background: 'rgba(249,115,22,0.2)',
            boxSizing: 'border-box',
            cursor: 'move',
          }}
          onMouseDown={(e) => startDrag(e, 'move')}
        />

        {/* Resize handles */}
        {CROP_HANDLES.map((h) => {
          const anchor = CROP_HANDLE_ANCHORS[h]!
          return (
            <div
              key={h}
              style={{
                position: 'absolute',
                left: `${boxLP + anchor.xFrac * boxWP}%`,
                top: `${boxTP + anchor.yFrac * boxHP}%`,
                transform: 'translate(-50%, -50%)',
                width: 8, height: 8,
                background: '#f97316',
                border: '1px solid rgba(0,0,0,0.5)',
                cursor: anchor.cursor,
                zIndex: 10,
              }}
              onMouseDown={(e) => startDrag(e, 'resize', h)}
            />
          )
        })}

        {/* Size label inside box */}
        <div style={{
          position:'absolute', left:`${boxLP}%`, top:`${boxTP}%`,
          margin: '2px 0 0 2px',
          fontSize: 8, color: '#f97316', background:'rgba(0,0,0,0.6)', padding:'1px 3px', pointerEvents:'none',
        }}>
          {rect.w}×{rect.h}
        </div>
      </div>
  )

  const zoomEl = (
    <label className="flex items-center gap-2">
      <span className="text-[9px] text-zinc-500 w-8 shrink-0">Zoom</span>
      <input
        type="range"
        min={1.05 - maxZoomFrac}
        max={1}
        step={0.01}
        value={1.05 - zoomFrac}
        onChange={(e) => handleZoom(1.05 - parseFloat(e.target.value))}
        className="flex-1 h-1 accent-orange-500 cursor-pointer"
      />
      <span className="text-[9px] text-zinc-400 font-mono w-8 text-right shrink-0">
        {zoomFrac < 0.999 ? `${Math.round(1 / zoomFrac * 10) / 10}×` : '1×'}
      </span>
    </label>
  )

  if (layout) return <>{layout({ header: headerEl, canvas: canvasEl, zoom: zoomEl, controls })}</>

  return (
    <>
    <div className={className ?? 'flex flex-col gap-2 p-2 bg-zinc-900 border border-zinc-700'}>
      {headerEl}
      {canvasEl}
      {zoomEl}
      {controlsContainer == null && controls}
    </div>
    {controlsContainer != null && createPortal(controls, controlsContainer)}
  </>
  )
}

export function PipPanel({ onApply, className }: PipPanelProps) {
  const {
    pips, editingPipIdx, selectPip, draft, activeZoneIdx, setActiveZoneIdx, editMode, toggleEditMode,
    snapEnabled, setSnapEnabled, inputSlots, slotByIdx, activeZoneSources, cropSourceIdx, setSelectedSourceIdx,
    isUsedAsBg, isInAnyZone, isInActiveZone, handleSourceClick, setBg, addZone, removeZone, setZoneCapacity,
    canvasRef, startDrag, zoneFieldValue, startZoneFieldEdit, editZoneField, endZoneFieldEdit,
    borderColor, borderWidth, setBorderColor, commitBorderWidth,
    cropInputIdx, cropLockAspect, cropSrcW, cropSrcH, cropSourceOptions, setCropTransforms, showsBlackBehind,
  } = usePipEditor(onApply)

  if (pips.length === 0) {
    return (
      <div className="p-4 text-zinc-500 text-xs text-center">
        No PiP slots in this flow.
      </div>
    )
  }


  const sourceChips = (
    <div>
      <span className="text-[9px] text-zinc-500 uppercase tracking-wider block mb-1">
        {draft.zones.length === 0 ? 'Sources' : `Sources → Zone ${activeZoneIdx + 1}`}
      </span>
      <div className="flex flex-wrap gap-1">
        {inputSlots.map((slot) => {
          const inActive = isInActiveZone(slot.idx)
          const asBg = isUsedAsBg(slot.idx)
          const inOther = !inActive && !asBg && isInAnyZone(slot.idx)
          return (
            <button
              key={slot.idx}
              onClick={() => handleSourceClick(slot.idx)}
              disabled={asBg}
              className={cn(
                'px-1.5 py-0.5 text-[10px] font-bold border',
                inActive
                  ? 'bg-orange-500 text-black border-orange-400'
                  : asBg
                    ? 'bg-zinc-800 text-zinc-600 border-zinc-700 cursor-not-allowed'
                    : inOther
                      ? 'bg-zinc-900 text-zinc-600 border-zinc-700 italic'
                      : 'bg-zinc-900 text-zinc-300 border-zinc-700 hover:border-zinc-500 hover:text-white',
              )}
            >
              {slot.name}
            </button>
          )
        })}
      </div>
    </div>
  )

  return (
    <div className={cn('flex flex-col gap-2 p-2 border border-zinc-800 bg-zinc-950', className)}>
      {/* Header row: pip tabs + edit/done toggle */}
      <div className="flex items-center gap-1">
        {pips.length > 1 && pips.map((_, i) => (
          <button
            key={i}
            onClick={() => selectPip(i)}
            className={cn(
              'px-2 py-0.5 text-[10px] font-bold border',
              editingPipIdx === i
                ? 'bg-orange-500 text-black border-orange-400'
                : 'bg-zinc-900 text-zinc-400 border-zinc-700 hover:text-zinc-200',
            )}
          >
            PiP {i + 1}
          </button>
        ))}
        <button
          onClick={toggleEditMode}
          className={cn(
            'ml-auto px-2 py-0.5 text-[10px] font-bold border',
            editMode
              ? 'bg-zinc-700 text-zinc-200 border-zinc-500 hover:bg-zinc-600'
              : 'bg-zinc-900 text-zinc-500 border-zinc-700 hover:text-zinc-300',
          )}
        >
          {editMode ? 'Done' : 'Edit'}
        </button>
      </div>

      {editMode ? (
        /* ── EDIT MODE ── */
        <div className="flex flex-col gap-2">
        {/* Zone editor box */}
        <div className="flex flex-col gap-2 p-2 bg-zinc-900 border border-zinc-700">
          {sourceChips}

          {/* Row 1: zone canvas + bg/zones sidebar */}
          <div className="flex gap-2">
            <div className="flex-1 min-w-0">
              <div
                ref={canvasRef}
                className="relative select-none w-full"
                style={{ aspectRatio: '16/9', background: '#0a0a0a', outline: '1px solid #3f3f46', overflow: 'visible' }}
              >
                {draft.zones.map((zone, zIdx) => {
                  const r = zone.rect ?? { x: 0, y: 0, w: 1, h: 1 }
                  const isActive = zIdx === activeZoneIdx
                  const color = ZONE_COLORS[zIdx % ZONE_COLORS.length]!
                  return (
                    <div
                      key={zIdx}
                      style={{
                        position: 'absolute',
                        left: `${r.x * 100}%`,
                        top: `${r.y * 100}%`,
                        width: `${r.w * 100}%`,
                        height: `${r.h * 100}%`,
                        border: `2px solid ${color}`,
                        background: isActive ? `${color}33` : `${color}11`,
                        cursor: 'move',
                        boxSizing: 'border-box',
                      }}
                      onMouseDown={(e) => startDrag(e, zIdx, null)}
                    >
                      <div
                        style={{
                          position: 'absolute', top: 0, left: 0,
                          fontSize: 9, fontWeight: 700, padding: '1px 3px',
                          color, background: 'rgba(0,0,0,0.65)', lineHeight: 1.4,
                          pointerEvents: 'none',
                        }}
                      >
                        Z{zIdx + 1}{zone.sources.length > 0 ? `: ${zone.sources.map((s) => s + 1).join(',')}` : ''}
                      </div>
                      {zone.rect === null && (
                        <div style={{ position: 'absolute', inset: 0, border: '1px dashed', borderColor: color, margin: 4, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <span style={{ fontSize: 9, color, opacity: 0.7 }}>AUTO</span>
                        </div>
                      )}
                    </div>
                  )
                })}
                {Array.from({ length: GRID_DIVISIONS - 1 }, (_, i) => i + 1).map((i) => (
                  <div key={`v${i}`} style={{ position: 'absolute', top: 0, bottom: 0, left: `${(i / GRID_DIVISIONS) * 100}%`, width: 1, background: i % 3 === 0 ? 'rgba(6,182,212,0.45)' : 'rgba(6,182,212,0.18)', pointerEvents: 'none' }} />
                ))}
                {Array.from({ length: GRID_DIVISIONS - 1 }, (_, i) => i + 1).map((i) => (
                  <div key={`h${i}`} style={{ position: 'absolute', left: 0, right: 0, top: `${(i / GRID_DIVISIONS) * 100}%`, height: 1, background: i % 3 === 0 ? 'rgba(6,182,212,0.45)' : 'rgba(6,182,212,0.18)', pointerEvents: 'none' }} />
                ))}
                {(() => {
                  const activeZone = draft.zones[activeZoneIdx]
                  const r = activeZone?.rect
                  if (!r) return null
                  const color = ZONE_COLORS[activeZoneIdx % ZONE_COLORS.length]!
                  return HANDLES.map((h) => {
                    const anchor = HANDLE_ANCHORS[h]!
                    return (
                      <div
                        key={h}
                        style={{
                          position: 'absolute',
                          left: `${(r.x + anchor.xFrac * r.w) * 100}%`,
                          top: `${(r.y + anchor.yFrac * r.h) * 100}%`,
                          transform: 'translate(-50%, -50%)',
                          width: 8, height: 8,
                          background: color,
                          border: '1px solid rgba(0,0,0,0.5)',
                          cursor: anchor.cursor,
                          zIndex: 20,
                        }}
                        onMouseDown={(e) => startDrag(e, activeZoneIdx, h)}
                      />
                    )
                  })
                })()}
                {draft.bg !== null && (
                  <div style={{ position: 'absolute', bottom: 4, left: 4, fontSize: 8, color: '#a1a1aa', background: 'rgba(0,0,0,0.6)', padding: '1px 4px' }}>
                    BG: {(slotByIdx.get(draft.bg)?.name ?? String(draft.bg + 1))}
                  </div>
                )}
                {showsBlackBehind && (
                  <div
                    title="This PiP has no background and its zones do not cover the frame — taking it to programme shows black behind it."
                    style={{ position: 'absolute', top: 4, left: 4, fontSize: 8, fontWeight: 700, color: '#fcd34d', background: 'rgba(0,0,0,0.7)', border: '1px solid #f59e0b', padding: '1px 4px', letterSpacing: '0.04em' }}
                  >
                    ⚠ NO BG — BLACK BEHIND
                  </div>
                )}
                {draft.zones.length === 0 && (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="text-[10px] text-zinc-600">Click a source above to add a zone</span>
                  </div>
                )}
              </div>
            </div>

            {/* Right panel: background + zone list — fixed width */}
            <div className="flex flex-col gap-2 w-36 shrink-0">
              <div>
                <Tooltip content="Source to display as the PiP frame background"><label className="text-[9px] text-zinc-500 uppercase tracking-wider block mb-0.5">Background</label></Tooltip>
                <select
                  value={draft.bg ?? ''}
                  onChange={(e) => { setBg(e.target.value === '' ? null : parseInt(e.target.value, 10)) }}
                  className="w-full bg-zinc-950 border border-zinc-700 text-zinc-200 text-[10px] px-1 py-0.5 focus:outline-none"
                >
                  <option value="">None</option>
                  {inputSlots.map((slot) => (
                    <option key={slot.idx} value={slot.idx} disabled={isInAnyZone(slot.idx)}>
                      {slot.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-0.5">
                <div className="flex items-center justify-between mb-0.5">
                  <Tooltip content="Define where sources appear within the PiP frame"><span className="text-[9px] text-zinc-500 uppercase tracking-wider">Zones</span></Tooltip>
                  <button
                    onClick={addZone}
                    className="text-[9px] px-1.5 py-0.5 bg-zinc-800 text-zinc-400 border border-zinc-700 hover:text-zinc-200 hover:border-zinc-500"
                  >
                    + Add
                  </button>
                </div>
                {draft.zones.map((zone, zIdx) => {
                  const color = ZONE_COLORS[zIdx % ZONE_COLORS.length]!
                  return (
                    <div
                      key={zIdx}
                      className={cn(
                        'flex items-center gap-0.5 px-1 py-0.5 border cursor-pointer',
                        zIdx === activeZoneIdx ? 'border-orange-500 bg-zinc-800' : 'border-zinc-700 bg-zinc-900 hover:border-zinc-600',
                      )}
                      onClick={() => setActiveZoneIdx(zIdx)}
                    >
                      <div style={{ width: 6, height: 6, background: color, borderRadius: 1, flexShrink: 0 }} />
                      <span className="text-[9px] text-zinc-400 font-bold">Z{zIdx + 1}</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="∞"
                        value={zone.capacity ?? ''}
                        onChange={(e) => {
                          e.stopPropagation()
                          const v = e.target.value === '' ? null : parseInt(e.target.value, 10)
                          setZoneCapacity(zIdx, Number.isFinite(v) ? v : null)
                        }}
                        onClick={(e) => e.stopPropagation()}
                        className="w-6 bg-transparent border-0 text-zinc-300 text-[9px] text-center focus:outline-none"
                      />
                      <button
                        onClick={(e) => { e.stopPropagation(); removeZone(zIdx) }}
                        className="ml-auto text-[9px] text-zinc-600 hover:text-red-400 leading-none px-0.5"
                      >
                        ✕
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>

          {/* Row 2: zone x/y/w/h inputs — full width */}
          {(() => {
            const activeZone = draft.zones[activeZoneIdx]
            const r = activeZone?.rect
            if (!r) return null
            return (
              <div className="flex items-stretch gap-1 w-full">
                {(['x', 'y', 'w', 'h'] as const).map((field) => (
                  <label key={field} className="flex flex-col items-center justify-end gap-0.5 flex-1">
                    <span className="text-[8px] text-zinc-500 uppercase">{field}</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={zoneFieldValue(field)}
                      onFocus={startZoneFieldEdit}
                      onChange={(e) => editZoneField(field, e.target.value)}
                      onBlur={(e) => endZoneFieldEdit(field, e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') endZoneFieldEdit(field, (e.target as HTMLInputElement).value) }}
                      className="w-full bg-zinc-950 border border-zinc-700 text-zinc-200 text-[10px] text-center px-0.5 py-0.5 focus:outline-none focus:border-zinc-500"
                    />
                  </label>
                ))}
                {/* Border color + width */}
                {(() => {
                  const color = borderColor
                  const width = borderWidth
                  const commitWidth = commitBorderWidth
                  return (
                    <>
                      <label className="flex flex-col items-center justify-end gap-0.5 shrink-0 cursor-pointer select-none">
                        <span className="text-[8px] text-zinc-500 uppercase">Border</span>
                        <input
                          type="color"
                          defaultValue={color.slice(0, 7)}
                          key={activeZoneIdx}
                          onChange={(e) => setBorderColor(e.target.value)}
                          className="cursor-pointer border border-zinc-700 p-0 block w-8 h-[19.25px]"
                          style={{ borderRadius: 0, WebkitAppearance: 'none', appearance: 'none' }}
                        />
                      </label>
                      <label className="flex flex-col items-center justify-end gap-0.5 shrink-0">
                        <span className="text-[8px] text-zinc-500 uppercase">Width</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          defaultValue={width}
                          key={`border-w-${activeZoneIdx}`}
                          onBlur={(e) => commitWidth(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') commitWidth((e.target as HTMLInputElement).value) }}
                          className="w-8 bg-zinc-950 border border-zinc-700 text-zinc-200 text-[10px] text-center px-0.5 py-0.5 focus:outline-none focus:border-zinc-500"
                        />
                      </label>
                    </>
                  )
                })()}
                <label className="flex flex-col items-center justify-end gap-0.5 shrink-0 cursor-pointer select-none">
                  <span className="text-[8px] text-zinc-500 uppercase">Snap</span>
                  <input
                    type="checkbox"
                    checked={snapEnabled}
                    onChange={(e) => setSnapEnabled(e.target.checked)}
                    className="w-[18px] h-[18px] accent-orange-500 cursor-pointer"
                  />
                </label>
              </div>
            )
          })()}

          {/* Rows 3+4: crop canvas + placeholder (same width as right panel), then header/zoom/inputs */}
          {activeZoneSources.length > 0 && (
            <CropEditor
              inputIdx={cropInputIdx ?? activeZoneSources[0]!}
              transforms={draft.transforms ?? {}}
              onChange={setCropTransforms}
              lockAspect={cropLockAspect}
              srcW={cropSrcW}
              srcH={cropSrcH}
              headerSlot={
                <select
                  value={cropSourceIdx ?? ''}
                  onChange={(e) => setSelectedSourceIdx(e.target.value === '' ? null : parseInt(e.target.value, 10))}
                  className="w-full bg-zinc-800 border border-zinc-700 text-zinc-300 text-[10px] px-1.5 py-0.5 focus:outline-none focus:border-zinc-500"
                >
                  {cropSourceOptions.map(({ idx, label }) => <option key={idx} value={idx}>{label}</option>)}
                </select>
              }
              layout={({ canvas, zoom, controls, header }) => (
                <>
                  {/* Row 3: source selector header */}
                  <div className="border-t border-zinc-700 pt-2">{header}</div>
                  {/* Row 4: crop canvas + same-width placeholder so canvas matches zone canvas width */}
                  <div className="flex gap-2">
                    <div className="flex-1 min-w-0">{canvas}</div>
                    <div className="w-36 shrink-0" />
                  </div>
                  {/* Row 5: zoom slider + x/y/w/h inputs */}
                  <div className="flex flex-col gap-1">
                    {zoom}
                    {controls}
                  </div>
                </>
              )}
            />
          )}
        </div>{/* end zone editor box */}
        </div>
      ) : (
        /* ── VIEW MODE: zone selector only ── */
        draft.zones.length > 0 ? (
          <div className="flex flex-col gap-0.5">
            {draft.zones.map((zone, zIdx) => {
              const color = ZONE_COLORS[zIdx % ZONE_COLORS.length]!
              const sourceNames = zone.sources.map((s) => slotByIdx.get(s)?.name ?? String(s + 1))
              return (
                <div
                  key={zIdx}
                  className={cn(
                    'flex items-center gap-1.5 px-2 py-1 border cursor-pointer',
                    zIdx === activeZoneIdx ? 'border-orange-500 bg-zinc-800' : 'border-zinc-700 bg-zinc-900 hover:border-zinc-600',
                  )}
                  onClick={() => setActiveZoneIdx(zIdx)}
                >
                  <div style={{ width: 8, height: 8, background: color, borderRadius: 1, flexShrink: 0 }} />
                  <span className="text-[10px] font-bold" style={{ color }}>Z{zIdx + 1}</span>
                  {zone.capacity !== null && (
                    <span className="text-[9px] text-zinc-500">{zone.sources.length}/{zone.capacity}</span>
                  )}
                  <div className="flex gap-0.5 flex-wrap ml-1">
                    {sourceNames.map((name, i) => (
                      <span key={i} className="text-[9px] bg-zinc-700 text-zinc-200 px-1 py-0.5">{name}</span>
                    ))}
                    {sourceNames.length === 0 && (
                      <span className="text-[9px] text-zinc-600 italic">empty</span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="py-2 text-center text-[10px] text-zinc-600">
            Click a source below to fill this PiP
          </div>
        )
      )}

      {/* Source chips — below content in view mode */}
      {!editMode && sourceChips}

    </div>
  )
}
