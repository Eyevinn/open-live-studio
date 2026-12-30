import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { NlButton } from '@/components/new-look'
import { cn } from '@/lib/cn'
import { audioApi } from '@/lib/api'
import {
  EQ_BAND_COUNT,
  EQ_BAND_FIELDS,
  EQ_BAND_NAMES,
  STAGE_FIELDS,
  completeStageParams,
  defaultStageParams,
  isStageActive,
  stageHasEnable,
  stageKey,
  stagesForElement,
  type AudioProcParams,
  type AudioProcStage,
  type BandField,
  type ParamRange,
  type ScalarField,
} from '@/lib/audio-processing'
import {
  EQ_AXIS_DB,
  LEVEL_AXIS_MAX,
  LEVEL_AXIS_MIN,
  compOutputDb,
  completeBands,
  eqCurve,
  eqPointFromRatio,
  freqToRatio,
  gainOutputDb,
  gateOutputDb,
  hpfResponseDb,
  limiterOutputDb,
  nudgeEqPoint,
  ratioToFreq,
  type EqBand,
} from '@/lib/audio-curves'
import { loadFxCurveShown, saveFxCurveShown } from '@/lib/audio-view'
import type { ProcSetCoalescer } from '@/lib/audio-proc-sender'
import { useAudioProcessingStore } from '@/store/audioProcessing.store'
import { ParamControl } from '../ProcessingPanel'

/**
 * New-look effects view (OL-112, #315): a channel's (or Main's) effects inside
 * the audio panel, beside the strips, instead of Classic's slide-over.
 *
 * One tab per effect in Classic's order (Gain, High-pass, Gate, Compressor and
 * EQ on channels; Compressor, EQ and Limiter on Main), with a mark on the ones
 * that are on. Same settings, ranges, defaults, notes and Reset as Classic's
 * ProcessingPanel, through the same store and `AUDIO_PROC_SET` coalescer, so
 * changes from another window show here too.
 *
 * Each effect has a curve. The EQ curve is the exact response of Strom's EQ
 * (see `lib/audio-curves.ts`) and its four points can be dragged or moved with
 * the arrow keys. Hide/Show curve is remembered in this browser.
 */

export interface FxChannel {
  elementId: string
  label: string
}

const TAB_LABELS: Record<AudioProcStage, string> = {
  gain: 'Gain',
  hpf: 'High-pass',
  gate: 'Gate',
  comp: 'Compressor',
  eq: 'EQ',
  limiter: 'Limiter',
}

const HINTS: Partial<Record<AudioProcStage, string>> = {
  gain: 'Raises or lowers the sound before everything else.',
  hpf: 'Removes low rumble, such as wind and traffic.',
  gate: 'Silences the channel when the sound is below the threshold.',
  comp: 'Evens out the level: above the threshold, the sound rises more slowly.',
  eq: 'Drag a point, or focus it and use the arrow keys (Shift for bigger steps).',
  limiter: 'Stops the loudest peaks from going over the threshold.',
}

function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

// ── Graph frame ─────────────────────────────────────────────────────────────

const VB_W = 1000
const VB_H = 400

function pathFrom(points: Array<[number, number]>): string {
  return points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')
}

/** y in the viewBox, kept a little outside the frame so off-scale parts are clipped, not lost. */
function clampY(y: number): number {
  return Math.max(-20, Math.min(VB_H + 20, y))
}

function GraphFrame({ label, off, children, overlay }: { label: string; off: boolean; children: ReactNode; overlay?: ReactNode }) {
  return (
    <div className="relative h-[140px] min-w-0 rounded-[var(--nl-radius-control)] bg-[var(--nl-field)] select-none" style={{ touchAction: 'none' }}>
      <svg
        role="img"
        aria-label={label}
        viewBox={`0 0 ${VB_W} ${VB_H}`}
        preserveAspectRatio="none"
        className={cn('absolute inset-0 w-full h-full overflow-hidden', off && 'opacity-50')}
      >
        {children}
      </svg>
      {overlay}
      {off && (
        <span className="absolute right-1.5 top-1 text-[10px] text-[var(--nl-text-muted)]">Off: shows what On would do</span>
      )}
    </div>
  )
}

function AxisLabel({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="nl-mono absolute text-[9px] leading-none text-[var(--nl-text-muted)] pointer-events-none"
      style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
    >
      {children}
    </span>
  )
}

const FREQ_TICKS: Array<[number, string]> = [[100, '100'], [1000, '1k'], [10000, '10k']]

function FreqGrid({ dbLines, dbToY }: { dbLines: number[]; dbToY: (db: number) => number }) {
  return (
    <>
      {FREQ_TICKS.map(([f]) => (
        <path key={f} d={`M${freqToRatio(f) * VB_W} 0V${VB_H}`} stroke="var(--nl-line)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      ))}
      {dbLines.map((db) => (
        <path key={db} d={`M0 ${dbToY(db)}H${VB_W}`} stroke={db === 0 ? '#3d444c' : 'var(--nl-line)'} strokeWidth={1} vectorEffect="non-scaling-stroke" />
      ))}
    </>
  )
}

function CurvePath({ d, fillTo }: { d: string; fillTo?: number }) {
  return (
    <>
      {fillTo !== undefined && (
        <path d={`${d}L${VB_W} ${fillTo}L0 ${fillTo}Z`} fill="var(--nl-accent)" opacity={0.14} />
      )}
      <path d={d} fill="none" stroke="var(--nl-accent)" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
    </>
  )
}

// ── EQ graph with draggable points ──────────────────────────────────────────

const eqDbToY = (db: number) => ((EQ_AXIS_DB - db) / (2 * EQ_AXIS_DB)) * VB_H

function EqGraph({ bands, off, selected, onSelect, onMove }: {
  bands: EqBand[]
  off: boolean
  selected: number
  onSelect: (band: number) => void
  onMove: (band: number, point: { freq: number; gain: number }) => void
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<number | null>(null)
  const d = useMemo(() => pathFrom(eqCurve(bands).map((p) => [freqToRatio(p.freq) * VB_W, clampY(eqDbToY(p.db))])), [bands])

  const moveTo = (band: number, e: ReactPointerEvent) => {
    const rect = boxRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0 || rect.height <= 0) return
    onMove(band, eqPointFromRatio((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height))
  }

  const onKeyDown = (band: EqBand, e: ReactKeyboardEvent) => {
    const next = nudgeEqPoint(band, e.key, e.shiftKey)
    if (!next) return
    e.preventDefault()
    onMove(band.band, next)
  }

  const points = (
    <div ref={boxRef} className="absolute inset-0">
      {FREQ_TICKS.map(([f, t]) => <AxisLabel key={f} x={freqToRatio(f) + 0.006} y={0.9}>{t}</AxisLabel>)}
      <AxisLabel x={0.005} y={eqDbToY(12) / VB_H - 0.03}>+12</AxisLabel>
      <AxisLabel x={0.005} y={eqDbToY(-12) / VB_H - 0.03}>−12</AxisLabel>
      {bands.map((b) => {
        const name = EQ_BAND_NAMES[b.band - 1] ?? `Band ${b.band}`
        const isSel = b.band === selected
        return (
          <div
            key={b.band}
            role="slider"
            tabIndex={0}
            aria-label={`EQ point ${b.band}, ${name}`}
            aria-roledescription="EQ point"
            aria-valuemin={EQ_BAND_FIELDS.gain.min}
            aria-valuemax={EQ_BAND_FIELDS.gain.max}
            aria-valuenow={b.gain}
            aria-valuetext={`${Math.round(b.freq)} Hz, ${b.gain > 0 ? '+' : ''}${b.gain.toFixed(1)} dB`}
            title={`${name}: ${Math.round(b.freq)} Hz, ${b.gain.toFixed(1)} dB. Drag, or use the arrow keys`}
            data-band={b.band}
            onFocus={() => onSelect(b.band)}
            onPointerDown={(e) => {
              e.preventDefault()
              onSelect(b.band)
              dragRef.current = b.band
              e.currentTarget.focus()
              e.currentTarget.setPointerCapture?.(e.pointerId)
            }}
            onPointerMove={(e) => { if (dragRef.current === b.band) moveTo(b.band, e) }}
            onPointerUp={() => { dragRef.current = null }}
            onPointerCancel={() => { dragRef.current = null }}
            onKeyDown={(e) => onKeyDown(b, e)}
            className={cn(
              'absolute w-[18px] h-[18px] -ml-[9px] -mt-[9px] rounded-full flex items-center justify-center',
              'text-[10px] font-bold cursor-grab border-2 outline-none',
              'focus-visible:ring-2 focus-visible:ring-[var(--nl-text)]',
              isSel ? 'bg-white text-[#111] border-white' : 'bg-[var(--nl-panel)] text-white border-[var(--nl-accent)]',
            )}
            style={{ left: `${freqToRatio(b.freq) * 100}%`, top: `${(eqDbToY(b.gain) / VB_H) * 100}%` }}
          >
            {b.band}
          </div>
        )
      })}
    </div>
  )

  return (
    <GraphFrame label="EQ curve" off={off} overlay={points}>
      <FreqGrid dbLines={[12, 6, 0, -6, -12]} dbToY={eqDbToY} />
      <CurvePath d={d} fillTo={eqDbToY(0)} />
    </GraphFrame>
  )
}

// ── High-pass and level graphs ──────────────────────────────────────────────

const HPF_TOP_DB = 6
const HPF_BOTTOM_DB = -42
const hpfDbToY = (db: number) => ((HPF_TOP_DB - db) / (HPF_TOP_DB - HPF_BOTTOM_DB)) * VB_H

function HpfGraph({ cutoff, off }: { cutoff: number; off: boolean }) {
  const d = useMemo(() => {
    const pts: Array<[number, number]> = []
    for (let i = 0; i <= 200; i++) {
      const r = i / 200
      pts.push([r * VB_W, clampY(hpfDbToY(hpfResponseDb(cutoff, ratioToFreq(r))))])
    }
    return pathFrom(pts)
  }, [cutoff])
  return (
    <GraphFrame
      label="High-pass curve"
      off={off}
      overlay={<>{FREQ_TICKS.map(([f, t]) => <AxisLabel key={f} x={freqToRatio(f) + 0.006} y={0.9}>{t}</AxisLabel>)}</>}
    >
      <FreqGrid dbLines={[0, -12, -24, -36]} dbToY={hpfDbToY} />
      <path d={`M${freqToRatio(cutoff) * VB_W} 0V${VB_H}`} stroke="var(--nl-accent)" opacity={0.5} vectorEffect="non-scaling-stroke" />
      <CurvePath d={d} fillTo={VB_H + 20} />
    </GraphFrame>
  )
}

const levelX = (db: number) => ((db - LEVEL_AXIS_MIN) / (LEVEL_AXIS_MAX - LEVEL_AXIS_MIN)) * VB_W
const levelY = (db: number) => ((LEVEL_AXIS_MAX - db) / (LEVEL_AXIS_MAX - LEVEL_AXIS_MIN)) * VB_H

function LevelGraph({ label, curve, marker, off }: { label: string; curve: (input: number) => number; marker?: number; off: boolean }) {
  const pts: Array<[number, number]> = []
  for (let v = LEVEL_AXIS_MIN; v <= LEVEL_AXIS_MAX; v += 0.5) {
    const out = curve(v)
    pts.push([levelX(v), clampY(Number.isFinite(out) ? levelY(out) : VB_H + 20)])
  }
  return (
    <GraphFrame
      label={label}
      off={off}
      overlay={<>
        <AxisLabel x={0.01} y={0.04}>Out</AxisLabel>
        <AxisLabel x={0.95} y={0.9}>In</AxisLabel>
      </>}
    >
      <path d={`M0 ${VB_H}L${VB_W} 0`} stroke="#3d444c" strokeDasharray="6 6" vectorEffect="non-scaling-stroke" />
      {marker !== undefined && (
        <path d={`M${levelX(marker)} 0V${VB_H}`} stroke="var(--nl-accent)" opacity={0.5} vectorEffect="non-scaling-stroke" />
      )}
      <CurvePath d={pathFrom(pts)} />
    </GraphFrame>
  )
}

function StageCurve({ stage, params, off, eqBand, onEqBand, onEqMove }: {
  stage: AudioProcStage
  params: AudioProcParams
  off: boolean
  eqBand: number
  onEqBand: (band: number) => void
  onEqMove: (band: number, point: { freq: number; gain: number }) => void
}) {
  switch (stage) {
    case 'eq':
      return (
        <EqGraph
          bands={completeBands(params.bands, defaultStageParams('eq').bands ?? [])}
          off={off}
          selected={eqBand}
          onSelect={onEqBand}
          onMove={onEqMove}
        />
      )
    case 'hpf':
      return <HpfGraph cutoff={params.freq ?? 80} off={off} />
    case 'gain':
      return <LevelGraph label="Gain curve" curve={(v) => gainOutputDb(v, params.gain ?? 0)} off={off} />
    case 'gate':
      return <LevelGraph label="Gate curve" curve={(v) => gateOutputDb(v, params.threshold ?? -40)} marker={params.threshold} off={off} />
    case 'comp':
      return (
        <LevelGraph
          label="Compressor curve"
          curve={(v) => compOutputDb(v, { threshold: params.threshold ?? -20, ratio: params.ratio ?? 4, knee: params.knee ?? -6, makeup: params.makeup ?? 0 })}
          marker={params.threshold}
          off={off}
        />
      )
    case 'limiter':
      return <LevelGraph label="Limiter curve" curve={(v) => limiterOutputDb(v, params.threshold ?? -3)} marker={params.threshold} off={off} />
  }
}

// ── One effect ──────────────────────────────────────────────────────────────

function StageBody({ elementId, stage, curveShown, onChange }: {
  elementId: string
  stage: AudioProcStage
  curveShown: boolean
  onChange: (stage: AudioProcStage, params: AudioProcParams) => void
}) {
  const known = useAudioProcessingStore((s) => s.known[elementId]?.[stage])
  const error = useAudioProcessingStore((s) => s.errors[stageKey(elementId, stage)])
  const params = useMemo(() => completeStageParams(stage, known), [stage, known])
  const [eqBand, setEqBand] = useState(1)
  const [hpfToggled, setHpfToggled] = useState(false)
  const rejected = (field: string) => error?.fields.includes(field) ?? false
  const idBase = `nlfx-${elementId}-${stage}`
  const fields = Object.entries(STAGE_FIELDS[stage]) as Array<[ScalarField, ParamRange]>
  const off = stageHasEnable(stage) && params.enabled !== true

  const bands = params.bands
  const onEqMove = useCallback((band: number, point: { freq: number; gain: number }) => {
    const cur = bands?.find((b) => b.band === band)
    if (cur?.freq === point.freq && cur?.gain === point.gain) return
    onChange('eq', { bands: [{ band, freq: point.freq, gain: point.gain }] })
  }, [bands, onChange])

  const band = params.bands?.find((x) => x.band === eqBand)

  return (
    <div className="flex flex-col gap-1.5 min-h-0">
      <div className="flex items-center gap-1.5 flex-wrap">
        {stageHasEnable(stage) && (
          <NlButton
            size="sm"
            selected={params.enabled === true}
            onClick={() => {
              if (stage === 'hpf') setHpfToggled(true)
              onChange(stage, { enabled: !params.enabled })
            }}
            className={cn(rejected('enabled') && 'ring-1 ring-[var(--nl-warning)]')}
          >
            {`${TAB_LABELS[stage]} ${params.enabled ? 'on' : 'off'}`}
          </NlButton>
        )}
        <NlButton size="sm" onClick={() => onChange(stage, defaultStageParams(stage))} title={`Reset ${TAB_LABELS[stage]} to defaults`}>
          Reset
        </NlButton>
        {stage === 'eq' && (
          <div role="group" aria-label="EQ band" className="flex gap-0.5 ml-auto">
            {Array.from({ length: EQ_BAND_COUNT }, (_, i) => i + 1).map((b) => (
              <NlButton key={b} size="sm" selected={b === eqBand} onClick={() => setEqBand(b)}>
                {EQ_BAND_NAMES[b - 1]}
              </NlButton>
            ))}
          </div>
        )}
      </div>

      {stage === 'hpf' && (
        <p className={cn('m-0 text-[11px]', hpfToggled ? 'text-[var(--nl-warning)]' : 'text-[var(--nl-text-muted)]')}>
          High-pass on/off applies on the next activation. The cutoff is live.
        </p>
      )}
      {stage === 'limiter' && (
        <p className="m-0 text-[11px] text-[var(--nl-warning)]">
          {/* Eyevinn/strom#1023 */}
          The limiter currently acts before the master fader, so raising the master can still clip.
        </p>
      )}
      {error && <p role="alert" className="m-0 text-[11px] text-[var(--nl-warning)]"><span aria-hidden="true">⚠ </span>{error.message}</p>}

      <div className="flex flex-wrap gap-2 min-w-0">
        {curveShown && (
          <div className="flex-[1_1_240px] min-w-0">
            <StageCurve stage={stage} params={params} off={off} eqBand={eqBand} onEqBand={setEqBand} onEqMove={onEqMove} />
          </div>
        )}
        <div className="flex-[1_1_240px] min-w-0">
          {fields.map(([field, range]) => (
            <ParamControl
              key={field}
              id={`${idBase}-${field}`}
              range={range}
              label={range.label}
              value={params[field] ?? 0}
              rejected={rejected(field)}
              onChange={(v) => onChange(stage, { [field]: v })}
            />
          ))}
          {stage === 'eq' && (
            <div role="group" aria-label={`Band ${eqBand}, ${EQ_BAND_NAMES[eqBand - 1]}`}>
              {(Object.entries(EQ_BAND_FIELDS) as Array<[BandField, ParamRange]>).map(([field, range]) => (
                <ParamControl
                  key={`${eqBand}-${field}`}
                  id={`${idBase}-b${eqBand}-${field}`}
                  range={range}
                  label={field === 'q' ? 'Width (Q)' : range.label}
                  value={band?.[field] ?? range.min}
                  rejected={rejected(`bands.${eqBand}.${field}`)}
                  onChange={(v) => onChange(stage, { bands: [{ band: eqBand, [field]: v }] })}
                />
              ))}
            </div>
          )}
          {HINTS[stage] && <p className="m-0 mt-1 text-[11px] text-[var(--nl-text-muted)]">{HINTS[stage]}</p>}
        </div>
      </div>
    </div>
  )
}

function EffectTab({ elementId, stage, selected, onSelect, onKeyDown, buttonRef }: {
  buttonRef: (el: HTMLButtonElement | null) => void
  elementId: string
  stage: AudioProcStage
  selected: boolean
  onSelect: () => void
  onKeyDown: (e: ReactKeyboardEvent<HTMLButtonElement>) => void
}) {
  const active = useAudioProcessingStore((s) => isStageActive(stage, completeStageParams(stage, s.known[elementId]?.[stage])))
  return (
    <button
      ref={buttonRef}
      type="button"
      role="tab"
      id={`nlfx-tab-${elementId}-${stage}`}
      aria-selected={selected}
      aria-controls={`nlfx-panel-${elementId}`}
      aria-label={`${TAB_LABELS[stage]}${active ? ', on' : ''}`}
      tabIndex={selected ? 0 : -1}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      className={cn(
        'inline-flex items-center gap-1.5 h-7 px-2.5 text-xs font-semibold border-0 cursor-pointer rounded-t-[var(--nl-radius-control)]',
        'focus-visible:outline-2 focus-visible:outline-[var(--nl-accent)]',
        selected
          ? 'bg-[var(--nl-accent-tint)] text-[var(--nl-text-on-fill)] shadow-[inset_0_-3px_0_var(--nl-accent)]'
          : 'bg-transparent text-[var(--nl-text-muted)] hover:text-[var(--nl-text)]',
      )}
    >
      <span
        aria-hidden="true"
        className="inline-block w-[7px] h-[7px] rounded-full shrink-0"
        style={{ background: active ? 'var(--nl-accent)' : 'var(--nl-line)' }}
      />
      {TAB_LABELS[stage]}
    </button>
  )
}

// ── Effects view ────────────────────────────────────────────────────────────

export interface NlEffectsPanelProps {
  elementId: string
  label: string
  /** Every element with effects, for the channel switch. */
  channels: readonly FxChannel[]
  coalescer: ProcSetCoalescer
  onSwitch: (elementId: string) => void
  onClose: () => void
  className?: string
}

export function NlEffectsPanel({ elementId, label, channels, coalescer, onSwitch, onClose, className }: NlEffectsPanelProps) {
  const productionId = useAudioProcessingStore((s) => s.productionId)
  const stages = stagesForElement(elementId)
  const [chosen, setChosen] = useState<AudioProcStage | null>(null)
  const stage: AudioProcStage | undefined = chosen && stages.includes(chosen) ? chosen : stages[0]
  const [curveShown, setCurveShown] = useState(() => loadFxCurveShown(browserStorage()))
  const tabRefs = useRef(new Map<AudioProcStage, HTMLButtonElement>())

  // Seed from REST when a channel opens, as Classic's ProcessingPanel does.
  useEffect(() => {
    if (!productionId) return
    let stale = false
    audioApi.getProcessing(productionId, elementId)
      .then((res) => {
        if (!stale && res?.processing) useAudioProcessingStore.getState().hydrate(productionId, elementId, res.processing)
      })
      .catch(() => { /* WS replay remains the source of truth */ })
    return () => { stale = true }
  }, [productionId, elementId])

  const handleChange = useCallback((st: AudioProcStage, params: AudioProcParams) => {
    const store = useAudioProcessingStore.getState()
    const error = coalescer.queue(elementId, st, params)
    if (error) {
      store.setError(elementId, st, { message: error, fields: Object.keys(params) })
      return
    }
    store.localEdit(elementId, st, params)
  }, [coalescer, elementId])

  const toggleCurve = () => {
    const next = !curveShown
    setCurveShown(next)
    saveFxCurveShown(browserStorage(), next)
  }

  const onTabKey = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!stage) return
    const i = stages.indexOf(stage)
    let next: AudioProcStage | undefined
    if (e.key === 'ArrowRight') next = stages[(i + 1) % stages.length]
    else if (e.key === 'ArrowLeft') next = stages[(i - 1 + stages.length) % stages.length]
    else if (e.key === 'Home') next = stages[0]
    else if (e.key === 'End') next = stages[stages.length - 1]
    if (!next) return
    e.preventDefault()
    setChosen(next)
    tabRefs.current.get(next)?.focus()
  }

  return (
    <div
      role="region"
      aria-label={`Effects: ${label}`}
      onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) onClose() }}
      className={cn('flex flex-col min-h-0 rounded-[var(--nl-radius-control)] bg-[var(--nl-button)]/40 px-2 py-1.5 gap-1.5', className)}
    >
      <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
        <span className="text-xs text-[var(--nl-text-muted)]">Effects</span>
        <select
          aria-label="Channel"
          value={elementId}
          onChange={(e) => onSwitch(e.target.value)}
          className="h-7 max-w-[12rem] rounded-[var(--nl-radius-control)] bg-[var(--nl-field)] border border-[var(--nl-line)] text-xs text-[var(--nl-text)] px-1.5"
        >
          {channels.map((c) => <option key={c.elementId} value={c.elementId}>{c.label}</option>)}
        </select>
        <span className="flex-1" />
        <NlButton size="sm" onClick={toggleCurve}>{curveShown ? 'Hide curve' : 'Show curve'}</NlButton>
        <NlButton size="sm" onClick={onClose}>Done</NlButton>
      </div>
      <div role="tablist" aria-label={`Effects on ${label}`} className="flex flex-wrap gap-0.5 border-b border-[var(--nl-line)] shrink-0">
        {stages.map((s) => (
          <EffectTab
            key={s}
            elementId={elementId}
            stage={s}
            selected={s === stage}
            onSelect={() => setChosen(s)}
            onKeyDown={onTabKey}
            buttonRef={(el) => { if (el) tabRefs.current.set(s, el); else tabRefs.current.delete(s) }}
          />
        ))}
      </div>
      {stage && (
        <div
          role="tabpanel"
          id={`nlfx-panel-${elementId}`}
          aria-labelledby={`nlfx-tab-${elementId}-${stage}`}
          className="flex-1 min-h-0 overflow-y-auto"
        >
          <StageBody key={`${elementId}-${stage}`} elementId={elementId} stage={stage} curveShown={curveShown} onChange={handleChange} />
        </div>
      )}
    </div>
  )
}
