import { useEffect, useCallback, useState, useRef, type ReactNode } from 'react'
import { useIsTablet } from '@/hooks/useTabletLayout'
import { useIsPhone } from '@/hooks/usePhoneLayout'
import { OperatorLiteNotice } from '@/components/ui/OperatorLiteNotice'
import { PhoneTallyStrip } from './PhoneTallyStrip'
import { cn } from '@/lib/cn'
import { useSearchParams, useNavigate } from 'react-router'
import { useWebRTC } from '@/hooks/useWebRTC'
import { useControllerWs } from '@/hooks/useControllerWs'
import { PageHeader } from '@/components/layout/PageHeader'
import { ProgramPreview, type ProgramPreviewHandle } from './ProgramPreview'
import { PgmPreview, type PgmPreviewHandle } from './PgmPreview'
import { TransitionPanel, TRANSITION_LABELS } from './TransitionPanel'
import { DskPanel } from './DskPanel'
import { MacroBar } from './MacroBar'
import { PipPanel } from './PipPanel'
import { LooksPanel } from './LooksPanel'
import { looksSourcesFromSlots, useMixerInputs } from './useMixerInputs'
import { ClipPanel } from './ClipPanel'
import { GuestPanel } from './GuestPanel'
import { AudioPanel } from './AudioPanel'
import { TimerBar } from './TimerBar'
import { IdleWarningBanner } from './IdleWarningBanner'
import { FlowErrorBanner } from './FlowErrorBanner'
import { NlMultiviewerPanel, NlPgmPanel } from './new-look/MonitorPanels'
import { ByLook } from '@/components/look/ByLook'
import { NlLooksPanel } from './new-look/NlLooksPanel'
import { NlClipPanel } from './new-look/NlClipPanel'
import { NlGuestPanel } from './new-look/NlGuestPanel'
import { NlPipPanel } from './new-look/NlPipPanel'
import { NlControllerPanel, type BusTarget } from './new-look/NlControllerPanel'
import { NlControllerSettings } from './new-look/NlControllerSettings'
import { useControllerSettings } from './new-look/useControllerSettings'
import { useFtbHold } from './new-look/useFtbHold'
import { NlAudioPanel } from './new-look/NlAudioPanel'
import { useLook } from '@/store/look.store'
import { ProductionWorkspace } from './new-look/ProductionWorkspace'
import { usePairedBottomRowMin } from './new-look/usePairedBottomRowMin'
import { LayoutControls, LayoutPicker } from './new-look/LayoutControls'
import { NlPopOutBar, NlTopBar, type PanelButton } from './new-look/NlTopBar'
import { useNewLookLayout } from './new-look/useNewLookLayout'
import { usePopOutAnnounce, usePopOutAutoHide, usePopOutPresence, useTransitionSync } from './new-look/usePopOut'
import { PopOutAutoHideToggle } from './new-look/LayoutControls'
import { POP_OUT_LABELS, popOutUrl, visiblePanels } from '@/lib/pop-out'
import type { PanelKey } from '@/lib/panel-layout'
import type { SplitArea } from './new-look/SplitGroup'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Tooltip } from '@/components/ui/Tooltip'
import { useProductionStore, type PipConfig } from '@/store/production.store'
import { useToastStore } from '@/store/toast.store'
import { pipShowsBlackBehind } from '@/lib/pip'
import { useGuestsStore } from '@/store/guests.store'
import { liveDroppedMixerInputs, droppedPipIndices } from '@/lib/guest-drop'
import { useIsOnAir } from '@/store/programClock.store'
import { useProductionsStore } from '@/store/productions.store'
import { useSourcesStore } from '@/store/sources.store'
import { useGraphicsStore } from '@/store/graphics.store'
import { useOutputsStore } from '@/store/outputs.store'
import { useAudioStore } from '@/store/audio.store'
import { useViewerStore } from '@/store/viewer.store'
import { audioApi, type ApiProduction } from '@/lib/api'
import { ToastContainer } from '@/components/ui/ToastContainer'
import { KeyboardShortcutsDialog } from './KeyboardShortcutsDialog'
import { ShortcutsHelpOverlay } from './ShortcutsHelpOverlay'
import { useKeymapStore } from '@/store/keymap.store'
import { useKeymapDispatcher, BUS_SLOTS, previewSelectActionId, programCutActionId, type ActionHandlers } from '@/lib/keymap'
import { compareMixerInput } from '@/lib/mixer-input-order'
import { PANEL_HELP } from './panelHelp'

// ─── Panel layout persistence ─────────────────────────────────────────────────

const PANELS_STORAGE_KEY = 'ol-studio-panels'

const NO_PANELS: ReadonlySet<PanelKey> = new Set()

type Panels = { multiviewer: boolean; controller: boolean; audio: boolean; pgm: boolean; pip: boolean; fx: boolean; clip: boolean; guests: boolean }

function loadPanels(): Panels {
  try {
    const raw = localStorage.getItem(PANELS_STORAGE_KEY)
    if (raw) {
      const parsed: unknown = JSON.parse(raw)
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const p = parsed as Record<string, unknown>
        return {
          multiviewer: p.multiviewer !== false,
          controller:  p.controller  !== false,
          audio:       p.audio       !== false,
          pgm:         p.pgm         !== false,
          pip:         p.pip         === true,
          fx:          p.fx          === true,
          clip:        p.clip        === true,
          guests:      p.guests      === true,
        }
      }
    }
  } catch {
    // intentionally empty — malformed/inaccessible localStorage falls back to defaults
  }
  return { multiviewer: true, controller: true, audio: true, pgm: true, pip: false, fx: false, clip: false, guests: false }
}

function savePanels(panels: Panels) {
  try {
    localStorage.setItem(PANELS_STORAGE_KEY, JSON.stringify(panels))
  } catch {
    // intentionally empty — best-effort persistence; ignore quota/availability errors
  }
}

// ─── Panel options persistence ────────────────────────────────────────────────

const ALL_TRANSITIONS = [
  'fade', 'dip_to_black',
  'slide_left', 'slide_right', 'slide_up', 'slide_down',
  'push_left', 'push_right', 'push_up', 'push_down',
  'wipe_left', 'wipe_right', 'wipe_up', 'wipe_down',
  'iris_open', 'iris_close', 'clock_wipe', 'blinds', 'checker',
  'noise_dissolve', 'luma_wipe', 'barn_doors', 'star_wipe',
  'pinwheel', 'crosshatch', 'hex_dissolve', 'warp_wipe', 'melt', 'heart_iris',
  'glitch_cut', 'flash_dissolve', 'whip_pan_left', 'whip_pan_right',
  'punch_zoom', 'pixelate_take', 'zoom_blur', 'spin', 'tv_roll',
  'negative_flash', 'ripple',
] as const
const DEFAULT_TRANSITIONS = ['fade', 'slide_left', 'slide_right']

const CONTROLLER_OPTIONS_KEY = 'ol-studio-controller-options'

// Macros panel is deliberately hidden (implementation preserved in code, not wired into the UI yet).
const MACROS_ENABLED = false

type ControllerOptions = { visibleTransitions: string[] }

function loadControllerOptions(): ControllerOptions {
  try {
    const raw = localStorage.getItem(CONTROLLER_OPTIONS_KEY)
    if (raw) {
      const parsed: unknown = JSON.parse(raw)
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const p = parsed as Record<string, unknown>
        const vt = Array.isArray(p.visibleTransitions)
          ? (p.visibleTransitions as unknown[]).filter((t): t is string => typeof t === 'string' && (ALL_TRANSITIONS as readonly string[]).includes(t))
          : []
        return { visibleTransitions: vt.length > 0 ? vt : DEFAULT_TRANSITIONS }
      }
    }
  } catch {
    // intentionally empty — malformed/inaccessible localStorage falls back to defaults
  }
  return { visibleTransitions: DEFAULT_TRANSITIONS }
}

// ─── Icons ────────────────────────────────────────────────────────────────────

function CloseIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <line x1="2" y1="2" x2="14" y2="14" />
      <line x1="14" y1="2" x2="2" y2="14" />
    </svg>
  )
}
function GearIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28Z" />
      <path d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
    </svg>
  )
}
function KeyboardIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h.01M18 14h.01M9 14h6" />
    </svg>
  )
}
function PopOutIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 2H2v12h12V9" />
      <path d="M10 2h4v4" />
      <line x1="14" y1="2" x2="7" y2="9" />
    </svg>
  )
}


function SectionLabel({ icon, children, tooltip, onPopOut, onHide, actions }: { icon: ReactNode; children: string; tooltip?: string; onPopOut?: () => void; onHide?: () => void; actions?: ReactNode }) {
  return (
    <div className="flex items-center gap-1.5 text-[--color-text-muted]">
      {icon}
      <span className="text-[10px] font-semibold uppercase tracking-widest">{children}</span>
      {actions}
      {onPopOut && (
        <button
          type="button"
          onClick={onPopOut}
          title={`Pop out ${children}`}
          className="cursor-pointer hover:text-[--color-text-primary] transition-colors"
        >
          <PopOutIcon />
        </button>
      )}
      {tooltip && (
        <Tooltip content={tooltip}>
          <span className="flex items-center justify-center w-4 h-4 rounded-full border border-zinc-400 text-white hover:border-zinc-200 transition-colors cursor-help text-[10px] font-bold leading-none shrink-0">i</span>
        </Tooltip>
      )}
      {onHide && (
        <button
          type="button"
          onClick={onHide}
          title={`Hide ${children}`}
          className="cursor-pointer hover:text-[--color-text-primary] transition-colors"
        >
          <CloseIcon />
        </button>
      )}
    </div>
  )
}

function MuteIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
    </svg>
  )
}

function MutedIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <line x1="23" y1="9" x2="17" y2="15" />
      <line x1="17" y1="9" x2="23" y2="15" />
    </svg>
  )
}

function FullscreenIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="15 3 21 3 21 9" />
      <polyline points="9 21 3 21 3 15" />
      <line x1="21" y1="3" x2="14" y2="10" />
      <line x1="3" y1="21" x2="10" y2="14" />
    </svg>
  )
}

function ExitFullscreenIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="4 14 10 14 10 20" />
      <polyline points="20 10 14 10 14 4" />
      <line x1="10" y1="14" x2="3" y2="21" />
      <line x1="21" y1="3" x2="14" y2="10" />
    </svg>
  )
}

function MonitorIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  )
}

function MultiviewerIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <rect x="2" y="3" width="20" height="15" rx="2" />
      <line x1="12" y1="3" x2="12" y2="18" strokeOpacity="0.5" />
      <line x1="2" y1="10.5" x2="22" y2="10.5" strokeOpacity="0.5" />
      <path d="M8 22h8M12 18v4" />
    </svg>
  )
}

function ControllerIcon() {
  // T-bar: two bus rails (PGM top, PVW bottom) with a sliding handle — the iconic production switcher control
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <line x1="3" y1="6"  x2="21" y2="6"  />
      <line x1="3" y1="18" x2="21" y2="18" />
      <line x1="12" y1="6" x2="12" y2="18" strokeWidth="1" strokeOpacity="0.35" />
      <rect x="7" y="10" width="10" height="4" rx="2" fill="currentColor" stroke="none" />
    </svg>
  )
}

function AudioIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9v6h4l5 5V4L7 9H3Z" />
      <path d="M17.5 8.5a6 6 0 0 1 0 7" />
    </svg>
  )
}

// ─── Source offset input ───────────────────────────────────────────────────────
// Owns local string state so the field can be freely edited (cleared, typed into)
// without the controlled-value snapping back. Fires the WS message on every valid
// parse. On blur, resets to the last server-confirmed value if the field is blank/invalid.

// Simple draft offset input — no live WS send, just local string state to
// prevent "0 stuck" on controlled inputs. Parent owns the numeric draft value.
function SourceOffsetInput({
  label,
  draftValue,
  onChange,
}: {
  label: string
  draftValue: number
  onChange: (val: number) => void
}) {
  const [text, setText] = useState(() => String(draftValue))

  // Keep text in sync when the parent resets draft (e.g. modal re-opens)
  // but never clobber what the user is actively typing.
  const isFocusedRef = useRef(false)
  useEffect(() => {
    if (!isFocusedRef.current) setText(String(draftValue))
  }, [draftValue])

  return (
    <input
      type="text"
      inputMode="numeric"
      value={text}
      onFocus={() => { isFocusedRef.current = true }}
      onBlur={() => {
        isFocusedRef.current = false
        const parsed = parseFloat(text)
        if (!Number.isFinite(parsed)) setText(String(draftValue))
      }}
      onChange={(e) => {
        const raw = e.target.value
        setText(raw)
        const val = parseFloat(raw)
        if (Number.isFinite(val)) onChange(val)
      }}
      className="flex-1 min-w-0 text-right text-[9px] font-bold bg-transparent border-none focus:outline-none text-orange-500"
      aria-label={`${label} time offset ms`}
    />
  )
}

// ─── Controller options modal content ─────────────────────────────────────────

function ControllerOptionsContent({
  controllerOptions,
  setControllerOptions,
  activeProduction,
  send,
  onClose,
}: {
  controllerOptions: ControllerOptions
  setControllerOptions: (opts: ControllerOptions) => void
  activeProduction: ApiProduction | undefined
  send: (msg: import('@/hooks/useControllerWs').OutboundMessage) => void
  onClose: () => void
}) {
  const sources = useSourcesStore((s) => s.sources)
  const sourceOffsets = useProductionStore((s) => s.sourceOffsets)
  const sourceAudioOffsets = useProductionStore((s) => s.sourceAudioOffsets)

  // All edits are local until Done is pressed.
  const [draftTransitions, setDraftTransitions] = useState<string[]>(
    () => controllerOptions.visibleTransitions,
  )
  const [draftOffsets, setDraftOffsets] = useState<Record<string, number>>(
    () => ({ ...sourceOffsets }),
  )
  const [draftAudioOffsets, setDraftAudioOffsets] = useState<Record<string, number>>(
    () => ({ ...sourceAudioOffsets }),
  )

  // Sort assignments by mixerInput for stable display order
  const assignments = [...(activeProduction?.sources ?? [])].sort((a, b) =>
    compareMixerInput(a.mixerInput, b.mixerInput),
  )

  function handleDone() {
    // Commit transitions
    const opts = { ...controllerOptions, visibleTransitions: draftTransitions }
    setControllerOptions(opts)
    try {
      localStorage.setItem(CONTROLLER_OPTIONS_KEY, JSON.stringify(opts))
    } catch {
      // intentionally empty — best-effort persistence; ignore quota/availability errors
    }

    // Send changed offsets via WS
    for (const { mixerInput } of assignments) {
      const current = sourceOffsets[mixerInput] ?? 0
      const draft   = draftOffsets[mixerInput] ?? 0
      if (draft !== current) {
        send({ type: 'SOURCE_OFFSET_SET', mixerInput, offsetMs: draft })
      }
      const currentAudio = sourceAudioOffsets[mixerInput] ?? 0
      const draftAudio   = draftAudioOffsets[mixerInput] ?? 0
      if (draftAudio !== currentAudio) {
        send({ type: 'SOURCE_AUDIO_OFFSET_SET', mixerInput, offsetMs: draftAudio })
      }
    }

    onClose()
  }

  const TRANSITION_GROUPS: { label: string; gpu?: boolean; types: string[] }[] = [
    { label: 'Mix',      types: ['fade', 'dip_to_black'] },
    { label: 'Slide',    types: ['slide_left', 'slide_right', 'slide_up', 'slide_down'] },
    { label: 'Push',     types: ['push_left', 'push_right', 'push_up', 'push_down'] },
    { label: 'Wipe',     gpu: true, types: ['wipe_left', 'wipe_right', 'wipe_up', 'wipe_down', 'iris_open', 'iris_close', 'clock_wipe', 'blinds', 'checker', 'noise_dissolve', 'luma_wipe', 'barn_doors', 'star_wipe', 'pinwheel', 'crosshatch', 'hex_dissolve', 'warp_wipe', 'melt', 'heart_iris'] },
    { label: 'FX Takes', gpu: true, types: ['glitch_cut', 'flash_dissolve', 'whip_pan_left', 'whip_pan_right', 'punch_zoom', 'pixelate_take', 'zoom_blur', 'spin', 'tv_roll', 'negative_flash', 'ripple'] },
  ]

  const leftColStyle: React.CSSProperties = { width: 96, minWidth: 96, background: '#18181b', borderRight: '1px solid #1e1e1e' }

  return (
    <div className="flex flex-col gap-4">

      <div className="flex flex-wrap gap-4 items-start">

        {/* ── Transitions ─────────────────────────────────────────────────────── */}
        <div className="flex flex-col flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-2">
            <Tooltip content="Choose which transition types appear as chips in the controller. At least one must remain active."><span className="text-[9px] font-bold uppercase tracking-widest text-zinc-500">Visible transitions</span></Tooltip>
            <span className="text-[9px] font-mono font-bold tabular-nums text-orange-500">{draftTransitions.length}/16</span>
          </div>
          <div className="flex flex-col border border-zinc-800 rounded overflow-hidden">
            {TRANSITION_GROUPS.map((group) => (
              <div key={group.label} className="flex items-stretch border-b border-zinc-800 last:border-b-0">
                {/* Group label */}
                <div className="flex items-center gap-1.5 px-3 py-2 shrink-0" style={leftColStyle}>
                  <span className="text-[9px] font-bold uppercase tracking-widest text-zinc-500 whitespace-nowrap">{group.label}</span>
                  {group.gpu && <span className="text-[8px] text-zinc-600 border border-zinc-700 px-1 rounded leading-none shrink-0">GPU</span>}
                </div>
                {/* Chips */}
                <div className="flex flex-wrap gap-1 p-2">
                  {group.types.map((t) => {
                    const active = draftTransitions.includes(t)
                    const isLast = draftTransitions.length === 1 && active
                    const atMax  = draftTransitions.length >= 16 && !active
                    return (
                      <button
                        key={t}
                        type="button"
                        disabled={isLast || atMax}
                        onClick={() => setDraftTransitions(active
                          ? draftTransitions.filter((x) => x !== t)
                          : [...draftTransitions, t])}
                        className={cn(
                          'btn-hardware px-2 py-0.5 text-[9px] font-bold uppercase tracking-widest border transition-colors cursor-pointer whitespace-nowrap',
                          active
                            ? 'text-black bg-orange-500 border-orange-400'
                            : 'text-zinc-500 bg-zinc-900 border-zinc-700 hover:text-zinc-200 hover:border-zinc-500',
                          (isLast || atMax) && 'opacity-40 cursor-not-allowed',
                        )}
                      >
                        {TRANSITION_LABELS[t as keyof typeof TRANSITION_LABELS] ?? t}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ── Source timing ───────────────────────────────────────────────────── */}
        {assignments.length > 0 && (
          <div className="flex flex-col shrink-0 max-lg:shrink max-lg:w-full" style={{ width: 300 }}>
            <div className="flex items-center gap-2 mb-2">
              <span className="text-[9px] font-bold uppercase tracking-widest text-zinc-500">Source timing</span>
              <Tooltip title="Video delay" content={<span className="text-[11px] text-zinc-300 max-w-[200px] leading-relaxed">V: delay the video track relative to audio. A: delay the audio track relative to video. Use to fix lip-sync issues per source.</span>}>
                <span className="flex items-center justify-center w-4 h-4 rounded-full border border-zinc-400 text-white hover:border-zinc-200 transition-colors cursor-help text-[10px] font-bold leading-none shrink-0">i</span>
              </Tooltip>
            </div>
            <div className="flex flex-col border border-zinc-800 rounded overflow-hidden">
              {assignments.map((assignment) => {
                const src  = sources.find((s) => s.id === assignment.sourceId)
                const name = src?.name ?? assignment.mixerInput
                const vVal = draftOffsets[assignment.mixerInput] ?? 0
                const aVal = draftAudioOffsets[assignment.mixerInput] ?? 0
                return (
                  <div key={assignment.mixerInput} className="flex items-stretch border-b border-zinc-800 last:border-b-0">
                    <div className="flex items-center px-3 py-2 shrink-0" style={{ ...leftColStyle, wordBreak: 'break-word', lineHeight: 1.4 }}>
                      <span className="text-[9px] font-bold uppercase tracking-widest text-zinc-500">{name}</span>
                    </div>
                    <div className="flex flex-col gap-1 p-2 flex-1">
                      <div className={cn('flex items-center gap-1.5 border rounded px-2 py-1 text-[9px] font-bold uppercase tracking-widest', vVal !== 0 ? 'border-orange-500 text-orange-500' : 'border-zinc-700 bg-zinc-900')}>
                        <span className="text-zinc-600 shrink-0">V</span>
                        <SourceOffsetInput label={`${name} video`} draftValue={vVal} onChange={(val) => setDraftOffsets((prev) => ({ ...prev, [assignment.mixerInput]: val }))} />
                        <span className="text-zinc-600 shrink-0">ms</span>
                      </div>
                      <div className={cn('flex items-center gap-1.5 border rounded px-2 py-1 text-[9px] font-bold uppercase tracking-widest', aVal !== 0 ? 'border-orange-500 text-orange-500' : 'border-zinc-700 bg-zinc-900')}>
                        <span className="text-zinc-600 shrink-0">A</span>
                        <SourceOffsetInput label={`${name} audio`} draftValue={aVal} onChange={(val) => setDraftAudioOffsets((prev) => ({ ...prev, [assignment.mixerInput]: val }))} />
                        <span className="text-zinc-600 shrink-0">ms</span>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

      </div>

      <div className="flex justify-end pt-3">
        <Button variant="active" size="sm" onClick={handleDone}>Done</Button>
      </div>
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

function PopOutNote({ children }: { children: ReactNode }) {
  return <p className="m-0 p-3 text-sm text-[var(--nl-text-muted)] font-[family-name:var(--nl-font-sans)] normal-case tracking-normal">{children}</p>
}

interface ControllerPageProps {
  /**
   * New look only (OL-114, #317): show just this panel, filling a pop-out
   * window (`/pane/:pane?look=new`), with the same state, commands and
   * keyboard shortcuts as the main window.
   */
  popOut?: PanelKey
}

/**
 * Narrowest Classic controller column (OL-139): its padding (2 x 12), the
 * TransitionPanel frame (2), the 40 px PGM/PVW label column (41 with its
 * border), the tile row's padding (8), three 56 px source buttons with their
 * 1 px gaps (170) and the 224 px transition column (225). The label and
 * transition columns are border-box, so their borders are already inside
 * 40/224 and this is 2 px generous; harmless, it only adds a little slack.
 */
export const CLASSIC_CONTROLLER_MIN_WIDTH = 24 + 2 + 41 + 8 + 3 * 56 + 2 + 225

/**
 * Classic, desktop only (OL-139): the fixed-width columns (Looks, Clips,
 * Guests, PiP) keep their width instead of shrinking, so a too-full bottom row
 * scrolls sideways. Scoped to >1024 px so the tablet rule in index.css
 * (`.panel-col-fixed { flex-shrink: 1 }`, rows wrap) still applies there.
 */
export const CLASSIC_FIXED_COL_DESKTOP_CLASS = 'min-[1025px]:shrink-0'

/**
 * Classic, desktop only (OL-139): floor for the Audio column so it can never
 * collapse to its padding when the row is full: right padding (12), the panel
 * border (2), the 20 px tab rail and one widest 145 px strip, rounded up.
 */
export const CLASSIC_AUDIO_DESKTOP_MIN_CLASS = 'min-[1025px]:min-w-[180px]'

export function ControllerPage({ popOut }: ControllerPageProps = {}) {
  const isTablet = useIsTablet()
  const isPhone = useIsPhone()
  const { cut, auto, ftb, setPvw, pvwInput, pvwPip, pgmPip, pgmInput, pips, setPvwPip, transitionType, transitionDurationMs, activeProductionId, setActiveProduction, afvRampUpMs, afvRampDownMs, dskState, deactivatedExternally, isFtb, ftbActive, applyFtbState, setPgm } = useProductionStore()
  const productions = useProductionsStore((s) => s.productions)
  const fetchProductions = useProductionsStore((s) => s.fetchAll)
  const refreshOneProduction = useProductionsStore((s) => s.refreshOne)
  const fetchSources = useSourcesStore((s) => s.fetchAll)
  const sources = useSourcesStore((s) => s.sources)
  const { slots: mixerSlots } = useMixerInputs()
  const fetchGraphics = useGraphicsStore((s) => s.fetchAll)
  const fetchOutputs = useOutputsStore((s) => s.fetchAll)
  const activeProduction = useProductionsStore((s) => s.productions.find((p) => p.id === activeProductionId))
  const whepEndpoint = useProductionsStore(
    (s) => s.productions.find((p) => p.id === activeProductionId)?.whepEndpoint,
  )
  const pgmWhepEndpoint = useProductionsStore(
    (s) => s.productions.find((p) => p.id === activeProductionId)?.pgmWhepEndpoint,
  )
  const whepOutputUrls = useProductionsStore(
    (s) => s.productions.find((p) => p.id === activeProductionId)?.whepOutputUrls,
  )
  const outputs = useOutputsStore((s) => s.outputs)
  const pgmChannels = [
    ...(pgmWhepEndpoint ? [{ label: 'PGM', url: pgmWhepEndpoint }] : []),
    ...(whepOutputUrls ?? []).map(({ outputId, url }) => ({
      label: outputs.find((o) => o.id === outputId)?.name ?? 'Output',
      url,
    })),
  ]
  const [selectedMvUrl, setSelectedMvUrl] = useState<string | undefined>(undefined)
  const [selectedPgmUrl, setSelectedPgmUrl] = useState<string | undefined>(undefined)
  const mvAudioTrackCount = useViewerStore((s) => s.audioTrackCount)
  const [mvAudioOn, setMvAudioOn] = useState(false)
  const [mvAudioTrack, setMvAudioTrack] = useState(1)
  const [pgmAudioOn, setPgmAudioOn] = useState(false)
  const [pgmAudioTrack, setPgmAudioTrack] = useState(0)
  const [pgmAudioTrackCount, setPgmAudioTrackCount] = useState(0)
  const isOnAir = useIsOnAir()

  useEffect(() => {
    void fetchProductions()
    void fetchSources()
    void fetchGraphics()
    void fetchOutputs()
  }, [fetchProductions, fetchSources, fetchGraphics, fetchOutputs])

  const [searchParams] = useSearchParams()
  // Classic keeps its own saved panels (`ol-studio-panels`); the new look has
  // its panels, sizes and lock under a separate key (OL-108a, #325), so
  // neither look changes the other's layout.
  const isNewLook = useLook() === 'new'
  const newLookLayout = useNewLookLayout()
  const [classicPanels, setClassicPanels] = useState<Panels>(loadPanels)
  // Resizable panels on desktop only. Tablets keep the stacked layout without
  // dividers, and phones the read-only ADR-001 view, in both looks.
  const resizable = isNewLook && !isTablet && !isPhone
  // A new-look pop-out window shows one panel (OL-114, #317). Classic never gets here.
  const popOutPanel: PanelKey | null = isNewLook ? popOut ?? null : null
  // Shortcuts work in the main window and in the controller pop-out, with the same keys.
  const shortcutsHere = popOutPanel === null || popOutPanel === 'controller'
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [isPgmFullscreen, setIsPgmFullscreen] = useState(false)
  const [controllerOptions, setControllerOptions] = useState<ControllerOptions>(loadControllerOptions)
  // New-look controller settings (OL-109a, #334), saved apart from Classic's controller options.
  const [nlControllerSettings, setNlControllerSettings] = useControllerSettings()
  const [nlSettingsOpen, setNlSettingsOpen] = useState(false)
  const [audioOptionsOpen, setAudioOptionsOpen] = useState(false)
  const [rampUpMsText, setRampUpMsText] = useState(() => String(afvRampUpMs))
  const [rampDownMsText, setRampDownMsText] = useState(() => String(afvRampDownMs))
  useEffect(() => {
    if (audioOptionsOpen) {
      setRampUpMsText(String(afvRampUpMs))
      setRampDownMsText(String(afvRampDownMs))
    }
  }, [audioOptionsOpen]) // eslint-disable-line react-hooks/exhaustive-deps
  const [controllerOptionsOpen, setControllerOptionsOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const multiviewerRef = useRef<HTMLDivElement>(null)
  const pgmRef = useRef<HTMLDivElement>(null)
  const programPreviewRef = useRef<ProgramPreviewHandle>(null)
  const pgmPreviewRef = useRef<PgmPreviewHandle>(null)

  // New-look windows (OL-114, #317): a pop-out tells the main window it is
  // open; the main window hides the panel there (unless turned off) and marks
  // its button. The hiding is worked out here at render time and never saved:
  // the saved layout keeps saying what the user chose, so closing the pop-out
  // brings the panel back by construction, in this tab or any other.
  const [popOutAutoHide, setPopOutAutoHide] = usePopOutAutoHide()
  // Popped-out panels turned on again by hand in this window: shown in both
  // places until that pop-out closes.
  const [shownByHand, setShownByHand] = useState<ReadonlySet<PanelKey>>(() => new Set())
  const setShownByHandFor = useCallback((key: PanelKey, on: boolean) => {
    setShownByHand((prev) => {
      if (prev.has(key) === on) return prev
      const next = new Set(prev)
      if (on) next.add(key)
      else next.delete(key)
      return next
    })
  }, [])
  usePopOutAnnounce(popOutPanel ? activeProductionId : null, popOutPanel)
  const poppedOut = usePopOutPresence(isNewLook && !popOutPanel ? activeProductionId : null, {
    // The next pop-out of this panel hides it again.
    onClosed: (panel) => setShownByHandFor(panel, false),
  })
  const panels: Panels = isNewLook
    ? visiblePanels(newLookLayout.layout.panels, popOutAutoHide ? poppedOut : NO_PANELS, shownByHand)
    : classicPanels
  // With the new-look PGM row on, the bottom row keeps room for the PGM and the
  // source buttons (OL-134, #399). With it off, the static minimum, as before.
  const nlBottomRowMin = usePairedBottomRowMin(resizable && !popOutPanel && panels.controller && nlControllerSettings.showPgmRow)

  const togglePanel = (key: keyof Panels) => {
    if (popOutPanel) {
      // Hide in a pop-out closes the window; the main window brings the panel back.
      window.close()
      return
    }
    if (isNewLook) {
      if (poppedOut.has(key)) {
        // Turned on by hand while popped out: shown in both places. Turned off
        // by hand: hidden in the saved layout, so closing the pop-out leaves it off.
        const on = !panels[key]
        setShownByHandFor(key, on)
        newLookLayout.setPanelVisible(key, on)
        return
      }
      newLookLayout.togglePanel(key)
      return
    }
    setClassicPanels(prev => {
      const next = { ...prev, [key]: !prev[key] }
      savePanels(next)
      return next
    })
  }

  useEffect(() => {
    const paramId = searchParams.get('production')
    if (paramId) {
      if (paramId !== activeProductionId) setActiveProduction(paramId)
      return
    }
    if (activeProductionId) return
    const active = [...productions].reverse().find((p) => p.status === 'active')
    if (active) setActiveProduction(active.id)
  }, [productions, activeProductionId, setActiveProduction, searchParams])

  const navigate = useNavigate()
  useEffect(() => {
    // A pop-out stays where it is; its banner says the production stopped.
    if (!deactivatedExternally || popOutPanel) return
    void navigate('/productions')
  }, [deactivatedExternally, navigate, popOutPanel])

  // The same transition and duration in every new-look window in this browser.
  useTransitionSync(isNewLook)

  // WebRTC only when multiviewer is enabled — passing null triggers clean disconnect
  const multiviewerShown = popOutPanel ? popOutPanel === 'multiviewer' : panels.multiviewer
  useWebRTC(multiviewerShown ? (selectedMvUrl ?? whepEndpoint ?? null) : null)

  // WebSocket stays connected regardless of panel visibility (syncs tally + audio state)
  const send = useControllerWs(activeProductionId)

  const setElements = useAudioStore((s) => s.setElements)

  useEffect(() => {
    if (!activeProductionId) return
    setElements([], activeProductionId)
    if (activeProduction?.status !== 'active') return
    let cancelled = false
    void audioApi.discoverElements(activeProductionId).then((elements) => {
      if (!cancelled) setElements(elements, activeProductionId)
    }).catch(() => {})
    void refreshOneProduction(activeProductionId).catch(() => {})
    return () => { cancelled = true }
  }, [activeProductionId, activeProduction?.status, setElements, refreshOneProduction])

  // Non-blocking warning (studio#170): a PiP with no background whose zones
  // don't cover the frame draws over black, so taking it turns the rest of
  // programme black with no other hint. Warn, but never prevent the take.
  const addToast = useToastStore((s) => s.addToast)
  const warnIfPipShowsBlack = useCallback((pipIdx: number | null | undefined) => {
    if (pipIdx === null || pipIdx === undefined) return
    const pip = pips[pipIdx]
    if (pip && pipShowsBlackBehind(pip)) {
      addToast(`PiP ${pipIdx + 1} has no background — programme will show black behind it`, 'info')
    }
  }, [pips, addToast])

  const handleCut = useCallback(() => {
    if (pvwPip !== null && pvwPip !== undefined) {
      warnIfPipShowsBlack(pvwPip)
      send({ type: 'TAKE', afvRampUpMs, afvRampDownMs })
    } else {
      cut()
      send({ type: 'CUT', mixerInput: pvwInput ?? '', afvRampUpMs, afvRampDownMs })
    }
  }, [pvwPip, pvwInput, cut, send, afvRampUpMs, afvRampDownMs, warnIfPipShowsBlack])

  const handleAuto = useCallback(() => {
    if (pvwPip !== null && pvwPip !== undefined) {
      warnIfPipShowsBlack(pvwPip)
      send({ type: 'TAKE', transitionType, durationMs: transitionDurationMs, afvRampUpMs, afvRampDownMs })
    } else {
      auto()
      send({ type: 'TRANSITION', mixerInput: pvwInput ?? '', transitionType, durationMs: transitionDurationMs, afvRampUpMs, afvRampDownMs })
    }
  }, [pvwPip, pvwInput, auto, send, transitionType, transitionDurationMs, afvRampUpMs, afvRampDownMs, warnIfPipShowsBlack])

  const handleFtb = useCallback(() => { ftb(); send({ type: 'FTB', durationMs: transitionDurationMs }) }, [ftb, send, transitionDurationMs])
  const handleSetOvl = useCallback((alpha: number) => { send({ type: 'SET_OVL', alpha }) }, [send])

  const handleSelectPvw = useCallback((mixerInput: string) => {
    setPvw(mixerInput)
    send({ type: 'SET_PVW', mixerInput })
  }, [setPvw, send])

  const handleSelectPvwPip = useCallback((pip: number) => {
    setPvwPip(pip)
    send({ type: 'SELECT_PVW_PIP', pip })
  }, [setPvwPip, send])

  const handleApplyPip = useCallback((pip: number, config: PipConfig) => {
    send({ type: 'SET_PIP', pip, bg: config.bg, zones: config.zones, transforms: config.transforms })
  }, [send])

  // Sources sorted by mixerInput — index 0 = key '1', index 1 = key '2', etc.
  const sortedSources = [...(activeProduction?.sources ?? [])].sort((a, b) =>
    compareMixerInput(a.mixerInput, b.mixerInput),
  )

  // Guest mixer inputs currently muted (GUEST_STATE.muted, open-live#382) — fed
  // into the vision-mixer PGM/PVW tiles (TransitionPanel) so a muted guest's
  // mic-muted badge is visible there too, not just in the Guests panel
  // (studio#163 requirement 5).
  const guestsMap = useGuestsStore((s) => s.guests)
  const mutedGuestMixerInputs = new Set(
    Object.values(guestsMap).filter((g) => g.muted).map((g) => g.mixerInput),
  )

  // Guest inputs that dropped (`GUEST_STATE` state:'left') while live — surfaced
  // as a "guest dropped" warning on the vision-mixer PGM/PVW tiles and PiP
  // buttons so the operator gets an explicit drop signal (studio#193). Warning
  // only: the operator still chooses which source to cut to. The live/PiP check
  // uses the same PGM state that drives tally, so no new backend contract is
  // needed — the connect-time snapshot already carries it.
  const droppedInputs = useGuestsStore((s) => s.droppedInputs)
  const droppedGuestMixerInputs = liveDroppedMixerInputs(droppedInputs, { pgmInput, pgmPip, pips })
  const droppedGuestPipIdxs = droppedPipIndices(pips, droppedInputs)

  // Keyboard shortcuts resolve through the keymap-as-data dispatcher
  // (studio#173) rather than a hardcoded key ladder. The default keymap
  // reproduces the historical bindings exactly; see src/lib/keymap.
  const keymap = useKeymapStore((s) => s.keymap)

  // Select bus slot `slot` (1–9) on preview. Slots address sources first, then
  // PiPs (which follow sources in the numbering). No-op when the slot is empty
  // or already live on program.
  const selectPreviewSlot = (slot: number) => {
    const idx = slot - 1
    if (idx < sortedSources.length) {
      const source = sortedSources[idx]
      if (!source) return
      const isOnPgm = pgmInput === source.mixerInput && pgmPip === null
      if (isOnPgm) return
      handleSelectPvw(source.mixerInput)
    } else {
      const pipIdx = idx - sortedSources.length
      if (pipIdx < pips.length) {
        const isOnPgm = pgmPip === pipIdx
        if (isOnPgm) return
        handleSelectPvwPip(pipIdx)
      }
    }
  }

  // Cut a source or a PiP straight to program: Shift+number, and in the new
  // look Shift+click and the PGM row (OL-109a, #334), so all give the same
  // result. No-op when it is already on program.
  const cutToProgram = (target: BusTarget) => {
    if (target.kind === 'input') {
      const isOnPgm = pgmInput === target.mixerInput && pgmPip === null
      if (isOnPgm) return
      if (isNewLook) {
        // Show the result at once: this source on air, the one that was on air next.
        // The server's TALLY confirms it. Classic keeps its swap until then.
        setPgm(target.mixerInput)
        if (pgmInput !== null && pgmPip === null) setPvw(pgmInput)
      } else {
        cut()
      }
      send({ type: 'CUT', mixerInput: target.mixerInput, afvRampUpMs, afvRampDownMs })
    } else {
      if (target.pip < 0 || target.pip >= pips.length) return
      const isOnPgm = pgmPip === target.pip
      if (isOnPgm) return
      warnIfPipShowsBlack(target.pip)
      send({ type: 'TAKE', pip: target.pip, afvRampUpMs, afvRampDownMs })
    }
  }

  // Hot-cut bus slot `slot` (1–9) straight to program (Shift+number).
  const cutProgramSlot = (slot: number) => {
    const idx = slot - 1
    if (idx < sortedSources.length) {
      const source = sortedSources[idx]
      if (!source) return
      cutToProgram({ kind: 'input', mixerInput: source.mixerInput })
    } else {
      const pipIdx = idx - sortedSources.length
      if (pipIdx < pips.length) cutToProgram({ kind: 'pip', pip: pipIdx })
    }
  }

  // New look: a click on a source button puts it next. The source on air cannot be chosen.
  const selectNext = (target: BusTarget) => {
    if (target.kind === 'input') {
      if (pgmInput === target.mixerInput && pgmPip === null) return
      handleSelectPvw(target.mixerInput)
    } else {
      if (pgmPip === target.pip) return
      handleSelectPvwPip(target.pip)
    }
  }

  // New look: Fade to black is a hold (OL-109a, #334), on the button and on its
  // key. It asks for black or picture explicitly, and shows the state the server
  // reports (FTB_STATE), so a fade from Companion or another client shows too.
  const nlBlack = ftbActive ?? isFtb
  const ftbHold = useFtbHold({
    black: nlBlack,
    holdEnabled: nlControllerSettings.ftbHold,
    onFade: () => { applyFtbState(true); send({ type: 'FTB', active: true, durationMs: transitionDurationMs }) },
    onRestore: () => { applyFtbState(false); send({ type: 'FTB', active: false, durationMs: transitionDurationMs }) },
  })

  const keymapHandlers: ActionHandlers = {
    'transition.cut': handleCut,
    'transition.auto': handleAuto,
    'transition.ftb': handleFtb,
    'dsk.toggleLayer0': () => {
      const next = !(dskState[0] ?? false)
      send({ type: 'DSK_TOGGLE', layer: 0, visible: next })
    },
  }
  for (const slot of BUS_SLOTS) {
    keymapHandlers[previewSelectActionId(slot)] = () => selectPreviewSlot(slot)
    keymapHandlers[programCutActionId(slot)] = () => cutProgramSlot(slot)
  }
  // New look: the Fade to black key starts the hold; letting go of it ends it (below).
  if (isNewLook) keymapHandlers['transition.ftb'] = (event) => { if (!event.repeat) ftbHold.press() }

  // Phone tier (<768px) is read-only — no state-mutating shortcuts (#105).
  // Off while the new-look controller settings are open, so Space in the dialog does not cut.
  // New-look pop-outs other than the controller have no shortcuts, and say so (OL-114, #317).
  useKeymapDispatcher({ enabled: !isPhone && !nlSettingsOpen && shortcutsHere, keymap, handlers: keymapHandlers })

  const ftbRelease = ftbHold.release
  useEffect(() => {
    if (!isNewLook || !shortcutsHere) return
    const ftbCodes = new Set(Object.keys(keymap).filter((chord) => keymap[chord] === 'transition.ftb').map((chord) => chord.split('+').pop()))
    const onKeyUp = (event: KeyboardEvent) => { if (ftbCodes.has(event.code)) ftbRelease() }
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', ftbRelease)
    return () => {
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', ftbRelease)
    }
  }, [isNewLook, shortcutsHere, keymap, ftbRelease])

  // `?` opens the read-only shortcuts cheat sheet (studio#175). It is not a
  // bindable action — it is a fixed help key — so it lives outside the keymap
  // dispatcher. Ignored while typing in a field, and while the rebinding dialog
  // is open so the two overlays never stack.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '?' || event.ctrlKey || event.altKey || event.metaKey) return
      const target = event.target
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return
      if (shortcutsOpen) return
      event.preventDefault()
      setHelpOpen(true)
    }
    if (!shortcutsHere) return
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [shortcutsOpen, shortcutsHere])

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === multiviewerRef.current)
      setIsPgmFullscreen(document.fullscreenElement === pgmRef.current)
    }
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [])

  const handleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen()
    } else {
      void multiviewerRef.current?.requestFullscreen()
    }
  }, [])

  const handlePgmFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen()
    } else {
      void pgmRef.current?.requestFullscreen()
    }
  }, [])

  const handleDskToggle = (layer: number, visible: boolean) => {
    send({ type: 'DSK_TOGGLE', layer, visible })
  }

  const handleMacroExec = (macroId: string) => {
    send({ type: 'MACRO_EXEC', macroId })
  }

  const PipIcon = () => (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" width="20" height="20">
      <rect x="1" y="2" width="14" height="12" rx="1"/>
      <rect x="9" y="8" width="5" height="4" rx="0.5" fill="currentColor" stroke="none"/>
    </svg>
  )


  const LooksIcon = () => (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" width="20" height="20">
      <circle cx="8" cy="8" r="5.5"/>
      <path d="M5 8a3 3 0 0 1 6 0" strokeLinecap="round"/>
      <circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none"/>
    </svg>
  )

  // Film-strip / play glyph for the clip bin panel.
  const ClipIcon = () => (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" width="20" height="20">
      <rect x="1.5" y="3" width="13" height="10" rx="1"/>
      <line x1="1.5" y1="6" x2="14.5" y2="6" strokeOpacity="0.4"/>
      <line x1="1.5" y1="10" x2="14.5" y2="10" strokeOpacity="0.4"/>
      <path d="M6.5 6.5v3l3-1.5-3-1.5Z" fill="currentColor" stroke="none"/>
    </svg>
  )

  // People / call glyph for the guest-calling panel (epic open-live#208, studio#138).
  const GuestsIcon = () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="20" height="20">
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  )

  const numPips = activeProduction?.values?.num_pips !== undefined ? parseInt(String(activeProduction.values.num_pips), 10) : 0

  // Clip-type sources assigned to this production, in mixerInput order. Drives
  // the clip cueing/playback operator panel (epic open-live#206, studio#145).
  const clipSources = sortedSources
    .map((assignment) => {
      const src = sources.find((s) => s.id === assignment.sourceId)
      return { mixerInput: assignment.mixerInput, name: src?.name ?? assignment.mixerInput, streamType: src?.streamType }
    })
    .filter((s) => s.streamType === 'clip')
    .map(({ mixerInput, name }) => ({ mixerInput, name }))
  // Every clip-type source in the library — the picker offers all of them, not
  // just the one assigned to the slot (open-live-studio#202).
  const clipLibrary = sources
    .filter((s) => s.streamType === 'clip')
    .map((s) => ({ id: s.id, name: s.name }))

  const PANEL_ICONS = [
    { key: 'multiviewer', Icon: MultiviewerIcon },
    { key: 'pgm',         Icon: MonitorIcon     },
    { key: 'controller',  Icon: ControllerIcon  },
    ...(numPips > 0 ? [{ key: 'pip', Icon: PipIcon } as const] : []),
    { key: 'clip',        Icon: ClipIcon        },
    { key: 'guests',      Icon: GuestsIcon       },
    { key: 'audio',       Icon: AudioIcon        },
    { key: 'fx',          Icon: LooksIcon        },
  ] as const
  // New-look top bar (OL-108b, #326): the same panels, with names. PiP is only
  // offered when the production has PiPs, as in Classic.
  const NL_PANEL_BUTTONS: PanelButton[] = [
    { key: 'multiviewer', label: 'Multiviewer' },
    { key: 'pgm',         label: 'PGM' },
    { key: 'controller',  label: 'Controller' },
    ...(numPips > 0 ? [{ key: 'pip', label: 'PiP' } as const] : []),
    { key: 'clip',        label: 'Clips' },
    { key: 'guests',      label: 'Guests' },
    { key: 'audio',       label: 'Audio' },
    { key: 'fx',          label: 'Looks' },
  ]

  // New-look Pop out (OL-114, #317): every panel, in the new look. Not offered inside a pop-out.
  const nlPopOut = (panel: PanelKey) => activeProductionId && !popOutPanel
    ? () => { window.open(popOutUrl(panel, activeProductionId), '_blank', 'noopener') }
    : undefined

  const showBottomRow = panels.controller || panels.audio || (panels.pip && numPips > 0) || panels.fx || panels.clip || panels.guests
  const classicFixedCol = isNewLook ? undefined : CLASSIC_FIXED_COL_DESKTOP_CLASS

  // Panel content shared by both looks' layouts (Classic's fixed row and the
  // new look's resizable one, OL-108a #325), so the panels are the same in both.
  const multiviewerPanel = (
    <ByLook
      newLook={
        <NlMultiviewerPanel
          panelRef={multiviewerRef}
          multiviewerUrl={whepEndpoint}
          channels={pgmChannels}
          selectedUrl={selectedMvUrl}
          onSelectUrl={setSelectedMvUrl}
          isFullscreen={isFullscreen}
          onFullscreen={handleFullscreen}
          onPopOut={nlPopOut('multiviewer')}
          onHide={() => togglePanel('multiviewer')}
          onSetOvl={handleSetOvl}
        />
      }
      classic={
        <div className="flex-1 min-w-0 min-h-0 flex flex-col gap-1.5" ref={multiviewerRef}>
          <div className="flex-none">
            <SectionLabel
              icon={<MultiviewerIcon />}
              tooltip={PANEL_HELP.multiviewer}
              onPopOut={activeProductionId ? () => { window.open(`/pane/multiviewer?production=${activeProductionId}`, '_blank', 'noopener') } : undefined}
              onHide={() => togglePanel('multiviewer')}
              actions={
                <>
                  {pgmChannels.length > 1 && pgmChannels.map((ch) => {
                    const active = ch.url === (selectedMvUrl ?? pgmChannels[0]?.url)
                    return (
                      <button
                        key={ch.url}
                        type="button"
                        onClick={() => setSelectedMvUrl(ch.url)}
                        className={cn('text-[9px] font-bold uppercase tracking-widest cursor-pointer transition-colors px-1', active ? 'text-orange-500' : 'hover:text-[--color-text-primary]')}
                      >
                        {ch.label}
                      </button>
                    )
                  })}
                  {mvAudioTrackCount > 1 && (
                    <select
                      value={mvAudioTrack}
                      onChange={(e) => setMvAudioTrack(parseInt(e.target.value, 10))}
                      className="text-[9px] font-bold uppercase tracking-widest cursor-pointer bg-zinc-900 border border-zinc-700 text-zinc-400 px-1 py-0.5 focus:outline-none focus:border-orange-500"
                    >
                      {Array.from({ length: mvAudioTrackCount }, (_, i) =>
                        i === 0 ? 'PGM' : i === 1 ? 'MON' : `AUX${i - 1}`
                      ).map((label, i) => (
                        <option key={i} value={i}>{label}</option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const next = !mvAudioOn
                      setMvAudioOn(next)
                      programPreviewRef.current?.setVideoMuted(!next || mvAudioTrackCount > 1)
                    }}
                    title={mvAudioOn ? 'Mute monitor' : 'Unmute monitor'}
                    className={cn('cursor-pointer transition-colors', mvAudioOn ? 'text-orange-500' : 'text-[--color-text-muted] hover:text-[--color-text-primary]')}
                  >
                    {mvAudioOn ? <MuteIcon /> : <MutedIcon />}
                  </button>
                  <button
                    type="button"
                    onClick={handleFullscreen}
                    title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                    className="cursor-pointer hover:text-[--color-text-primary] transition-colors"
                  >
                    {isFullscreen ? <ExitFullscreenIcon /> : <FullscreenIcon />}
                  </button>
                </>
              }
            >
              Multiviewer
            </SectionLabel>
          </div>
          <div className="flex-1 min-h-0 flex items-center justify-center">
            <ProgramPreview
              ref={programPreviewRef}
              audioOn={mvAudioOn}
              onAudioOnChange={setMvAudioOn}
              audioTrack={mvAudioTrack}
              onAudioTrackChange={setMvAudioTrack}
            />
          </div>
        </div>
      }
    />
  )
  const pgmPanel = (
    <ByLook
      newLook={
        <NlPgmPanel
          panelRef={pgmRef}
          channels={pgmChannels}
          selectedUrl={selectedPgmUrl}
          onSelectUrl={setSelectedPgmUrl}
          isFullscreen={isPgmFullscreen}
          onFullscreen={handlePgmFullscreen}
          onPopOut={nlPopOut('pgm')}
          onHide={() => togglePanel('pgm')}
        />
      }
      classic={
        <div className="flex-1 min-w-0 min-h-0 flex flex-col gap-1.5" ref={pgmRef}>
          <div className="flex-none">
            <SectionLabel
              icon={<MonitorIcon />}
              tooltip={PANEL_HELP.pgm}
              onPopOut={activeProductionId ? () => { window.open(`/pane/pgm?production=${activeProductionId}`, '_blank', 'noopener') } : undefined}
              onHide={() => togglePanel('pgm')}
              actions={
                <>
                  {pgmChannels.length > 1 && pgmChannels.map((ch) => {
                    const active = ch.url === (selectedPgmUrl ?? pgmChannels[0]?.url)
                    return (
                      <button
                        key={ch.url}
                        type="button"
                        onClick={() => setSelectedPgmUrl(ch.url)}
                        className={cn('text-[9px] font-bold uppercase tracking-widest cursor-pointer transition-colors px-1', active ? 'text-orange-500' : 'hover:text-[--color-text-primary]')}
                      >
                        {ch.label}
                      </button>
                    )
                  })}
                  {pgmAudioTrackCount > 1 && (
                    <select
                      value={pgmAudioTrack}
                      onChange={(e) => setPgmAudioTrack(parseInt(e.target.value, 10))}
                      className="text-[9px] font-bold uppercase tracking-widest cursor-pointer bg-zinc-900 border border-zinc-700 text-zinc-400 px-1 py-0.5 focus:outline-none focus:border-orange-500"
                    >
                      {Array.from({ length: pgmAudioTrackCount }, (_, i) =>
                        i === 0 ? 'PGM' : i === 1 ? 'MON' : `AUX${i - 1}`
                      ).map((label, i) => (
                        <option key={i} value={i}>{label}</option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const next = !pgmAudioOn
                      setPgmAudioOn(next)
                      pgmPreviewRef.current?.setVideoMuted(!next || pgmAudioTrackCount > 1)
                    }}
                    title={pgmAudioOn ? 'Mute monitor' : 'Unmute monitor'}
                    className={cn('cursor-pointer transition-colors', pgmAudioOn ? 'text-orange-500' : 'text-[--color-text-muted] hover:text-[--color-text-primary]')}
                  >
                    {pgmAudioOn ? <MuteIcon /> : <MutedIcon />}
                  </button>
                  <button
                    type="button"
                    onClick={handlePgmFullscreen}
                    title={isPgmFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                    className="cursor-pointer hover:text-[--color-text-primary] transition-colors"
                  >
                    {isPgmFullscreen ? <ExitFullscreenIcon /> : <FullscreenIcon />}
                  </button>
                </>
              }
            >
              PGM
            </SectionLabel>
          </div>
          <div className="flex-1 min-h-0 flex items-center justify-center">
            <PgmPreview
              ref={pgmPreviewRef}
              channels={pgmChannels}
              selectedUrl={selectedPgmUrl}
              onSelectUrl={setSelectedPgmUrl}
              audioOn={pgmAudioOn}
              onAudioOnChange={setPgmAudioOn}
              audioTrack={pgmAudioTrack}
              onAudioTrackChange={setPgmAudioTrack}
              onAudioTrackCount={setPgmAudioTrackCount}
            />
          </div>
        </div>
      }
    />
  )
  const openControllerPane = nlPopOut('controller')
  const classicControllerContent = (
    <>
      <SectionLabel icon={<ControllerIcon />} tooltip={PANEL_HELP.controller} onPopOut={activeProductionId ? () => { window.open(`/pane/controller?production=${activeProductionId}`, '_blank', 'noopener') } : undefined} onHide={() => togglePanel('controller')} actions={
        <>
          <button type="button" onClick={() => setHelpOpen(true)} title="Shortcuts cheat sheet (press ?)" className="cursor-pointer hover:text-[--color-text-primary] transition-colors text-sm font-bold leading-none">?</button>
          <button type="button" onClick={() => setShortcutsOpen(true)} title="Keyboard shortcuts" className="cursor-pointer hover:text-[--color-text-primary] transition-colors"><KeyboardIcon /></button>
          <button type="button" onClick={() => setControllerOptionsOpen(true)} title="Controller options" className="cursor-pointer hover:text-[--color-text-primary] transition-colors"><GearIcon /></button>
        </>
      }>Controller</SectionLabel>
      <div className="flex flex-col flex-1 gap-2 overflow-y-auto min-h-0">
        <TransitionPanel onCut={handleCut} onAuto={handleAuto} onFtb={handleFtb} onSelectPvw={handleSelectPvw} onSetOvl={handleSetOvl} onSelectPvwPip={handleSelectPvwPip} pips={pips} pgmPip={pgmPip} pvwPip={pvwPip} className="flex-1" visibleTransitions={controllerOptions.visibleTransitions} mutedMixerInputs={mutedGuestMixerInputs} droppedMixerInputs={droppedGuestMixerInputs} droppedPipIdxs={droppedGuestPipIdxs} />
        <DskPanel onToggle={handleDskToggle} />
        {MACROS_ENABLED && activeProductionId && (
          <MacroBar productionId={activeProductionId!} onExec={handleMacroExec} />
        )}
      </div>
    </>
  )
  // New-look controller (OL-109a, #334): one set of source buttons, Shift+click
  // and the PGM row, the transition button, and the hold for Fade to black. OVL
  // is on the multiviewer's Labels instead (OL-110).
  const controllerContent = (
    <ByLook
      newLook={
        <NlControllerPanel
          settings={nlControllerSettings}
          keymap={keymap}
          onSelect={selectNext}
          onCutToAir={cutToProgram}
          onTake={handleCut}
          onTransition={handleAuto}
          ftb={ftbHold}
          black={nlBlack}
          onDskToggle={handleDskToggle}
          onOpenSettings={() => setNlSettingsOpen(true)}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onOpenHelp={() => setHelpOpen(true)}
          onPopOut={openControllerPane}
          onHide={() => togglePanel('controller')}
          mutedMixerInputs={mutedGuestMixerInputs}
          droppedMixerInputs={droppedGuestMixerInputs}
          droppedPipIdxs={droppedGuestPipIdxs}
        />
      }
      classic={classicControllerContent}
    />
  )
  // The controller's names for every input, test pictures and guests included (OL-139).
  const looksSources = looksSourcesFromSlots(mixerSlots)
  // Looks, Clips, Guests and PiP: the new look's versions (OL-113, #316) use the
  // same state and commands as Classic's, which renders exactly as before.
  const fxContent = (
    <ByLook
      newLook={<NlLooksPanel sources={looksSources} send={send} onHide={() => togglePanel('fx')} onPopOut={nlPopOut('fx')} />}
      classic={<>
      <SectionLabel icon={<LooksIcon />} tooltip={PANEL_HELP.looks} onHide={() => togglePanel('fx')}>Looks</SectionLabel>
      <div className="border border-zinc-800 overflow-y-auto flex-1 min-h-0" style={{ background: '#0d0d0d' }}>
        <LooksPanel
          sources={looksSources}
          send={send}
        />
      </div>
    </>}
    />
  )
  const clipContent = (
    <ByLook
      newLook={<NlClipPanel clips={clipSources} library={clipLibrary} send={send} onHide={() => togglePanel('clip')} onPopOut={nlPopOut('clip')} />}
      classic={<>
      <SectionLabel icon={<ClipIcon />} tooltip={PANEL_HELP.clips} onHide={() => togglePanel('clip')}>Clips</SectionLabel>
      <div className="border border-zinc-800 overflow-y-auto flex-1 min-h-0 p-1.5" style={{ background: '#0d0d0d' }}>
        <ClipPanel clips={clipSources} library={clipLibrary} send={send} />
      </div>
    </>}
    />
  )
  const guestsContent = activeProduction ? (
    <ByLook
      newLook={<NlGuestPanel production={activeProduction} send={send} onHide={() => togglePanel('guests')} onPopOut={nlPopOut('guests')} />}
      classic={<>
      <SectionLabel icon={<GuestsIcon />} tooltip={PANEL_HELP.guests} onHide={() => togglePanel('guests')}>Guests</SectionLabel>
      <div className="border border-zinc-800 overflow-y-auto flex-1 min-h-0 p-1.5" style={{ background: '#0d0d0d' }}>
        <GuestPanel production={activeProduction} send={send} />
      </div>
    </>}
    />
  ) : null
  const openPipPane = nlPopOut('pip')
  const pipContent = (
    <ByLook
      newLook={<NlPipPanel onApply={handleApplyPip} onPopOut={openPipPane} onHide={() => togglePanel('pip')} />}
      classic={<>
      <SectionLabel icon={<PipIcon />} tooltip={PANEL_HELP.pip} onPopOut={activeProductionId ? () => { window.open(`/pane/pip?production=${activeProductionId}`, '_blank', 'noopener') } : undefined} onHide={() => togglePanel('pip')}>PiP Editor</SectionLabel>
      <PipPanel onApply={handleApplyPip} className="flex-1 overflow-y-auto min-h-0" />
    </>}
    />
  )
  const numGroups = activeProduction?.values?.num_groups !== undefined ? parseInt(String(activeProduction.values.num_groups), 10) : 2
  const numAuxBuses = activeProduction?.values?.num_aux_buses !== undefined ? parseInt(String(activeProduction.values.num_aux_buses), 10) : 2
  const auxBusPre = activeProduction?.values ? Object.fromEntries(
    Array.from({ length: numAuxBuses }, (_, i) => i + 1)
      .map((bus) => [bus, activeProduction.values![`aux${bus}_pre`] !== false])
  ) : undefined
  const loudnessOn = activeProduction?.values?.ebu_main === true
  const openAudioPane = nlPopOut('audio')
  // New-look audio (OL-111a, #337; OL-111b, #338; OL-111c, #339): same store and commands as Classic's AudioPanel.
  // Starts in Full in the Audio layout.
  const audioContent = (
    <ByLook
      newLook={<NlAudioPanel send={send} numGroups={numGroups} numAuxBuses={numAuxBuses} auxBusPre={auxBusPre} loudnessOn={loudnessOn} audioLayout={newLookLayout.layout.layoutId === 'audio'} onHide={() => togglePanel('audio')} onPopOut={openAudioPane} faderHeight={isTablet ? 160 : undefined} />}
      classic={<>
      <SectionLabel icon={<AudioIcon />} tooltip={PANEL_HELP.audio} onPopOut={activeProductionId ? () => { window.open(`/pane/audio?production=${activeProductionId}`, '_blank', 'noopener') } : undefined} onHide={() => togglePanel('audio')} actions={
        <button type="button" onClick={() => setAudioOptionsOpen(true)} title="Audio options" className="cursor-pointer hover:text-[--color-text-primary] transition-colors"><GearIcon /></button>
      }>Audio</SectionLabel>
      <AudioPanel
        send={send}
        numAuxBuses={numAuxBuses}
        numGroups={numGroups}
        showEbuMain={loudnessOn}
        faderHeight={isTablet ? 160 : undefined}
        auxBusPre={auxBusPre}
      />
    </>}
    />
  )

  // New-look pop-out (OL-114, #317): the one panel, the same content as in the main window.
  const popOutContent = (panel: PanelKey): ReactNode => {
    switch (panel) {
      case 'multiviewer': return multiviewerPanel
      case 'pgm': return pgmPanel
      case 'controller': return controllerContent
      case 'fx': return fxContent
      case 'clip': return clipContent
      case 'guests': return guestsContent ?? <PopOutNote>Loading the production…</PopOutNote>
      case 'pip': return numPips > 0 ? pipContent : <PopOutNote>This production has no PiPs.</PopOutNote>
      case 'audio': return audioContent
    }
  }

  // New-look resizable layout (desktop): the same panel content, in resizable areas.
  const nlColumn = (content: ReactNode) => <div className="flex flex-col gap-2 flex-1 min-w-0 h-full px-1">{content}</div>
  const videoAreas: SplitArea[] = [
    ...(panels.multiviewer ? [{ id: 'multiviewer', label: 'Multiviewer', node: multiviewerPanel } as const] : []),
    ...(panels.pgm ? [{ id: 'pgm', label: 'PGM', node: pgmPanel } as const] : []),
  ]
  const bottomAreas: SplitArea[] = [
    ...(panels.controller ? [{ id: 'controller', label: 'Controller', node: nlColumn(controllerContent) } as const] : []),
    ...(panels.fx ? [{ id: 'fx', label: 'Looks', node: nlColumn(fxContent) } as const] : []),
    ...(panels.clip ? [{ id: 'clip', label: 'Clips', node: nlColumn(clipContent) } as const] : []),
    ...(panels.guests && guestsContent ? [{ id: 'guests', label: 'Guests', node: nlColumn(guestsContent) } as const] : []),
    ...(panels.pip && numPips > 0 && activeProduction?.status === 'active' ? [{ id: 'pip', label: 'PiP Editor', node: nlColumn(pipContent) } as const] : []),
    ...(panels.audio ? [{ id: 'audio', label: 'Audio', node: nlColumn(audioContent) } as const] : []),
  ]

  return (
    <>
    <div className="flex flex-col flex-1 min-h-0" style={{ background: '#000000' }}>
      {popOutPanel ? (
        <NlPopOutBar
          productionName={activeProduction?.name ?? 'Studio'}
          panelLabel={POP_OUT_LABELS[popOutPanel]}
          shortcutsActive={shortcutsHere}
          isOnAir={isOnAir}
        />
      ) : isNewLook ? (
        <NlTopBar
          productionName={activeProduction?.name ?? 'Studio'}
          panelButtons={isPhone ? [] : NL_PANEL_BUTTONS}
          panels={panels}
          onTogglePanel={togglePanel}
          isOnAir={isOnAir}
          poppedOut={poppedOut}
          layoutControls={isPhone ? undefined : (
            <>
              <LayoutPicker layoutId={newLookLayout.layout.layoutId} onChoose={newLookLayout.chooseLayout} />
              <PopOutAutoHideToggle on={popOutAutoHide} onChange={setPopOutAutoHide} />
              {resizable && (
                <LayoutControls
                  locked={newLookLayout.layout.locked}
                  onLockedChange={newLookLayout.setLocked}
                  onReset={newLookLayout.resetSizes}
                />
              )}
            </>
          )}
        />
      ) : (
      <PageHeader
        title={
          <div className="flex items-center gap-3 min-w-0">
            <span className="min-w-0 truncate text-[11px] font-bold uppercase tracking-[0.12em] text-white">
              {activeProduction?.name ?? 'Studio'}
            </span>
            {/* Panel toggle icons — hidden on the phone tier (<768px), where none of
                these panels render (the mixer is replaced by the operator-lite view). */}
            {!isPhone && PANEL_ICONS.map(({ key, Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => togglePanel(key)}
                className={`cursor-pointer transition-colors ${panels[key] ? 'text-orange-500' : 'text-zinc-600'}`}
              >
                <Icon />
              </button>
            ))}
          </div>
        }
        actions={
          /* Timer bar + LIVE button — flush together, same height */
          <div className="flex items-stretch">
            <TimerBar />
            <div
              className={[
                'px-4 flex items-center text-[11px] font-bold uppercase tracking-widest border select-none',
                isOnAir
                  ? 'text-white border-red-600'
                  : 'text-zinc-500 bg-zinc-950 border-l-0 border-zinc-800',
              ].join(' ')}
              style={isOnAir ? { background: 'rgba(160,0,0,0.20)', borderColor: '#cc0000' } : {}}
            >
              <span className="flex items-center gap-1.5">
                <span style={isOnAir ? { color: '#ff2222' } : {}}>●</span>
                LIVE
              </span>
            </div>
          </div>
        }
      />
      )}

      {/* A pop-out window has no Shell, so it shows Studio's messages itself, in a strip
          under its bar that pushes the panel down instead of covering its buttons
          (OL-133, #398). Inside Shell, Shell renders the only one. */}
      {popOut !== undefined && <ToastContainer />}

      {/* Pre-deactivation idle-timeout warning, surfaced where the operator
          actually works (#130). Not rendered on the phone tier, which shows the
          operator-lite notice instead of the mixer. */}
      {(!isPhone || popOutPanel) && <IdleWarningBanner send={send} />}

      {/* The media pipeline stopped on an error (studio#294): persistent until
          the production is active again. Shown on every tier, phone included. */}
      <FlowErrorBanner productionId={activeProductionId} />

      {/* Phone tier (<768px): the mixer / studio controller is NOT rendered. Per
          ADR-001 the essential phone surfaces are read-only Tally + production
          status, shown by PhoneTallyStrip, with the operator-lite notice where
          the mixer would be. See docs/decisions/ADR-001-phone-tier-responsive-mode.md
          (#105, #155). */}
      {popOutPanel ? (
        // The panel fills the pop-out and follows its size; it scrolls rather than being cut off.
        <div data-testid="nl-pop-out" data-panel={popOutPanel} className="nl-surface flex-1 min-h-0 min-w-0 flex flex-col p-2 overflow-auto">
          <div className="flex flex-col flex-1 min-h-0 min-w-0 gap-2">
            {popOutContent(popOutPanel)}
          </div>
        </div>
      ) : isPhone ? (
        <div className="flex flex-1 min-h-0 flex-col overflow-y-auto">
          <OperatorLiteNotice />
          <PhoneTallyStrip />
        </div>
      ) : resizable ? (
        <ProductionWorkspace
          videoAreas={videoAreas}
          bottomAreas={bottomAreas}
          sizes={newLookLayout.layout.sizes}
          locked={newLookLayout.layout.locked}
          onResize={newLookLayout.setSizes}
          onResetPair={newLookLayout.resetPair}
          bottomRowMin={nlBottomRowMin}
        />
      ) : (
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* Video monitors row — Multiviewer + PGM side by side on desktop, stacked on tablet.
            Each panel is a flex-col: label on top, video fills remaining height.
            flex-1 min-w-0 splits horizontal space so max-w-full on the videos
            prevents overflow regardless of how many panels are visible. */}
        {(panels.multiviewer || panels.pgm) && (
          <div className="flex-1 min-h-0 px-4 pt-2 pb-2 overflow-hidden flex flex-row max-lg:flex-col items-stretch gap-6">

            {/* Multiviewer — unmounts fully when disabled, killing the WebRTC connection */}
            {panels.multiviewer && multiviewerPanel}

            {/* PGM — self-contained WebRTC, independent of multiviewer stream */}
            {panels.pgm && pgmPanel}

          </div>
        )}

        {/* Controller + Audio row — fixed height on desktop, wraps and grows on tablet */}
        {showBottomRow && (
          // Classic (OL-139): the row scrolls sideways rather than squeeze the
          // controller's source buttons to nothing when Looks, Clips, PiP and
          // Audio are open beside it.
          <div className={cn('flex flex-none pt-2 pb-3 gap-0 bottom-panel-row', !isNewLook && 'overflow-x-auto')} style={{ height: 392 }}>
            {panels.controller && (
              <div className="px-3 flex flex-col gap-2 min-w-0 flex-1 h-full" style={isNewLook ? undefined : { minWidth: CLASSIC_CONTROLLER_MIN_WIDTH }}>
                {controllerContent}
              </div>
            )}
            {panels.fx && (
              <div className={cn('flex flex-col gap-2 panel-col-fixed h-full', panels.controller ? 'pr-3' : 'px-3', classicFixedCol)} style={{ width: 280 }}>
                {fxContent}
              </div>
            )}
            {panels.clip && (
              <div className={cn('flex flex-col gap-2 panel-col-fixed h-full', panels.controller || panels.fx ? 'pr-3' : 'px-3', classicFixedCol)} style={{ width: 320 }}>
                {clipContent}
              </div>
            )}
            {panels.guests && activeProduction && (
              <div className={cn('flex flex-col gap-2 panel-col-fixed h-full', panels.controller || panels.fx || panels.clip ? 'pr-3' : 'px-3', classicFixedCol)} style={{ width: 320 }}>
                {guestsContent}
              </div>
            )}
            {panels.pip && numPips > 0 && activeProduction?.status === 'active' && (
              <div className={cn(panels.controller || panels.fx ? 'pr-3' : 'px-3', 'flex flex-col gap-2 panel-col-fixed h-full overflow-hidden', classicFixedCol)} style={{ width: 540 }}>
                {pipContent}
              </div>
            )}
            {panels.audio && (
              <div data-testid="classic-audio-col" className={cn('flex flex-col gap-2 flex-1 min-w-0 h-full', panels.controller || panels.fx ? 'pr-3' : 'px-3', !isNewLook && CLASSIC_AUDIO_DESKTOP_MIN_CLASS)}>
                {audioContent}
              </div>
            )}
          </div>
        )}
      </div>
      )}
    </div>

    {/* ── Audio options modal ──────────────────────────────────────────────── */}
    <Modal open={audioOptionsOpen} title="Audio Options" onClose={() => setAudioOptionsOpen(false)} className="max-w-xs">
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <span className="text-[9px] font-bold uppercase tracking-widest text-zinc-500 shrink-0" style={{ width: 80 }}>Ramp Up</span>
          <div className="flex items-center gap-1.5 border border-zinc-700 rounded bg-zinc-900 px-2 py-1">
            <input
              type="number"
              min={0}
              max={5000}
              step={50}
              value={rampUpMsText}
              onChange={(e) => { setRampUpMsText(e.target.value) }}
              onBlur={() => {
                const parsed = parseInt(rampUpMsText, 10)
                const clamped = isNaN(parsed) ? afvRampUpMs : Math.max(0, Math.min(5000, parsed))
                setRampUpMsText(String(clamped))
                const down = parseInt(rampDownMsText, 10)
                send({ type: 'AFV_RAMP_SET', rampUpMs: clamped, rampDownMs: isNaN(down) ? afvRampDownMs : Math.max(0, Math.min(5000, down)) })
              }}
              className="w-16 bg-transparent border-none text-[9px] font-bold text-orange-500 text-right focus:outline-none"
            />
            <span className="text-[9px] font-bold text-zinc-600 shrink-0">ms</span>
          </div>
          <Tooltip title="Ramp Up" content={
            <span className="text-[11px] text-zinc-300 max-w-[200px] leading-relaxed">
              Fade-in time when a channel is brought on-air after a CUT or transition.
            </span>
          }>
            <span className="flex items-center justify-center w-4 h-4 rounded-full border border-zinc-400 text-white hover:border-zinc-200 transition-colors cursor-help text-[10px] font-bold leading-none shrink-0">i</span>
          </Tooltip>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[9px] font-bold uppercase tracking-widest text-zinc-500 shrink-0" style={{ width: 80 }}>Ramp Down</span>
          <div className="flex items-center gap-1.5 border border-zinc-700 rounded bg-zinc-900 px-2 py-1">
            <input
              type="number"
              min={0}
              max={5000}
              step={50}
              value={rampDownMsText}
              onChange={(e) => { setRampDownMsText(e.target.value) }}
              onBlur={() => {
                const parsed = parseInt(rampDownMsText, 10)
                const clamped = isNaN(parsed) ? afvRampDownMs : Math.max(0, Math.min(5000, parsed))
                setRampDownMsText(String(clamped))
                const up = parseInt(rampUpMsText, 10)
                send({ type: 'AFV_RAMP_SET', rampUpMs: isNaN(up) ? afvRampUpMs : Math.max(0, Math.min(5000, up)), rampDownMs: clamped })
              }}
              className="w-16 bg-transparent border-none text-[9px] font-bold text-orange-500 text-right focus:outline-none"
            />
            <span className="text-[9px] font-bold text-zinc-600 shrink-0">ms</span>
          </div>
          <Tooltip title="Ramp Down" content={
            <span className="text-[11px] text-zinc-300 max-w-[200px] leading-relaxed">
              Fade-out time when a channel is taken off-air after a CUT or transition.
            </span>
          }>
            <span className="flex items-center justify-center w-4 h-4 rounded-full border border-zinc-400 text-white hover:border-zinc-200 transition-colors cursor-help text-[10px] font-bold leading-none shrink-0">i</span>
          </Tooltip>
        </div>
        <div className="flex justify-end">
          <Button variant="active" size="sm" onClick={() => setAudioOptionsOpen(false)}>Done</Button>
        </div>
      </div>
    </Modal>

    {/* ── Controller options modal ─────────────────────────────────────────── */}
    <Modal open={controllerOptionsOpen} title="Controller Options" onClose={() => setControllerOptionsOpen(false)} className="max-w-5xl">
      <ControllerOptionsContent
        controllerOptions={controllerOptions}
        setControllerOptions={setControllerOptions}
        activeProduction={activeProduction}
        send={send}
        onClose={() => setControllerOptionsOpen(false)}
      />
    </Modal>

    {/* ── New-look controller settings (OL-109a, #334) ─────────────────────── */}
    <NlControllerSettings
      open={nlSettingsOpen}
      settings={nlControllerSettings}
      onSave={setNlControllerSettings}
      send={send}
      onClose={() => setNlSettingsOpen(false)}
    />

    {/* ── Keyboard shortcuts settings dialog (studio#174) ──────────────────── */}
    <KeyboardShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

    {/* ── Keyboard shortcuts help overlay (studio#175) ─────────────────────── */}
    <ShortcutsHelpOverlay open={helpOpen} onClose={() => setHelpOpen(false)} keymap={keymap} />
    </>
  )
}
