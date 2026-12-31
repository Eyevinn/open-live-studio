import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { NlButton, NlPanel, NlTextField } from '@/components/new-look'
import { cn } from '@/lib/cn'
import { useAudioStore } from '@/store/audio.store'
import { useProductionStore } from '@/store/production.store'
import { useAudioProcessingStore } from '@/store/audioProcessing.store'
import type { OutboundMessage } from '@/hooks/useControllerWs'
import { ProcSetCoalescer } from '@/lib/audio-proc-sender'
import { isChannelElement } from '@/lib/audio-processing'
import { groupAudioStrips, stripTrackLabel } from '@/lib/audio-strips'
import {
  FADER_CAP_HEIGHT_PX,
  FADER_CAP_LEFT_PX,
  FADER_CAP_WIDTH_PX,
  FADER_COLUMN_WIDTH_PX,
  FADER_TICKS,
  FADER_VALUES_GAP_PX,
  FADER_WIDTH_PX,
  faderMarkTop,
  faderToVolume,
  formatVolumeDb,
  snapFaderPos,
  volumeToFader,
} from '@/lib/audio-fader'
import { MAIN_ELEMENT_ID, groupNote, isHeardInProgram, isRouted, programPath } from '@/lib/heard-in-program'
import {
  LOUDNESS_STATUS_TEXT,
  LUFS_TARGET,
  formatLoudness,
  highestTruePeakDbtp,
  loudnessStatus,
  lufsToRatio,
  truePeakOver,
  type LoudnessStatus,
} from '@/lib/loudness'
import { monitorSource, monitorSourceText } from '@/lib/monitor-source'
import {
  METER_BAR_GAP_PX,
  METER_BAR_MAX_PX,
  METER_BAR_MIN_PX,
  meterBars,
  meterRatio,
  peakValue,
  type MeterZone,
} from '@/lib/audio-meter'
import {
  AUDIO_PARTS,
  loadAudioViewPrefs,
  saveAudioViewPrefs,
  viewFor,
  withView,
  type AudioPart,
  type AudioView,
  type AudioViewPrefs,
  type HiddenParts,
  type ListenMode,
} from '@/lib/audio-view'
import {
  MAIN_LOUDNESS_WIDTH,
  NOTHING_OUTSIDE,
  STRIP_MAX_WIDTH,
  STRIP_MIN_WIDTH,
  anyGroupOffOrLow,
  heardChannelIds,
  outsideText,
  sameStripsOutside,
  scrollStep,
  stripsOutside,
  type StripsOutside,
} from '@/lib/audio-strip-layout'
import { useElementProcessingActive } from '../ProcessingPanel'
import { useChannelStripCommands } from '../useChannelStripCommands'
import { useAuxMasterCommands, useAuxSendCommands } from '../useAuxCommands'
import { HideButton } from './panel-parts'
import { NlEffectsPanel, type FxChannel } from './NlEffectsPanel'
import { NEW_LOOK_PANEL_HELP } from '../panelHelp'

/**
 * New-look audio panel (OL-111a, #337), shown with `?look=new`.
 *
 * Every strip has a level meter, a fader with Classic's dB scale, the peak
 * value, and On (plus AFV on channels). A red dot next to a channel's name
 * says it is heard in the program (`isHeardInProgram`: On or AFV on air, the
 * fader, its groups and Main), from the same shared store Classic and Companion
 * drive.
 *
 * Simple (the default) shows Listen, On and AFV; a click on a channel's name
 * opens its effects (inside the panel, beside the strips: OL-112, #315) and its groups,
 * and a yellow "Group N off/low" says when a group keeps the channel silent or
 * weak. Full shows PFL, AFL, effects, groups, On and AFV on every channel. The
 * view and what Listen does (PFL or AFL) are remembered in this browser.
 *
 * OL-111b (#338) adds one tab per AUX (a send level and On per channel, the
 * AUX's own fader and On, and before/after fader as set in Production
 * options), what MON plays ("= Main", a channel's name or "N channels"),
 * loudness on Main when loudness is on for the production, and the AFV fade
 * times in Settings.
 *
 * OL-111c (#339): channels share the width up to a maximum and keep a
 * minimum, the row scrolls when they do not fit, and Main (or the AUX's own
 * strip) stays in place. A mark at the edge says how many strips are out of
 * view, with a red dot when one of them is heard in the program, and scrolls
 * to them. MON, the groups and the channels can be hidden in Settings; a
 * hidden part leaves a narrow bar that brings it back. The Audio layout starts
 * in Full, other layouts in Simple, and each remembers the user's choice.
 *
 * Same commands as Classic (`useChannelStripCommands`, `useAuxCommands`).
 */

type SendFn = (msg: OutboundMessage) => void

const EMPTY_GROUPS: Record<number, boolean> = {}

function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

// ── Meter and peak ──────────────────────────────────────────────────────────

const METER_GREEN = '#12b76a'
// Same PPM zones as Classic: green to −18 dB, yellow to −6 dB, red above
// (`meterRatio(-18)` = 70 %, `meterRatio(-6)` = 90 %).
const METER_GRADIENT = `linear-gradient(to top, ${METER_GREEN} 0%, ${METER_GREEN} 70%, var(--nl-warning) 70%, var(--nl-warning) 90%, var(--nl-meter-over) 90%, var(--nl-meter-over) 100%)`
// 3 px segments with a 1 px black gap, over the lit and the unlit part.
const METER_SEGMENTS = 'repeating-linear-gradient(to top, transparent 0px, transparent 3px, #000 3px, #000 4px)'
/** Covers the unlit part of a bar; the zone colours stay faintly visible through it. */
const METER_UNLIT = 'rgba(0, 0, 0, 0.8)'

// The meter row is a size container (`containerType` below), so 100cqw is the
// strip's inner width: STRIP_MIN_WIDTH less its 1 px border and 2 × 4 px padding.
const ROW_INSET_PX = 9
const BAR_GROWTH = (METER_BAR_MAX_PX - METER_BAR_MIN_PX) / (STRIP_MAX_WIDTH - STRIP_MIN_WIDTH)
/** About 7 px at the strip's minimum width, growing to about 15 px at its maximum. */
const METER_BAR_WIDTH = `clamp(${METER_BAR_MIN_PX}px, calc(${METER_BAR_MIN_PX}px + (100cqw - ${STRIP_MIN_WIDTH - ROW_INSET_PX}px) * ${BAR_GROWTH.toFixed(4)}), ${METER_BAR_MAX_PX}px)`

const PEAK_TONE: Record<MeterZone, string> = {
  green: 'text-[#12b76a]',
  yellow: 'text-[var(--nl-warning)]',
  red: 'text-[var(--nl-meter-over)]',
}

/**
 * Segmented level meter: one bar per audio channel with a white peak line at
 * `decay[i] ?? peak[i]`, as Classic. The bars and the line move with
 * `transform` only, so a moving meter does not lay the panel out again.
 */
function NlMeter({ meterId, numChannels = 2, dim }: { meterId: string; numChannels?: number; dim: boolean }) {
  const meter = useAudioStore((s) => s.meters[meterId])
  const bars = meterBars(meter, numChannels)
  return (
    <div
      aria-hidden="true"
      data-meter=""
      data-dim={dim}
      className="flex h-full py-2 shrink-0 transition-opacity"
      style={{ gap: METER_BAR_GAP_PX, opacity: dim ? 0.25 : 1 }}
    >
      {bars.map(({ level, hold }, i) => (
        <div
          key={i}
          data-meter-bar=""
          className="relative w-[7px] h-full bg-black border border-[#3a3f46] overflow-hidden"
          style={{ width: METER_BAR_WIDTH }}
        >
          <div className="absolute inset-0" style={{ background: METER_GRADIENT }} />
          <div
            data-meter-unlit=""
            className="absolute inset-0 origin-top"
            style={{ background: METER_UNLIT, transform: `scaleY(${1 - meterRatio(level)})`, transition: 'transform 80ms linear' }}
          />
          <div className="absolute inset-0" style={{ background: METER_SEGMENTS }} />
          {/* The line spans the bar less its own 2 px, so it stays inside at 0 and at -60 dB. */}
          <div
            data-meter-peak-line=""
            className="absolute left-0 right-0 top-0 bottom-[2px]"
            style={{ transform: `translateY(${(1 - meterRatio(hold)) * 100}%)` }}
          >
            <div className="h-[2px] bg-white" />
          </div>
        </div>
      ))}
    </div>
  )
}

/** The peak value: green up to −18 dB, yellow up to −6 dB, red above; `−∞` when silent. */
function NlPeak({ meterId }: { meterId: string }) {
  const meter = useAudioStore((s) => s.meters[meterId])
  const { text, zone } = peakValue(meter?.peak)
  return (
    <div
      title="Peak level in dB"
      data-zone={zone ?? 'silent'}
      className={cn('nl-mono text-center text-[11px] leading-[14px] h-[15px] tabular-nums', zone ? PEAK_TONE[zone] : 'text-[var(--nl-text-muted)]')}
    >
      {text}
    </div>
  )
}

// ── Fader ───────────────────────────────────────────────────────────────────

/**
 * Vertical fader with Classic's taper and dB marks. A native range input, so
 * arrow keys, Page Up/Down, Home and End work, and the level is read out in dB.
 *
 * OL-126c (#378): the input's thumb is drawn as a fader cap (`.nl-fader` in
 * index.css) over a dark slot. The dB marks cross the slot, the 0 dB mark is
 * brighter, and the values sit beside the cap. Each mark is placed with
 * `faderMarkTop`, which allows for half the cap's height at both ends, so the
 * cap's white line points at the level it is set to.
 */
const FADER_STYLE = { width: FADER_WIDTH_PX }
// OL-135 (#400): the column keeps its width (so do the marks); the cap and the
// input are narrower and centred on the slot.
const FADER_CAP_COLUMN_STYLE = { width: FADER_COLUMN_WIDTH_PX }
const FADER_INPUT_STYLE = { width: FADER_CAP_WIDTH_PX, left: FADER_CAP_LEFT_PX, writingMode: 'vertical-lr', direction: 'rtl' } as const
const FADER_VALUE_LEFT = FADER_COLUMN_WIDTH_PX + FADER_VALUES_GAP_PX
// The slot runs a little past the +20 dB and −∞ marks (half the cap from each end).
const FADER_SLOT_STYLE = { top: FADER_CAP_HEIGHT_PX / 2 - 3, bottom: FADER_CAP_HEIGHT_PX / 2 - 3 }

function NlFader({ label, level, onChange }: { label: string; level: number; onChange: (faderPos: number) => void }) {
  // `label` is the full accessible name, e.g. "Cam 1 fader" or "Cam 1 send to AUX 1".
  return (
    <div data-nl-fader="" className="relative h-full shrink-0" style={FADER_STYLE}>
      <div aria-hidden="true" className="absolute top-0 bottom-0 left-0 pointer-events-none" style={FADER_CAP_COLUMN_STYLE}>
        {/* The slot the cap runs in, from the +20 dB mark to the −∞ mark. */}
        <div data-fader-slot="" className="absolute left-1/2 -translate-x-1/2 w-[5px] rounded-[2px] bg-[#050607] shadow-[0_0_0_1px_#2f353c]" style={FADER_SLOT_STYLE} />
        {FADER_TICKS.map(({ pos, db, major }) => (
          <div
            key={db}
            data-fader-mark={db}
            className={cn(
              'absolute left-[5px] right-[5px] -translate-y-1/2',
              db === '0' ? 'h-[2px] bg-[var(--nl-text)]' : cn('h-px', major ? 'bg-[var(--nl-text-muted)]' : 'bg-[#5b636d]'),
            )}
            style={{ top: faderMarkTop(pos) }}
          />
        ))}
      </div>
      <div aria-hidden="true" className="absolute top-0 bottom-0 right-0 pointer-events-none" style={{ left: FADER_VALUE_LEFT }}>
        {FADER_TICKS.map(({ pos, db }) => (
          <span
            key={db}
            className={cn(
              'nl-mono absolute left-0 -translate-y-1/2 text-[8.5px] leading-[10px] whitespace-nowrap',
              db === '0' ? 'text-[var(--nl-text)] font-semibold' : 'text-[var(--nl-text-muted)]',
            )}
            style={{ top: faderMarkTop(pos) }}
          >
            {db}
          </span>
        ))}
      </div>
      <input
        type="range"
        min={0}
        max={1}
        step={0.005}
        value={volumeToFader(level)}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        aria-label={label}
        aria-valuetext={formatVolumeDb(level)}
        title={formatVolumeDb(level)}
        className="nl-fader absolute top-0 h-full m-0 p-0 cursor-grab active:cursor-grabbing"
        style={FADER_INPUT_STYLE}
      />
    </div>
  )
}

/** Fader commands for a master strip: set now, send 80 ms after the last move (as Classic). */
function useMasterFader(setLocal: (volume: number) => void, sendVolume: (volume: number) => void): (faderPos: number) => void {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  return useCallback((faderPos: number) => {
    const volume = faderToVolume(snapFaderPos(faderPos))
    setLocal(volume)
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(() => { timer.current = null; sendVolume(volume) }, 80)
  }, [setLocal, sendVolume])
}

// ── Strip parts ─────────────────────────────────────────────────────────────

/**
 * A strip's button. `fill` (On and AFV, OL-126c): filled purple while pressed
 * instead of the tint and bar of other pressed buttons; still `aria-pressed`.
 */
function StripButton({ pressed, fill = false, className, ...props }: ComponentProps<typeof NlButton> & { pressed?: boolean; fill?: boolean }) {
  return (
    <NlButton
      size="sm"
      variant={fill && pressed ? 'primary' : 'default'}
      selected={fill ? undefined : pressed}
      aria-pressed={pressed}
      data-fill={fill && pressed ? '' : undefined}
      className={cn('h-6 px-1 text-[11px] flex-1 min-w-0', className)}
      {...props}
    />
  )
}

function HeardDot() {
  return (
    <span
      role="img"
      aria-label="Heard in the program"
      title="Heard in the program"
      className="inline-block w-[7px] h-[7px] rounded-full bg-[var(--nl-on-air)] shrink-0"
    />
  )
}

interface StripShellProps {
  /** Full name: group label, fader label, tooltips. */
  label: string
  /** Visible name (a track label inside a multi-track source). */
  shortLabel?: string
  meterId: string
  level: number
  onFader: (faderPos: number) => void
  /** Routed somewhere (meter at full strength); a dimmed meter otherwise. */
  live: boolean
  heard?: boolean
  /** When set, the name is a button (Simple: opens effects and groups). */
  onName?: () => void
  nameExpanded?: boolean
  nameTitle?: string
  selected?: boolean
  numMeterChannels?: number
  /** Beside the fader (Main: the loudness bar). */
  aside?: ReactNode
  /** Name of the fader for screen readers. Defaults to "<label> fader". */
  faderLabel?: string
  /**
   * Main and an AUX's own strip keep the minimum width ('fixed'), and stay in
   * place while the row scrolls ('pinned'). Other strips share the free width
   * up to the maximum ('fluid', the default).
   */
  width?: 'fluid' | 'fixed' | 'pinned'
  /** The width of a 'fixed' or 'pinned' strip. Defaults to the minimum (Main with loudness is wider). */
  fixedWidth?: number
  /** The colour of the line over the name (OL-126c): sources blue, groups teal, Main purple, MON and the AUX's own strip grey. */
  kind: StripKind
  /** Fixed height of the meter and fader in px (tablet, #384). Unset: they fill the strip. */
  faderHeight?: number
  children: ReactNode
}

type StripKind = 'source' | 'group' | 'main' | 'bus'

/** Each kind's name bar: a 3 px line in its new-look colour token (index.css, `--nl-strip-*`). */
const NAME_BAR_STYLE: Record<StripKind, { boxShadow: string }> = {
  source: { boxShadow: 'inset 0 3px var(--nl-strip-source)' },
  group: { boxShadow: 'inset 0 3px var(--nl-strip-group)' },
  main: { boxShadow: 'inset 0 3px var(--nl-strip-main)' },
  bus: { boxShadow: 'inset 0 3px var(--nl-strip-bus)' },
}

const FLUID_STRIP_STYLE = { flex: `1 0 ${STRIP_MIN_WIDTH}px`, minWidth: STRIP_MIN_WIDTH, maxWidth: STRIP_MAX_WIDTH }
const FIXED_STRIP_STYLE = { width: STRIP_MIN_WIDTH, flex: 'none' }
const FADER_AREA_STYLE = { containerType: 'inline-size' } as const

function StripShell({ label, shortLabel, meterId, level, onFader, live, heard = false, onName, nameExpanded, nameTitle, selected = false, numMeterChannels, aside, faderLabel, width = 'fluid', fixedWidth, kind, faderHeight, children }: StripShellProps) {
  const shown = shortLabel ?? label
  const style = width === 'fluid' ? FLUID_STRIP_STYLE : fixedWidth === undefined ? FIXED_STRIP_STYLE : { width: fixedWidth, flex: 'none' }
  return (
    <div
      role="group"
      aria-label={label}
      data-heard={heard}
      data-meter-id={meterId}
      data-pinned={width === 'pinned' ? '' : undefined}
      data-kind={kind}
      style={style}
      className={cn(
        'flex flex-col min-h-0 border-r border-[var(--nl-line)]',
        width === 'pinned' && 'sticky left-0 z-[2]',
        selected ? 'bg-[var(--nl-accent-tint)]' : 'bg-[var(--nl-panel)]',
      )}
    >
      <div
        data-name-bar=""
        className="flex items-center justify-center gap-1 h-[26px] px-1 text-xs font-semibold min-w-0"
        style={NAME_BAR_STYLE[kind]}
        title={heard ? `${label}, heard in the program` : label}
      >
        {heard && <HeardDot />}
        {onName ? (
          <button
            type="button"
            onClick={onName}
            aria-expanded={nameExpanded}
            aria-label={`${label}: effects and groups`}
            title={nameTitle ?? 'Effects and groups'}
            className="min-w-0 truncate bg-transparent border-0 p-0 text-inherit font-inherit cursor-pointer hover:text-[var(--nl-accent-text)] focus-visible:outline-2 focus-visible:outline-[var(--nl-accent)]"
          >
            {shown}
          </button>
        ) : (
          <span className="min-w-0 truncate">{shown}</span>
        )}
      </div>
      <div
        data-fader-area=""
        className={cn('flex justify-center gap-1 px-1', faderHeight === undefined ? 'flex-1 min-h-[96px]' : 'flex-none')}
        style={faderHeight === undefined ? FADER_AREA_STYLE : { ...FADER_AREA_STYLE, height: faderHeight }}
      >
        <NlMeter meterId={meterId} numChannels={numMeterChannels} dim={!live} />
        <NlFader label={faderLabel ?? `${label} fader`} level={level} onChange={onFader} />
        {aside}
      </div>
      <NlPeak meterId={meterId} />
      <div className="flex flex-col gap-[3px] px-[3px] pb-[3px] pt-1">{children}</div>
    </div>
  )
}

function FxButton({ elementId, label, open, onToggle }: { elementId: string; label: string; open: boolean; onToggle: () => void }) {
  const active = useElementProcessingActive(elementId)
  return (
    <StripButton
      onClick={onToggle}
      aria-expanded={open}
      aria-label={`${label} effects${active ? ', on' : ''}`}
      title={`Effects${active ? ' (on)' : ''}`}
      className={active ? 'text-[var(--nl-accent-text)]' : undefined}
    >
      FX
    </StripButton>
  )
}

/** "Groups" choice for more than two groups: one button opens the list. */
function GroupChooser({ label, assigned, numGroups, onToggle }: { label: string; assigned: Record<number, boolean>; numGroups: number; onToggle: (bus: number) => void }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const popId = useId()
  useClickOutside(open, rootRef, () => setOpen(false))
  const buses = Array.from({ length: numGroups }, (_, i) => i + 1)
  const on = buses.filter((b) => assigned[b])
  return (
    <div ref={rootRef} className="relative flex-1 min-w-0 flex">
      <StripButton
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={open ? popId : undefined}
        aria-label={`${label} groups${on.length ? `: ${on.join(', ')}` : ''}`}
        title="Choose groups"
        className={on.length ? 'text-[var(--nl-accent-text)]' : undefined}
      >
        {on.length ? `G${on.join('+')}` : 'Grp'}
      </StripButton>
      {open && (
        <div
          id={popId}
          role="group"
          aria-label={`Groups for ${label}`}
          className="absolute left-0 bottom-full mb-1 p-2 flex flex-col gap-1 w-32 rounded-[var(--nl-radius-panel)] bg-[var(--nl-popover)] shadow-[0_8px_24px_#000a]"
          style={{ zIndex: 20 }}
        >
          {buses.map((bus) => (
            <NlButton key={bus} size="sm" selected={assigned[bus] ?? false} onClick={() => onToggle(bus)}>
              Group {bus}
            </NlButton>
          ))}
        </div>
      )}
    </div>
  )
}

function useClickOutside(active: boolean, ref: RefObject<HTMLElement | null>, onOutside: () => void) {
  useEffect(() => {
    if (!active) return
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && ref.current?.contains(e.target)) return
      onOutside()
    }
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onOutside() }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [active, ref, onOutside])
}

/** Program-path state for one strip, from the shared stores. */
function useProgramPath(elementId: string, mixerInput: string | null, numGroups: number) {
  const audio = useAudioStore(useShallow((s) => ({
    levels: s.levels, muted: s.muted, afv: s.afv,
    grpSendEnabled: s.grpSendEnabled, grpMasterLevel: s.grpMasterLevel, grpMasterMuted: s.grpMasterMuted,
  })))
  const pgmInput = useProductionStore((s) => s.pgmInput)
  return useMemo(() => programPath(audio, pgmInput, elementId, mixerInput, numGroups), [audio, pgmInput, elementId, mixerInput, numGroups])
}

// ── Strips ──────────────────────────────────────────────────────────────────

interface ChannelStripProps {
  elementId: string
  label: string
  shortLabel?: string
  mixerInput: string | null
  afvElementIds?: readonly string[]
  send: SendFn
  view: AudioView
  listen: ListenMode
  numGroups: number
  fxOpen: boolean
  onToggleFx?: () => void
  detailsOpen: boolean
  onOpenDetails: () => void
  faderHeight?: number
}

function NlChannelStrip({ elementId, label, shortLabel, mixerInput, afvElementIds, send, view, listen, numGroups, fxOpen, onToggleFx, detailsOpen, onOpenDetails, faderHeight }: ChannelStripProps) {
  const cmd = useChannelStripCommands({ elementId, mixerInput, afvElementIds, send })
  const path = useProgramPath(elementId, mixerInput, numGroups)
  const heard = isHeardInProgram(path)
  const note = groupNote(path.groups)
  const assigned = useAudioStore((s) => s.grpSendEnabled[elementId] ?? EMPTY_GROUPS)
  const listening = cmd.pfl || cmd.afl

  // Listen sends exactly what PFL (or AFL, by the setting) sends in Full.
  // While listening either way, a click stops it.
  const clickListen = () => {
    if (cmd.pfl) cmd.clickPfl()
    else if (cmd.afl) cmd.clickAfl()
    else if (listen === 'afl') cmd.clickAfl()
    else cmd.clickPfl()
  }

  const onOff = (
    <div className="flex gap-[3px]">
      <StripButton fill pressed={cmd.mode === 'on'} onClick={cmd.clickOn} title={cmd.mode === 'on' ? 'On: click to mute' : cmd.mode === 'afv' ? 'Leave AFV and turn on' : 'Off: click to turn on'}>On</StripButton>
      <StripButton fill pressed={cmd.mode === 'afv'} onClick={cmd.clickAfv} title="Audio follows video: heard only while the source is on air">AFV</StripButton>
    </div>
  )

  return (
    <StripShell
      label={label}
      shortLabel={shortLabel}
      kind="source"
      meterId={elementId}
      level={cmd.level}
      onFader={cmd.changeFader}
      live={isRouted(path)}
      heard={heard}
      onName={view === 'simple' ? onOpenDetails : undefined}
      nameExpanded={detailsOpen}
      selected={detailsOpen || fxOpen}
      faderHeight={faderHeight}
    >
      {view === 'simple' ? (
        <>
          <div className="h-[14px] text-center text-[10.5px] leading-[14px] font-semibold text-[var(--nl-warning)] truncate" title={note ? "Change it on the group's own fader" : undefined}>
            {note?.text}
          </div>
          <div className="flex">
            <StripButton
              pressed={listening}
              onClick={clickListen}
              title={listen === 'afl' ? 'Listen on MON, after the fader' : 'Listen on MON, before the fader'}
            >
              Listen
            </StripButton>
          </div>
          {onOff}
        </>
      ) : (
        <>
          <div className="flex gap-[3px]">
            <StripButton pressed={cmd.pfl} onClick={cmd.clickPfl} title="Listen on MON, before the fader">PFL</StripButton>
            <StripButton pressed={cmd.afl} onClick={cmd.clickAfl} title="Listen on MON, after the fader">AFL</StripButton>
          </div>
          <div className="flex gap-[3px]">
            {onToggleFx && <FxButton elementId={elementId} label={label} open={fxOpen} onToggle={onToggleFx} />}
            {numGroups > 0 && numGroups <= 2 && Array.from({ length: numGroups }, (_, i) => i + 1).map((bus) => (
              <StripButton
                key={bus}
                pressed={assigned[bus] ?? false}
                onClick={() => cmd.toggleGroup(bus)}
                aria-label={`Group ${bus}`}
                title={assigned[bus] ? `Remove from group ${bus}` : `Add to group ${bus}`}
              >
                G{bus}
              </StripButton>
            ))}
            {numGroups > 2 && <GroupChooser label={label} assigned={assigned} numGroups={numGroups} onToggle={cmd.toggleGroup} />}
          </div>
          {onOff}
        </>
      )}
    </StripShell>
  )
}

// ── Loudness on Main ────────────────────────────────────────────────────────

const LOUDNESS_TONE: Record<LoudnessStatus, string> = {
  none: 'text-[var(--nl-text-muted)]',
  ok: 'text-[#7fd6a0]',
  quiet: 'text-[var(--nl-warning)]',
  veryQuiet: 'text-[var(--nl-meter-over)]',
  loud: 'text-[var(--nl-meter-over)]',
}

/** The loudness reading on Main, from the shared store (`LOUDNESS_DATA`). */
function useMainLoudness() {
  return useAudioStore(useShallow((s) => {
    const m = s.meters[MAIN_ELEMENT_ID]
    return { momentary: m?.lufs_m, shortTerm: m?.lufs_s, integrated: m?.lufs_i, truePeak: m?.true_peak }
  }))
}

/** Loudness right now (momentary) as a bar, with the −23 LUFS target as a line. */
function LoudnessBar({ momentary, orientation }: { momentary: number | undefined; orientation: 'vertical' | 'horizontal' }) {
  const ratio = momentary === undefined ? 0 : lufsToRatio(momentary)
  const target = lufsToRatio(LUFS_TARGET)
  const title = `Loudness right now: ${formatLoudness(momentary)} LUFS. The white line is the target, ${LUFS_TARGET} LUFS`
  if (orientation === 'vertical') {
    // Stretched, not h-full: with h-full the 8 px margins pushed it out of a fixed-height fader area (tablet, #384).
    return (
      <div role="img" aria-label={title} title={title} className="relative w-[6px] self-stretch my-2 rounded-[1px] bg-[var(--nl-field)] overflow-hidden shrink-0" data-loudness-bar="">
        <div className="absolute left-0 right-0 bottom-0 bg-[#dfe3e8]" style={{ height: `${ratio * 100}%`, transition: 'height 80ms linear' }} />
        <div className="absolute left-0 right-0 h-[2px] bg-white" style={{ bottom: `${target * 100}%` }} />
      </div>
    )
  }
  return (
    <div role="img" aria-label={title} title={title} className="relative h-3 mt-2 mb-4 bg-[var(--nl-field)]">
      {/* green zone: −26 to −20 LUFS */}
      <div className="absolute top-0 bottom-0 bg-[#22b35e55]" style={{ left: `${lufsToRatio(-26) * 100}%`, width: `${(lufsToRatio(-20) - lufsToRatio(-26)) * 100}%` }} />
      <div className="absolute left-0 top-[3px] bottom-[3px] bg-[#dfe3e8]" style={{ width: `${ratio * 100}%`, transition: 'width 80ms linear' }} />
      <div className="absolute -top-[3px] -bottom-[3px] w-[2px] bg-white" style={{ left: `${target * 100}%` }}>
        <span aria-hidden="true" className="nl-mono absolute top-[19px] -left-[9px] text-[10px] leading-none text-[var(--nl-text-muted)]">{LUFS_TARGET}</span>
      </div>
    </div>
  )
}

/** The average (integrated) loudness under Main; a click opens the details. */
function LoudnessButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { integrated, truePeak } = useMainLoudness()
  const status = loudnessStatus(integrated)
  const peakOver = truePeakOver(truePeak)
  const text = formatLoudness(integrated)
  const summary = `Average loudness: ${text} LUFS. ${LOUDNESS_STATUS_TEXT[status]}${peakOver ? '. Peak above -1 dBTP' : ''}`
  return (
    <StripButton
      onClick={onToggle}
      aria-expanded={open}
      aria-label={`${summary}. Loudness details`}
      title={`${summary}. Click for details`}
      data-peak-over={peakOver}
      className={cn('nl-mono tabular-nums gap-[3px]', LOUDNESS_TONE[status], peakOver && 'shadow-[inset_0_0_0_1px_var(--nl-warning)]')}
    >
      {text}<span className="text-[8.5px] text-[var(--nl-text-muted)] font-sans">LUFS</span>
    </StripButton>
  )
}

/** Loudness details: the average, a bar for right now, the last 3 s, the highest true peak and "Start again". */
function LoudnessDetails({ send, onClose, className }: { send: SendFn; onClose: () => void; className?: string }) {
  const { momentary, shortTerm, integrated, truePeak } = useMainLoudness()
  const status = loudnessStatus(integrated)
  const peakOver = truePeakOver(truePeak)
  const highest = highestTruePeakDbtp(truePeak)
  return (
    <div role="region" aria-label="Loudness of the program" className={cn('flex flex-col px-3 py-2 rounded-[var(--nl-radius-control)] bg-[var(--nl-button)]/40 min-h-0 overflow-y-auto', className)}>
      <div className="flex items-baseline gap-2">
        <span className="text-xs font-semibold">Loudness of the program</span>
        <span className="flex-1" />
        <NlButton size="sm" onClick={onClose}>Done</NlButton>
      </div>
      <div className="flex items-baseline gap-2 mt-1">
        <span className={cn('nl-mono text-[22px] leading-tight font-semibold tabular-nums', LOUDNESS_TONE[status])}>{formatLoudness(integrated)}</span>
        <span className="text-xs text-[var(--nl-text-muted)]">LUFS, average</span>
        <span className={cn('text-xs font-semibold', LOUDNESS_TONE[status])}>{LOUDNESS_STATUS_TEXT[status]}</span>
      </div>
      <LoudnessBar momentary={momentary} orientation="horizontal" />
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 m-0 text-xs">
        <dt>Right now</dt><dd className="m-0 nl-mono tabular-nums">{formatLoudness(momentary)} LUFS</dd>
        <dt>Last 3 seconds</dt><dd className="m-0 nl-mono tabular-nums">{formatLoudness(shortTerm)} LUFS</dd>
        <dt>Highest true peak</dt><dd className={cn('m-0 nl-mono tabular-nums', peakOver && 'text-[var(--nl-warning)]')}>{formatLoudness(highest)} dBTP</dd>
      </dl>
      {peakOver && <p role="status" className="m-0 mt-1 text-[11px] text-[var(--nl-warning)]">The peak has been above -1 dBTP, which can distort.</p>}
      <p className="m-0 mt-1 text-[11px] text-[var(--nl-text-muted)]">The green zone is around the target of {LUFS_TARGET} LUFS (EBU R128). Start again clears the average, the last 3 seconds and the highest peak.</p>
      <NlButton size="sm" className="mt-2 self-start" onClick={() => send({ type: 'LOUDNESS_RESET' })}>Start again</NlButton>
    </div>
  )
}

function NlMainStrip({ send, view, pinned, fxOpen, onToggleFx, loudnessOn, loudnessOpen, onToggleLoudness, faderHeight }: {
  send: SendFn; view: AudioView; fxOpen: boolean; onToggleFx: () => void; faderHeight?: number
  /** Stays in place while the row scrolls (not while effects take the width). */
  pinned: boolean
  /** Loudness is on for the production: show the average, the bar and the details. */
  loudnessOn: boolean; loudnessOpen: boolean; onToggleLoudness: () => void
}) {
  const cmd = useChannelStripCommands({ elementId: MAIN_ELEMENT_ID, mixerInput: null, send })
  const momentary = useAudioStore((s) => (loudnessOn ? s.meters[MAIN_ELEMENT_ID]?.lufs_m : undefined))
  return (
    <StripShell
      label="Main"
      kind="main"
      meterId={MAIN_ELEMENT_ID}
      width={pinned ? 'pinned' : 'fixed'}
      fixedWidth={loudnessOn ? MAIN_LOUDNESS_WIDTH : undefined}
      level={cmd.level}
      onFader={cmd.changeFader}
      live={cmd.mode !== 'off'}
      onName={view === 'simple' ? onToggleFx : undefined}
      nameExpanded={fxOpen}
      nameTitle="Effects"
      selected={fxOpen}
      aside={loudnessOn ? <LoudnessBar momentary={momentary} orientation="vertical" /> : undefined}
      faderHeight={faderHeight}
    >
      {loudnessOn && <div className="flex"><LoudnessButton open={loudnessOpen} onToggle={onToggleLoudness} /></div>}
      {view === 'full' && <div className="flex"><FxButton elementId={MAIN_ELEMENT_ID} label="Main" open={fxOpen} onToggle={onToggleFx} /></div>}
      <div className="flex">
        <StripButton fill pressed={cmd.mode === 'on'} onClick={cmd.clickOn} title={cmd.mode === 'on' ? 'On: click to mute the program' : 'Off: click to turn on'}>On</StripButton>
      </div>
    </StripShell>
  )
}

function NlGroupStrip({ bus, send, faderHeight }: { bus: number; send: SendFn; faderHeight?: number }) {
  const level = useAudioStore((s) => s.grpMasterLevel[bus] ?? 1.0)
  const muted = useAudioStore((s) => s.grpMasterMuted[bus] ?? false)
  const setLevel = useAudioStore((s) => s.setGrpMasterLevel)
  const setMuted = useAudioStore((s) => s.setGrpMasterMuted)
  const mutedRef = useRef(muted)
  useEffect(() => { mutedRef.current = muted }, [muted])
  const onFader = useMasterFader(
    useCallback((v: number) => setLevel(bus, v), [bus, setLevel]),
    useCallback((v: number) => send({ type: 'GRP_MASTER_SET', grpBus: bus, volume: v, muted: mutedRef.current }), [bus, send]),
  )
  const clickOn = () => {
    const next = !muted
    setMuted(bus, next)
    send({ type: 'GRP_MASTER_SET', grpBus: bus, volume: level, muted: next })
  }
  return (
    <StripShell label={`Group ${bus}`} kind="group" meterId={`grp${bus}`} level={level} onFader={onFader} live={!muted} faderHeight={faderHeight}>
      <div className="flex">
        <StripButton fill pressed={!muted} onClick={clickOn} title={muted ? 'Group off: click to turn on' : 'Group on: click to turn off'}>On</StripButton>
      </div>
    </StripShell>
  )
}

function NlMonitorStrip({ send, faderHeight }: { send: SendFn; faderHeight?: number }) {
  const level = useAudioStore((s) => s.monitorLevel)
  const muted = useAudioStore((s) => s.monitorMuted)
  const setLevel = useAudioStore((s) => s.setMonitorLevel)
  const setMuted = useAudioStore((s) => s.setMonitorMuted)
  const mutedRef = useRef(muted)
  useEffect(() => { mutedRef.current = muted }, [muted])
  const onFader = useMasterFader(
    setLevel,
    useCallback((v: number) => send({ type: 'MONITOR_SET', volume: v, muted: mutedRef.current }), [send]),
  )
  const clickOn = () => {
    const next = !muted
    setMuted(next)
    send({ type: 'MONITOR_SET', volume: level, muted: next })
  }
  const source = useAudioStore((s) => monitorSourceText(monitorSource(s.elements, s.pfl, s.afl)))
  const listening = source !== '= Main'
  return (
    <StripShell label="MON" kind="bus" meterId="monitor" level={level} onFader={onFader} live={!muted} faderHeight={faderHeight}>
      <div
        role="status"
        aria-label={`MON plays: ${listening ? source : 'Main'}`}
        title="What you hear on MON"
        className={cn('h-6 px-1 flex items-center justify-center text-[11px] font-semibold truncate', listening ? 'text-[var(--nl-warning)]' : 'text-[var(--nl-text-muted)]')}
      >
        <span className="truncate">{source}</span>
      </div>
      <div className="flex">
        <StripButton fill pressed={!muted} onClick={clickOn} title={muted ? 'Monitor off: click to turn on' : 'Monitor on: click to turn off'}>On</StripButton>
      </div>
    </StripShell>
  )
}

// ── AUX ─────────────────────────────────────────────────────────────────────

/** The AUX's own fader and On, and whether its sends are before or after the channel fader. */
function NlAuxMasterStrip({ auxBus, pre, pinned, send, faderHeight }: { auxBus: number; pre: boolean | undefined; pinned: boolean; send: SendFn; faderHeight?: number }) {
  const cmd = useAuxMasterCommands({ auxBus, send })
  const name = `AUX ${auxBus}`
  return (
    <StripShell label={name} kind="bus" meterId={`aux${auxBus}`} width={pinned ? 'pinned' : 'fixed'} level={cmd.level} onFader={cmd.changeFader} live={!cmd.muted} faderHeight={faderHeight}>
      <div
        className="h-6 px-1 flex items-center justify-center text-[11px] text-[var(--nl-text-muted)] truncate"
        title="Set in Production options"
      >
        {pre === undefined ? '' : pre ? 'Before fader' : 'After fader'}
      </div>
      <div className="flex">
        <StripButton
          fill
          pressed={!cmd.muted}
          onClick={cmd.clickOn}
          aria-label={`${name} on`}
          title={cmd.muted ? `${name} off: click to turn this mix on` : `${name} on: click to turn this mix off`}
        >
          On
        </StripButton>
      </div>
    </StripShell>
  )
}

/** A channel's send to one AUX: its level and On. */
function NlAuxSendStrip({ elementId, label, shortLabel, auxBus, send, faderHeight }: { elementId: string; label: string; shortLabel?: string; auxBus: number; send: SendFn; faderHeight?: number }) {
  const cmd = useAuxSendCommands({ elementId, auxBus, send })
  return (
    <StripShell
      label={label}
      shortLabel={shortLabel}
      kind="source"
      meterId={elementId}
      level={cmd.level}
      onFader={cmd.changeFader}
      faderLabel={`${label} send to AUX ${auxBus}`}
      live={cmd.enabled}
      faderHeight={faderHeight}
    >
      <div className="flex">
        <StripButton
          fill
          pressed={cmd.enabled}
          onClick={cmd.clickOn}
          aria-label={`${label} in AUX ${auxBus}`}
          title={cmd.enabled ? `In AUX ${auxBus}: click to remove from this mix` : `Not in AUX ${auxBus}: click to add to this mix`}
        >
          On
        </StripButton>
      </div>
    </StripShell>
  )
}

/** Main and one tab per AUX, in the panel header. Arrow keys move between tabs. */
function AudioTabs({ tabs, active, onChange, panelId }: { tabs: readonly { id: string; label: string }[]; active: string; onChange: (id: string) => void; panelId: string }) {
  const refs = useRef(new Map<string, HTMLButtonElement>())
  const onKey = (e: ReactKeyboardEvent<HTMLButtonElement>, i: number) => {
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null
    if (next === null) return
    e.preventDefault()
    const tab = tabs[(next + tabs.length) % tabs.length]!
    onChange(tab.id)
    refs.current.get(tab.id)?.focus()
  }
  return (
    // OL-139: wraps onto a second line when there are more AUX tabs than fit
    // the header, so it never grows wider than the panel.
    <div role="tablist" aria-label="Audio mix" className="flex flex-wrap min-w-0 gap-0.5">
      {tabs.map((tab, i) => {
        const selected = tab.id === active
        return (
          <button
            key={tab.id}
            ref={(el) => { if (el) refs.current.set(tab.id, el); else refs.current.delete(tab.id) }}
            type="button"
            role="tab"
            id={`${panelId}-tab-${tab.id}`}
            aria-selected={selected}
            aria-controls={panelId}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.id)}
            onKeyDown={(e) => onKey(e, i)}
            className={cn(
              'h-7 px-2 text-xs font-semibold border-0 bg-transparent cursor-pointer whitespace-nowrap',
              'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--nl-accent)]',
              selected ? 'text-[var(--nl-text)] shadow-[inset_0_-2px_0_var(--nl-accent)]' : 'text-[var(--nl-text-muted)] hover:text-[var(--nl-text)]',
            )}
          >
            {tab.label}
          </button>
        )
      })}
    </div>
  )
}

/** Simple: the groups of the channel whose name was clicked (its effects open beside it). */
function ChannelDetails({ elementId, label, numGroups, send, fxOpen, onToggleFx, onClose }: {
  elementId: string; label: string; numGroups: number; send: SendFn
  fxOpen: boolean; onToggleFx?: () => void; onClose: () => void
}) {
  const assigned = useAudioStore((s) => s.grpSendEnabled[elementId] ?? EMPTY_GROUPS)
  const setGrpEnabled = useAudioStore((s) => s.setGrpSendEnabled)
  const toggle = (bus: number) => {
    const next = !(assigned[bus] ?? false)
    setGrpEnabled(elementId, bus, next)
    send({ type: 'GRP_SEND_SET', elementId, grpBus: bus, level: 1, enabled: next })
  }
  return (
    // Capped with its own scroll (OL-139): when it wraps in a narrow panel it must not take the strips' height.
    <div role="region" aria-label={`${label}: effects and groups`} className="flex flex-wrap items-center gap-1.5 px-2 py-1.5 rounded-[var(--nl-radius-control)] bg-[var(--nl-button)]/40 shrink-0 max-h-[68px] overflow-y-auto">
      <span className="text-xs font-semibold truncate max-w-[12rem]">{label}</span>
      {numGroups > 0 && <span className="text-xs text-[var(--nl-text-muted)]">Groups</span>}
      {Array.from({ length: numGroups }, (_, i) => i + 1).map((bus) => (
        <NlButton key={bus} size="sm" selected={assigned[bus] ?? false} onClick={() => toggle(bus)}>Group {bus}</NlButton>
      ))}
      <span className="flex-1" />
      {onToggleFx && <NlButton size="sm" aria-expanded={fxOpen} onClick={onToggleFx}>{fxOpen ? 'Hide effects' : 'Effects'}</NlButton>}
      <NlButton size="sm" onClick={onClose}>Done</NlButton>
    </div>
  )
}

/** All tracks of one source together under its name, sharing the width as that many strips. */
function TrackGroup({ name, count, children }: { name: string; count: number; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={`${name} audio tracks`}
      className="flex flex-col min-h-0"
      style={{ flex: `${count} 0 ${count * STRIP_MIN_WIDTH}px`, maxWidth: count * STRIP_MAX_WIDTH }}
    >
      <div className="h-[18px] px-1 text-center text-[11px] font-semibold text-[var(--nl-text-muted)] truncate border-r border-b border-[var(--nl-line)]" title={name}>
        {name}
      </div>
      <div className="flex flex-1 min-h-0">{children}</div>
    </div>
  )
}

// ── Hidden parts and strips out of view (OL-111c) ──────────────────────────

/** The channels heard in the program, from the same stores as the strips' red dots. */
function useHeardChannels(numGroups: number): Set<string> {
  const audio = useAudioStore(useShallow((s) => ({
    elements: s.elements, levels: s.levels, muted: s.muted, afv: s.afv,
    grpSendEnabled: s.grpSendEnabled, grpMasterLevel: s.grpMasterLevel, grpMasterMuted: s.grpMasterMuted,
  })))
  const pgmInput = useProductionStore((s) => s.pgmInput)
  return useMemo(
    () => heardChannelIds(audio, pgmInput, audio.elements.filter((e) => e.elementId !== MAIN_ELEMENT_ID && e.mixerInput !== null), numGroups),
    [audio, pgmInput, numGroups],
  )
}

type FoldDot = 'red' | 'yellow' | null

/** What a hidden part leaves: a narrow bar with its name that brings it back. */
function FoldBar({ part, name, dot, why, onShow }: { part: AudioPart; name: string; dot: FoldDot; why: string | null; onShow: () => void }) {
  const label = `Show ${name}${why ? `. ${why}` : ''}`
  return (
    <button
      type="button"
      onClick={onShow}
      aria-label={label}
      title={label}
      data-fold={part}
      data-dot={dot ?? undefined}
      className={cn(
        'flex flex-col items-center gap-2 w-[26px] shrink-0 py-2 px-0 border-0 border-r border-[var(--nl-line)] bg-[var(--nl-button)] hover:bg-[var(--nl-button-hover)]',
        'text-xs font-semibold text-[var(--nl-text-muted)] cursor-pointer hover:text-[var(--nl-text)]',
        'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--nl-accent)]',
      )}
    >
      <span
        aria-hidden="true"
        className={cn('w-2 h-2 rounded-full shrink-0', dot === 'red' ? 'bg-[var(--nl-on-air)]' : dot === 'yellow' ? 'bg-[var(--nl-warning)]' : 'invisible')}
      />
      <span className="whitespace-nowrap" style={{ writingMode: 'vertical-rl' }}>{name}</span>
    </button>
  )
}

/** Hidden channels: a red dot when one of them is heard in the program. */
function ChannelsFold({ numGroups, onShow }: { numGroups: number; onShow: () => void }) {
  const heard = useHeardChannels(numGroups).size > 0
  return <FoldBar part="channels" name="Channels" dot={heard ? 'red' : null} why={heard ? 'A hidden channel is heard in the program' : null} onShow={onShow} />
}

/** Hidden groups: a yellow dot when a group is off or low (fader under −20 dB). */
function GroupsFold({ numGroups, onShow }: { numGroups: number; onShow: () => void }) {
  const warn = useAudioStore((s) => anyGroupOffOrLow(s.grpMasterMuted, s.grpMasterLevel, numGroups))
  return <FoldBar part="groups" name="Groups" dot={warn ? 'yellow' : null} why={warn ? 'A group is off or low' : null} onShow={onShow} />
}

/** Hidden MON: a yellow dot while MON plays a channel instead of Main. */
function MonFold({ onShow }: { onShow: () => void }) {
  const listening = useAudioStore((s) => s.elements.some((e) => s.pfl[e.elementId] || s.afl[e.elementId]))
  return <FoldBar part="mon" name="MON" dot={listening ? 'yellow' : null} why={listening ? 'You are listening to a channel' : null} onShow={onShow} />
}

/** Out of view: how many strips on each side, a red dot when one is heard, and a click scrolls to them. */
function EdgeMark({ outside, numGroups, onScroll }: { outside: StripsOutside; numGroups: number; onScroll: (dir: -1 | 1) => void }) {
  const heard = useHeardChannels(numGroups)
  return (
    <div role="group" aria-label="Strips out of view" className="flex flex-col gap-[3px] w-[34px] shrink-0 pl-1">
      {(['left', 'right'] as const).map((side) => {
        const list = outside[side]
        const hot = list.some((s) => heard.has(s.id))
        const text = outsideText(side, list, heard)
        return (
          <button
            key={side}
            type="button"
            disabled={list.length === 0}
            onClick={() => onScroll(side === 'left' ? -1 : 1)}
            aria-label={text}
            title={text}
            data-side={side}
            data-heard={hot}
            className={cn(
              'flex-1 flex flex-col items-center justify-center gap-[5px] p-0 border-0 rounded-[var(--nl-radius-control)] text-[13px] font-bold',
              'focus-visible:outline-2 focus-visible:outline-[var(--nl-accent)]',
              list.length ? 'bg-[var(--nl-button)] text-[var(--nl-text)] cursor-pointer hover:bg-[var(--nl-button-hover)]' : 'bg-transparent text-[var(--nl-text-muted)] opacity-40 cursor-default',
            )}
          >
            <span aria-hidden="true" className={cn('w-[9px] h-[9px] rounded-full', hot ? 'bg-[var(--nl-on-air)]' : 'invisible')} />
            <span aria-hidden="true">{list.length ? `+${list.length}` : ''}</span>
            <span aria-hidden="true" className="text-[17px] leading-none">{side === 'left' ? '‹' : '›'}</span>
          </button>
        )
      })}
    </div>
  )
}

interface RowOverflow {
  /** The row is wider than its visible part, so it scrolls. */
  overflow: boolean
  outside: StripsOutside
}

const NO_OVERFLOW: RowOverflow = { overflow: false, outside: NOTHING_OUTSIDE }

/**
 * Which strips of the scrolling row are out of view. Measured after every
 * render of the panel, on scroll and when the row is resized; a state update
 * only when the answer changes. Meters do not re-render the panel.
 */
function useRowOverflow(ref: RefObject<HTMLDivElement | null>, rendered: boolean) {
  const [state, setState] = useState<RowOverflow>(NO_OVERFLOW)
  const measure = useCallback(() => {
    const row = ref.current
    if (!row) return
    const overflow = row.scrollWidth - row.clientWidth >= 3
    let next = NO_OVERFLOW
    if (overflow) {
      const box = row.getBoundingClientRect()
      const pinned = row.querySelector<HTMLElement>(':scope > [data-pinned]')
      const left = pinned ? pinned.getBoundingClientRect().right : box.left
      const strips = Array.from(row.querySelectorAll<HTMLElement>('[data-meter-id]:not([data-pinned])'), (n) => {
        const r = n.getBoundingClientRect()
        return { id: n.dataset.meterId ?? '', label: n.getAttribute('aria-label') ?? '', left: r.left, right: r.right }
      })
      next = { overflow, outside: stripsOutside({ left, right: box.right }, strips) }
    }
    setState((prev) => (prev.overflow === next.overflow && sameStripsOutside(prev.outside, next.outside) ? prev : next))
  }, [ref])

  useLayoutEffect(measure)

  useEffect(() => {
    const row = ref.current
    if (!row) return
    row.addEventListener('scroll', measure, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(row)
    return () => {
      row.removeEventListener('scroll', measure)
      observer?.disconnect()
    }
  }, [ref, measure, rendered])

  const scroll = useCallback((dir: -1 | 1) => {
    const row = ref.current
    if (!row) return
    const pinned = row.querySelector<HTMLElement>(':scope > [data-pinned]')
    const strip = row.querySelector<HTMLElement>('[data-meter-id]:not([data-pinned])')
    const step = scrollStep(row.clientWidth - (pinned?.offsetWidth ?? 0), strip?.offsetWidth ?? STRIP_MIN_WIDTH)
    row.scrollBy?.({ left: dir * step, behavior: 'smooth' })
  }, [ref])

  return { ...state, scroll }
}

// ── Header controls ─────────────────────────────────────────────────────────

function ViewSwitch({ view, onChange }: { view: AudioView; onChange: (v: AudioView) => void }) {
  return (
    <div role="group" aria-label="Audio view" className="flex gap-0.5">
      <NlButton size="sm" selected={view === 'simple'} onClick={() => onChange('simple')} title="Listen, On and AFV">Simple</NlButton>
      <NlButton size="sm" selected={view === 'full'} onClick={() => onChange('full')} title="Every button on each channel">Full</NlButton>
    </div>
  )
}

/** AFV fade times, 0–5000 ms, sent as Classic does (AFV_RAMP_SET when a field is left). */
const RAMP_MAX_MS = 5000

function clampRamp(text: string, fallback: number): number {
  const parsed = parseInt(text, 10)
  return Number.isNaN(parsed) ? fallback : Math.max(0, Math.min(RAMP_MAX_MS, parsed))
}

function AfvFadeTimes({ send }: { send: SendFn }) {
  const rampUpMs = useProductionStore((s) => s.afvRampUpMs)
  const rampDownMs = useProductionStore((s) => s.afvRampDownMs)
  const [upText, setUpText] = useState(() => String(rampUpMs))
  const [downText, setDownText] = useState(() => String(rampDownMs))
  // Follow changes from the server (another operator, Companion) while not being edited here.
  const editing = useRef<'up' | 'down' | null>(null)
  useEffect(() => { if (editing.current !== 'up') setUpText(String(rampUpMs)) }, [rampUpMs])
  useEffect(() => { if (editing.current !== 'down') setDownText(String(rampDownMs)) }, [rampDownMs])

  const commit = () => {
    editing.current = null
    const up = clampRamp(upText, rampUpMs)
    const down = clampRamp(downText, rampDownMs)
    setUpText(String(up))
    setDownText(String(down))
    send({ type: 'AFV_RAMP_SET', rampUpMs: up, rampDownMs: down })
  }
  const field = (which: 'up' | 'down', label: string, value: string, set: (v: string) => void) => (
    <NlTextField
      label={label}
      type="number"
      inputMode="numeric"
      min={0}
      max={RAMP_MAX_MS}
      step={50}
      value={value}
      onFocus={() => { editing.current = which }}
      onChange={(e) => set(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
    />
  )
  return (
    <div role="group" aria-label="Audio follows video" className="flex flex-col gap-1">
      <span className="text-xs font-semibold">Audio follows video</span>
      <div className="flex gap-2">
        {field('up', 'Fade in (ms)', upText, setUpText)}
        {field('down', 'Fade out (ms)', downText, setDownText)}
      </div>
      <p className="m-0 text-[11px] text-[var(--nl-text-muted)]">Used by channels with AFV when their source goes on or off air.</p>
    </div>
  )
}

const PART_NAME: Record<AudioPart, string> = { mon: 'MON', groups: 'Groups', channels: 'Channels' }

function AudioSettings({ listen, onListen, hidden, onToggleHidden, hasGroups, send }: {
  listen: ListenMode; onListen: (l: ListenMode) => void
  hidden: HiddenParts; onToggleHidden: (part: AudioPart) => void
  /** The production has groups (otherwise there is nothing to show or hide). */
  hasGroups: boolean
  send: SendFn
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const popId = useId()
  const close = useCallback(() => setOpen(false), [])
  useClickOutside(open, rootRef, close)
  return (
    <div ref={rootRef} className="relative">
      <NlButton size="sm" aria-expanded={open} aria-controls={open ? popId : undefined} onClick={() => setOpen((o) => !o)} title="Show or hide parts, listening and fade times">
        Settings
      </NlButton>
      {open && (
        <div
          id={popId}
          role="group"
          aria-label="Audio settings"
          className="absolute right-0 top-full mt-1 w-64 p-3 flex flex-col gap-3 rounded-[var(--nl-radius-panel)] bg-[var(--nl-popover)] shadow-[0_8px_24px_#000a] text-[var(--nl-text)]"
          style={{ zIndex: 20 }}
        >
          <div role="group" aria-label="Show" className="flex flex-col gap-1">
            <span className="text-xs font-semibold">Show</span>
            <div className="flex gap-1">
              {AUDIO_PARTS.filter((part) => part !== 'groups' || hasGroups).map((part) => (
                <NlButton key={part} size="sm" className="flex-1" selected={!hidden[part]} onClick={() => onToggleHidden(part)}>
                  {PART_NAME[part]}
                </NlButton>
              ))}
            </div>
            <p className="m-0 text-[11px] text-[var(--nl-text-muted)]">A hidden part leaves a narrow bar in the mix. Click it to bring the part back.</p>
          </div>
          <div role="group" aria-label="Listen in Simple" className="flex flex-col gap-1">
            <span className="text-xs font-semibold">Listen in Simple</span>
            <div className="flex gap-1">
              <NlButton size="sm" className="flex-1" selected={listen === 'pfl'} onClick={() => onListen('pfl')}>Before fader</NlButton>
              <NlButton size="sm" className="flex-1" selected={listen === 'afl'} onClick={() => onListen('afl')}>After fader</NlButton>
            </div>
            <p className="m-0 text-[11px] text-[var(--nl-text-muted)]">Before (PFL): you hear the channel even when its fader is down. After (AFL): you hear it as the fader sets it.</p>
          </div>
          <AfvFadeTimes send={send} />
        </div>
      )}
    </div>
  )
}

// ── Panel ───────────────────────────────────────────────────────────────────

export interface NlAudioPanelProps {
  send: SendFn
  numGroups?: number
  /** One tab per AUX (Production options `num_aux_buses`). */
  numAuxBuses?: number
  /** AUX n's sends are before the channel fader (`aux<n>_pre`, default before), as Classic shows it. */
  auxBusPre?: Readonly<Record<number, boolean>>
  /** Loudness is on for the production (`ebu_main`). Off: nothing about loudness is shown. */
  loudnessOn?: boolean
  /** The production screen uses the Audio layout (OL-108b): the panel starts in Full there. */
  audioLayout?: boolean
  onHide: () => void
  /** Pops the audio mixer out to its own window. */
  onPopOut?: () => void
  /**
   * Fixed height of every strip's meter and fader in px, as Classic's `faderHeight`
   * (tablet: 160, #384). Unset: they fill the panel's height.
   */
  faderHeight?: number
}

const MAIN_TAB = 'main'

export function NlAudioPanel({ send, numGroups = 2, numAuxBuses = 2, auxBusPre, loudnessOn = false, audioLayout = false, onHide, onPopOut, faderHeight }: NlAudioPanelProps) {
  const elements = useAudioStore((s) => s.elements)
  const tabsId = useId()
  const auxBuses = Array.from({ length: Math.max(0, numAuxBuses) }, (_, i) => i + 1)
  const tabs = [{ id: MAIN_TAB, label: 'Main' }, ...auxBuses.map((bus) => ({ id: `aux-${bus}`, label: `AUX ${bus}` }))]
  const [tabChoice, setTabChoice] = useState(MAIN_TAB)
  // A tab for an AUX the production no longer has falls back to Main.
  const tab = tabs.some((t) => t.id === tabChoice) ? tabChoice : MAIN_TAB
  const auxBus = tab === MAIN_TAB ? null : parseInt(tab.slice(4), 10)
  const [loudnessChoice, setLoudnessOpen] = useState(false)
  const loudnessOpen = loudnessOn && auxBus === null && loudnessChoice
  const [prefs, setPrefs] = useState<AudioViewPrefs>(() => loadAudioViewPrefs(browserStorage()))
  const updatePrefs = (change: (p: AudioViewPrefs) => AudioViewPrefs) => setPrefs((p) => {
    const next = change(p)
    saveAudioViewPrefs(browserStorage(), next)
    return next
  })
  const view = viewFor(prefs, audioLayout)
  const hidden = prefs.hidden
  const toggleHidden = (part: AudioPart) => updatePrefs((p) => ({ ...p, hidden: { ...p.hidden, [part]: !p.hidden[part] } }))
  const showPart = (part: AudioPart) => updatePrefs((p) => ({ ...p, hidden: { ...p.hidden, [part]: false } }))

  const groupBuses = Array.from({ length: Math.max(0, numGroups) }, (_, i) => i + 1)
  const hasMain = elements.some((e) => e.elementId === MAIN_ELEMENT_ID)
  const inputGroups = useMemo(
    () => groupAudioStrips(elements.filter((e) => e.elementId !== MAIN_ELEMENT_ID && e.mixerInput !== null)),
    [elements],
  )

  // Effects view inside the panel (OL-112), one coalescer per panel.
  const [procTarget, setProcTarget] = useState<{ elementId: string; label: string } | null>(null)
  const coalescer = useMemo(() => new ProcSetCoalescer({
    send,
    onSent: (cmdId, elementId, stage, params) =>
      useAudioProcessingStore.getState().registerPending(cmdId, elementId, stage, params),
  }), [send])
  useEffect(() => () => coalescer.dispose(), [coalescer])
  const closeProcessing = useCallback(() => setProcTarget(null), [])
  const toggleProcessing = (elementId: string, label: string) =>
    setProcTarget((t) => (t?.elementId === elementId ? null : { elementId, label }))

  // Simple: the channel whose name was clicked (groups here, effects beside the strips).
  const [details, setDetails] = useState<{ elementId: string; label: string } | null>(null)
  const openDetails = (elementId: string, label: string) => {
    if (details?.elementId === elementId) {
      setDetails(null)
      setProcTarget(null)
      return
    }
    setDetails({ elementId, label })
    setProcTarget(isChannelElement(elementId) ? { elementId, label } : null)
  }
  const closeDetails = () => { setDetails(null); setProcTarget(null) }

  // Every element with effects, in strip order, for the effects view's channel switch.
  const fxChannels = useMemo<FxChannel[]>(() => [
    ...(hasMain ? [{ elementId: MAIN_ELEMENT_ID, label: 'Main' }] : []),
    ...inputGroups.flatMap((g) => g.strips).filter((e) => isChannelElement(e.elementId)).map((e) => ({ elementId: e.elementId, label: e.label })),
  ], [hasMain, inputGroups])
  const switchProcessing = (elementId: string) => {
    const next = fxChannels.find((c) => c.elementId === elementId)
    if (!next) return
    setProcTarget(next)
    if (details) setDetails(isChannelElement(elementId) ? next : null)
  }
  const fxOpen = procTarget !== null && fxChannels.some((c) => c.elementId === procTarget.elementId)

  // Keep the channel being edited in view when the effects take part of the width.
  const stripsRef = useRef<HTMLDivElement>(null)
  const fxElementId = fxOpen ? procTarget?.elementId : undefined
  useEffect(() => {
    if (!fxElementId) return
    const strip = Array.from(stripsRef.current?.querySelectorAll<HTMLElement>('[data-meter-id]') ?? []).find((n) => n.dataset.meterId === fxElementId)
    strip?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [fxElementId])
  const showDetails = auxBus === null && view === 'simple' && details !== null && elements.some((e) => e.elementId === details.elementId)
  const showFx = auxBus === null && fxOpen
  // Main (or the AUX's own strip) stays in place while the row scrolls, except
  // while the effects take the width: then the channel being edited needs it.
  const pinned = !showFx
  const row = useRowOverflow(stripsRef, elements.length > 0)

  const changeTab = (id: string) => {
    setTabChoice(id)
    // Effects, a channel's groups and the loudness details belong to the Main mix.
    if (id !== MAIN_TAB) { setDetails(null); setProcTarget(null); setLoudnessOpen(false) }
  }

  return (
    <NlPanel
      title="Audio"
      help={NEW_LOOK_PANEL_HELP.audio}
      className="flex-1"
      actions={<>
        {tabs.length > 1 && elements.length > 0 && <AudioTabs tabs={tabs} active={tab} onChange={changeTab} panelId={tabsId} />}
        <ViewSwitch view={view} onChange={(v) => updatePrefs((p) => withView(p, audioLayout, v))} />
        <AudioSettings
          listen={prefs.listen}
          onListen={(listen) => updatePrefs((p) => ({ ...p, listen }))}
          hidden={hidden}
          onToggleHidden={toggleHidden}
          hasGroups={groupBuses.length > 0}
          send={send}
        />
        {onPopOut && <NlButton size="sm" variant="ghost" onClick={onPopOut} aria-label="Pop out the Audio panel" title="Open in its own window">Pop out</NlButton>}
        <HideButton panelName="Audio" onHide={onHide} />
      </>}
    >
      {elements.length === 0 ? (
        <p className="m-0 text-xs text-[var(--nl-text-muted)]">No audio channels yet. They appear when the production is running.</p>
      ) : (
        <div
          className="flex flex-col gap-1.5 flex-1 min-h-0"
          {...(tabs.length > 1 && { id: tabsId, role: 'tabpanel', 'aria-labelledby': `${tabsId}-tab-${tab}` })}
        >
          {showDetails && details && (
            <ChannelDetails
              elementId={details.elementId}
              label={details.label}
              numGroups={groupBuses.length}
              send={send}
              fxOpen={procTarget?.elementId === details.elementId}
              onToggleFx={isChannelElement(details.elementId) ? () => toggleProcessing(details.elementId, details.label) : undefined}
              onClose={closeDetails}
            />
          )}
          <div className="flex flex-1 min-h-0 gap-1.5">
          <div className="flex flex-1 min-w-[76px] min-h-0">
          <div ref={stripsRef} data-audio-strips="" className="flex flex-1 min-w-0 min-h-0 overflow-x-auto overflow-y-hidden rounded-[var(--nl-radius-control)]">
            {auxBus !== null ? (
              <>
                <NlAuxMasterStrip auxBus={auxBus} pre={auxBusPre?.[auxBus]} pinned={pinned} send={send} faderHeight={faderHeight} />
                {inputGroups.map((group) => {
                  const strips = group.strips.map((el) => (
                    <NlAuxSendStrip
                      key={el.elementId}
                      elementId={el.elementId}
                      label={el.label}
                      shortLabel={group.multiTrack ? stripTrackLabel(el) : undefined}
                      auxBus={auxBus}
                      send={send}
                      faderHeight={faderHeight}
                    />
                  ))
                  return group.multiTrack ? <TrackGroup key={group.key} name={group.sourceName} count={group.strips.length}>{strips}</TrackGroup> : strips
                })}
              </>
            ) : (
              <>
            {hasMain && (
              <NlMainStrip
                send={send}
                view={view}
                pinned={pinned}
                fxOpen={procTarget?.elementId === MAIN_ELEMENT_ID}
                onToggleFx={() => toggleProcessing(MAIN_ELEMENT_ID, 'Main')}
                loudnessOn={loudnessOn}
                loudnessOpen={loudnessOpen}
                onToggleLoudness={() => setLoudnessOpen((o) => !o)}
                faderHeight={faderHeight}
              />
            )}
            {hidden.mon ? <MonFold onShow={() => showPart('mon')} /> : <NlMonitorStrip send={send} faderHeight={faderHeight} />}
            {hidden.channels && inputGroups.length > 0 ? <ChannelsFold numGroups={groupBuses.length} onShow={() => showPart('channels')} /> : inputGroups.map((group) => {
              const strips = group.strips.map((el) => (
                <NlChannelStrip
                  key={el.elementId}
                  elementId={el.elementId}
                  label={el.label}
                  shortLabel={group.multiTrack ? stripTrackLabel(el) : undefined}
                  mixerInput={el.mixerInput}
                  afvElementIds={group.multiTrack ? group.strips.map((s) => s.elementId) : undefined}
                  send={send}
                  view={view}
                  listen={prefs.listen}
                  numGroups={groupBuses.length}
                  fxOpen={procTarget?.elementId === el.elementId}
                  onToggleFx={isChannelElement(el.elementId) ? () => toggleProcessing(el.elementId, el.label) : undefined}
                  detailsOpen={showDetails && details?.elementId === el.elementId}
                  onOpenDetails={() => openDetails(el.elementId, el.label)}
                  faderHeight={faderHeight}
                />
              ))
              // All tracks of one source stay together under its name.
              return group.multiTrack ? <TrackGroup key={group.key} name={group.sourceName} count={group.strips.length}>{strips}</TrackGroup> : strips
            })}
            {hidden.groups && groupBuses.length > 0
              ? <GroupsFold numGroups={groupBuses.length} onShow={() => showPart('groups')} />
              : groupBuses.map((bus) => <NlGroupStrip key={bus} bus={bus} send={send} faderHeight={faderHeight} />)}
              </>
            )}
          </div>
          {row.overflow && !showFx && <EdgeMark outside={row.outside} numGroups={groupBuses.length} onScroll={row.scroll} />}
          </div>
          {(loudnessOpen || (showFx && procTarget)) && (
            // Beside the strips, never above them (OL-139): the strips keep their full
            // height, so every fader and On button stays in view. At least one strip's
            // width stays beside it, so the channel being edited is always visible.
            <div
              data-audio-side=""
              className={cn('flex flex-col gap-1.5 shrink-0 min-h-0', showFx ? 'w-[min(640px,calc(100%-84px))]' : 'w-[min(320px,calc(100%-84px))]')}
            >
              {loudnessOpen && (
                <LoudnessDetails
                  send={send}
                  onClose={() => setLoudnessOpen(false)}
                  className={showFx ? 'shrink-0 max-h-[45%]' : undefined}
                />
              )}
              {showFx && procTarget && (
                <NlEffectsPanel
                  elementId={procTarget.elementId}
                  label={procTarget.label}
                  channels={fxChannels}
                  coalescer={coalescer}
                  onSwitch={switchProcessing}
                  onClose={closeProcessing}
                  className="flex-1"
                />
              )}
            </div>
          )}
          </div>
        </div>
      )}
    </NlPanel>
  )
}
