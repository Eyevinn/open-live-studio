import { useCallback, useEffect, useId, useMemo, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { NlButton, NlPanel } from '@/components/new-look'
import { cn } from '@/lib/cn'
import { useAudioStore } from '@/store/audio.store'
import { useProductionStore } from '@/store/production.store'
import { useAudioProcessingStore } from '@/store/audioProcessing.store'
import type { OutboundMessage } from '@/hooks/useControllerWs'
import { ProcSetCoalescer } from '@/lib/audio-proc-sender'
import { isChannelElement } from '@/lib/audio-processing'
import { groupAudioStrips, stripTrackLabel } from '@/lib/audio-strips'
import { FADER_TICKS, faderToVolume, formatVolumeDb, snapFaderPos, volumeToFader } from '@/lib/audio-fader'
import { MAIN_ELEMENT_ID, groupNote, isHeardInProgram, isRouted, programPath } from '@/lib/heard-in-program'
import {
  loadAudioViewPrefs,
  saveAudioViewPrefs,
  type AudioView,
  type AudioViewPrefs,
  type ListenMode,
} from '@/lib/audio-view'
import { useElementProcessingActive } from '../ProcessingPanel'
import { useChannelStripCommands } from '../useChannelStripCommands'
import { HideButton } from './panel-parts'
import { NlEffectsPanel, type FxChannel } from './NlEffectsPanel'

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
 * Same commands as Classic (`useChannelStripCommands`). AUX, MON labels and
 * loudness come in OL-111b; widths and show/hide in OL-111c.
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

const DB_MIN = -60

function dbToRatio(db: number): number {
  return Math.max(0, Math.min(1, (db - DB_MIN) / -DB_MIN))
}

// Same PPM zones as Classic: green to −18 dB, amber to −6 dB, red above.
const METER_GRADIENT = 'linear-gradient(to top, #12b76a 0%, #12b76a 70%, var(--nl-warning) 70%, var(--nl-warning) 90%, var(--nl-meter-over) 90%, var(--nl-meter-over) 100%)'

function NlMeter({ meterId, numChannels = 2, dim }: { meterId: string; numChannels?: number; dim: boolean }) {
  const meter = useAudioStore((s) => s.meters[meterId])
  const peaks = meter?.peak.length ? meter.peak : Array.from({ length: numChannels }, () => DB_MIN)
  return (
    <div aria-hidden="true" className="flex gap-[3px] h-full py-2 transition-opacity" style={{ opacity: dim ? 0.28 : 1 }}>
      {peaks.map((peak, i) => (
        <div key={i} className="relative w-[6px] h-full rounded-[1px] overflow-hidden" style={{ background: METER_GRADIENT }}>
          <div
            className="absolute top-0 left-0 right-0 bg-[var(--nl-field)]"
            style={{ height: `${(1 - dbToRatio(peak)) * 100}%`, transition: 'height 80ms linear' }}
          />
        </div>
      ))}
    </div>
  )
}

function NlPeak({ meterId }: { meterId: string }) {
  const meter = useAudioStore((s) => s.meters[meterId])
  const peakDb = meter && meter.peak.length > 0 ? Math.max(...meter.peak) : null
  const silent = peakDb === null || !Number.isFinite(peakDb) || peakDb < DB_MIN
  return (
    <div
      title="Peak level in dB"
      className={cn('nl-mono text-center text-[10px] leading-[13px] h-[14px] tabular-nums', !silent && peakDb > -6 ? 'text-[var(--nl-warning)]' : 'text-[var(--nl-text-muted)]')}
    >
      {silent ? '−∞' : peakDb.toFixed(1)}
    </div>
  )
}

// ── Fader ───────────────────────────────────────────────────────────────────

/**
 * Vertical fader with Classic's taper and dB marks. A native range input, so
 * arrow keys, Page Up/Down, Home and End work, and the level is read out in dB.
 */
function NlFader({ label, level, onChange }: { label: string; level: number; onChange: (faderPos: number) => void }) {
  return (
    <div className="relative h-full w-[38px] shrink-0">
      {/* dB marks, inset by half the thumb so they line up with its centre */}
      <div aria-hidden="true" className="absolute inset-x-0 top-[8px] bottom-[8px] pointer-events-none">
        {FADER_TICKS.map(({ pos, db, major }) => (
          <div key={db} className="absolute left-[4px]" style={{ top: `${(1 - pos) * 100}%` }}>
            <div className={cn('w-[12px] h-px', major ? 'bg-[var(--nl-text-muted)]' : 'bg-[var(--nl-line)]')} />
            <span className="nl-mono absolute left-[15px] -top-[5px] text-[8.5px] leading-[10px] text-[var(--nl-text-muted)] whitespace-nowrap">{db}</span>
          </div>
        ))}
      </div>
      <input
        type="range"
        min={0}
        max={1}
        step={0.005}
        value={volumeToFader(level)}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        aria-label={`${label} fader`}
        aria-valuetext={formatVolumeDb(level)}
        title={formatVolumeDb(level)}
        className="absolute left-0 top-0 h-full w-[16px] m-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--nl-accent)]"
        style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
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

function StripButton({ pressed, className, ...props }: ComponentProps<typeof NlButton> & { pressed?: boolean }) {
  return (
    <NlButton
      size="sm"
      selected={pressed}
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
  children: ReactNode
}

function StripShell({ label, shortLabel, meterId, level, onFader, live, heard = false, onName, nameExpanded, nameTitle, selected = false, numMeterChannels, children }: StripShellProps) {
  const shown = shortLabel ?? label
  return (
    <div
      role="group"
      aria-label={label}
      data-heard={heard}
      data-meter-id={meterId}
      className={cn(
        'flex flex-col w-[76px] shrink-0 min-h-0 border-r border-[var(--nl-line)]',
        selected ? 'bg-[var(--nl-accent-tint)]' : 'bg-[var(--nl-panel)]',
      )}
    >
      <div
        className="flex items-center justify-center gap-1 h-[26px] px-1 text-xs font-semibold min-w-0 shadow-[inset_0_2px_var(--nl-line)]"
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
      <div className="flex flex-1 justify-center gap-1 px-1 min-h-[96px]">
        <NlMeter meterId={meterId} numChannels={numMeterChannels} dim={!live} />
        <NlFader label={label} level={level} onChange={onFader} />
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
}

function NlChannelStrip({ elementId, label, shortLabel, mixerInput, afvElementIds, send, view, listen, numGroups, fxOpen, onToggleFx, detailsOpen, onOpenDetails }: ChannelStripProps) {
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
      <StripButton pressed={cmd.mode === 'on'} onClick={cmd.clickOn} title={cmd.mode === 'on' ? 'On: click to mute' : cmd.mode === 'afv' ? 'Leave AFV and turn on' : 'Off: click to turn on'}>On</StripButton>
      <StripButton pressed={cmd.mode === 'afv'} onClick={cmd.clickAfv} title="Audio follows video: heard only while the source is on air">AFV</StripButton>
    </div>
  )

  return (
    <StripShell
      label={label}
      shortLabel={shortLabel}
      meterId={elementId}
      level={cmd.level}
      onFader={cmd.changeFader}
      live={isRouted(path)}
      heard={heard}
      onName={view === 'simple' ? onOpenDetails : undefined}
      nameExpanded={detailsOpen}
      selected={detailsOpen || fxOpen}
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

function NlMainStrip({ send, view, fxOpen, onToggleFx }: { send: SendFn; view: AudioView; fxOpen: boolean; onToggleFx: () => void }) {
  const cmd = useChannelStripCommands({ elementId: MAIN_ELEMENT_ID, mixerInput: null, send })
  return (
    <StripShell
      label="Main"
      meterId={MAIN_ELEMENT_ID}
      level={cmd.level}
      onFader={cmd.changeFader}
      live={cmd.mode !== 'off'}
      onName={view === 'simple' ? onToggleFx : undefined}
      nameExpanded={fxOpen}
      nameTitle="Effects"
      selected={fxOpen}
    >
      {view === 'full' && <div className="flex"><FxButton elementId={MAIN_ELEMENT_ID} label="Main" open={fxOpen} onToggle={onToggleFx} /></div>}
      <div className="flex">
        <StripButton pressed={cmd.mode === 'on'} onClick={cmd.clickOn} title={cmd.mode === 'on' ? 'On: click to mute the program' : 'Off: click to turn on'}>On</StripButton>
      </div>
    </StripShell>
  )
}

function NlGroupStrip({ bus, send }: { bus: number; send: SendFn }) {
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
    <StripShell label={`Group ${bus}`} meterId={`grp${bus}`} level={level} onFader={onFader} live={!muted}>
      <div className="flex">
        <StripButton pressed={!muted} onClick={clickOn} title={muted ? 'Group off: click to turn on' : 'Group on: click to turn off'}>On</StripButton>
      </div>
    </StripShell>
  )
}

function NlMonitorStrip({ send }: { send: SendFn }) {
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
  return (
    <StripShell label="MON" meterId="monitor" level={level} onFader={onFader} live={!muted}>
      <div className="flex">
        <StripButton pressed={!muted} onClick={clickOn} title={muted ? 'Monitor off: click to turn on' : 'Monitor on: click to turn off'}>On</StripButton>
      </div>
    </StripShell>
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
    <div role="region" aria-label={`${label}: effects and groups`} className="flex flex-wrap items-center gap-1.5 px-2 py-1.5 rounded-[var(--nl-radius-control)] bg-[var(--nl-button)]/40 shrink-0">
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

// ── Header controls ─────────────────────────────────────────────────────────

function ViewSwitch({ view, onChange }: { view: AudioView; onChange: (v: AudioView) => void }) {
  return (
    <div role="group" aria-label="Audio view" className="flex gap-0.5">
      <NlButton size="sm" selected={view === 'simple'} onClick={() => onChange('simple')} title="Listen, On and AFV">Simple</NlButton>
      <NlButton size="sm" selected={view === 'full'} onClick={() => onChange('full')} title="Every button on each channel">Full</NlButton>
    </div>
  )
}

function AudioSettings({ listen, onListen, onOpenFadeTimes }: { listen: ListenMode; onListen: (l: ListenMode) => void; onOpenFadeTimes?: () => void }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const popId = useId()
  const close = useCallback(() => setOpen(false), [])
  useClickOutside(open, rootRef, close)
  return (
    <div ref={rootRef} className="relative">
      <NlButton size="sm" aria-expanded={open} aria-controls={open ? popId : undefined} onClick={() => setOpen((o) => !o)} title="Listening and fade times">
        Settings
      </NlButton>
      {open && (
        <div
          id={popId}
          role="group"
          aria-label="Audio settings"
          className="absolute right-0 top-full mt-1 w-60 p-3 flex flex-col gap-2 rounded-[var(--nl-radius-panel)] bg-[var(--nl-popover)] shadow-[0_8px_24px_#000a] text-[var(--nl-text)]"
          style={{ zIndex: 20 }}
        >
          <div role="group" aria-label="Listen in Simple" className="flex flex-col gap-1">
            <span className="text-xs font-semibold">Listen in Simple</span>
            <div className="flex gap-1">
              <NlButton size="sm" className="flex-1" selected={listen === 'pfl'} onClick={() => onListen('pfl')}>Before fader</NlButton>
              <NlButton size="sm" className="flex-1" selected={listen === 'afl'} onClick={() => onListen('afl')}>After fader</NlButton>
            </div>
            <p className="m-0 text-[11px] text-[var(--nl-text-muted)]">Before (PFL): you hear the channel even when its fader is down. After (AFL): you hear it as the fader sets it.</p>
          </div>
          {onOpenFadeTimes && (
            <NlButton size="sm" onClick={() => { setOpen(false); onOpenFadeTimes() }}>AFV fade times</NlButton>
          )}
        </div>
      )}
    </div>
  )
}

// ── Panel ───────────────────────────────────────────────────────────────────

export interface NlAudioPanelProps {
  send: SendFn
  numGroups?: number
  onHide: () => void
  /** Opens the AFV fade-time settings (Classic's Audio options). */
  onOpenFadeTimes?: () => void
  /** Pops the audio mixer out to its own window. */
  onPopOut?: () => void
}

export function NlAudioPanel({ send, numGroups = 2, onHide, onOpenFadeTimes, onPopOut }: NlAudioPanelProps) {
  const elements = useAudioStore((s) => s.elements)
  const [prefs, setPrefs] = useState<AudioViewPrefs>(() => loadAudioViewPrefs(browserStorage()))
  const updatePrefs = (patch: Partial<AudioViewPrefs>) => setPrefs((p) => {
    const next = { ...p, ...patch }
    saveAudioViewPrefs(browserStorage(), next)
    return next
  })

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
  const showDetails = prefs.view === 'simple' && details !== null && elements.some((e) => e.elementId === details.elementId)

  return (
    <NlPanel
      title="Audio"
      className="flex-1"
      actions={<>
        <ViewSwitch view={prefs.view} onChange={(view) => updatePrefs({ view })} />
        <AudioSettings listen={prefs.listen} onListen={(listen) => updatePrefs({ listen })} onOpenFadeTimes={onOpenFadeTimes} />
        {onPopOut && <NlButton size="sm" variant="ghost" onClick={onPopOut} aria-label="Pop out the Audio panel" title="Open in its own window">Pop out</NlButton>}
        <HideButton panelName="Audio" onHide={onHide} />
      </>}
    >
      {elements.length === 0 ? (
        <p className="m-0 text-xs text-[var(--nl-text-muted)]">No audio channels yet. They appear when the production is running.</p>
      ) : (
        <div className="flex flex-col gap-1.5 flex-1 min-h-0">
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
          <div ref={stripsRef} className="flex flex-1 min-w-[76px] min-h-0 overflow-x-auto overflow-y-hidden rounded-[var(--nl-radius-control)]">
            {hasMain && (
              <NlMainStrip
                send={send}
                view={prefs.view}
                fxOpen={procTarget?.elementId === MAIN_ELEMENT_ID}
                onToggleFx={() => toggleProcessing(MAIN_ELEMENT_ID, 'Main')}
              />
            )}
            <NlMonitorStrip send={send} />
            {inputGroups.map((group) => {
              const strips = group.strips.map((el) => (
                <NlChannelStrip
                  key={el.elementId}
                  elementId={el.elementId}
                  label={el.label}
                  shortLabel={group.multiTrack ? stripTrackLabel(el) : undefined}
                  mixerInput={el.mixerInput}
                  afvElementIds={group.multiTrack ? group.strips.map((s) => s.elementId) : undefined}
                  send={send}
                  view={prefs.view}
                  listen={prefs.listen}
                  numGroups={groupBuses.length}
                  fxOpen={procTarget?.elementId === el.elementId}
                  onToggleFx={isChannelElement(el.elementId) ? () => toggleProcessing(el.elementId, el.label) : undefined}
                  detailsOpen={showDetails && details?.elementId === el.elementId}
                  onOpenDetails={() => openDetails(el.elementId, el.label)}
                />
              ))
              if (!group.multiTrack) return strips
              // All tracks of one source stay together under its name.
              return (
                <div key={group.key} role="group" aria-label={`${group.sourceName} audio tracks`} className="flex flex-col shrink-0 min-h-0">
                  <div className="h-[18px] px-1 text-center text-[11px] font-semibold text-[var(--nl-text-muted)] truncate border-r border-b border-[var(--nl-line)]" title={group.sourceName}>
                    {group.sourceName}
                  </div>
                  <div className="flex flex-1 min-h-0">{strips}</div>
                </div>
              )
            })}
            {groupBuses.map((bus) => <NlGroupStrip key={bus} bus={bus} send={send} />)}
          </div>
          {fxOpen && procTarget && (
            // At least one strip's width stays beside it, so the channel being edited is always visible.
            <NlEffectsPanel
              elementId={procTarget.elementId}
              label={procTarget.label}
              channels={fxChannels}
              coalescer={coalescer}
              onSwitch={switchProcessing}
              onClose={closeProcessing}
              className="shrink-0 w-[min(640px,calc(100%-84px))]"
            />
          )}
          </div>
        </div>
      )}
    </NlPanel>
  )
}
