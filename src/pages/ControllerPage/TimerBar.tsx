import { useEffect, useId, useRef, useState, useCallback } from 'react'
import { BASE } from '@/lib/api'
import { authenticateWithOpenLive, getApiToken } from '@/lib/sat'
import { useProgramStartMs, getProgramMode, type ProgramMode } from '@/store/programClock.store'
import { useProductionStore } from '@/store/production.store'
import { useProductionsStore } from '@/store/productions.store'
import { useLook } from '@/store/look.store'
import { NlButton } from '@/components/new-look'
import { cn } from '@/lib/cn'

// ── Server time sync ──────────────────────────────────────────────────────────
async function fetchServerOffset(): Promise<number> {
  try {
    await authenticateWithOpenLive()
    const token = await getApiToken()
    const before = Date.now()
    const res = await fetch(`${BASE}/api/v1/ping`, {
      method: 'HEAD',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    const after = Date.now()
    const serverDateStr = res.headers.get('Date')
    if (!serverDateStr) return 0
    return new Date(serverDateStr).getTime() - Math.round((before + after) / 2)
  } catch { return 0 }
}

// ── Timezone abbreviation ─────────────────────────────────────────────────────
function tzAbbr(): string {
  try {
    return new Intl.DateTimeFormat('en', { timeZoneName: 'short' })
      .formatToParts(new Date())
      .find((p) => p.type === 'timeZoneName')?.value ?? 'LOCAL'
  } catch { return 'LOCAL' }
}

// ── Formatting ────────────────────────────────────────────────────────────────
function pad2(n: number) { return String(Math.floor(Math.abs(n))).padStart(2, '0') }
function formatHMS(totalSec: number): string {
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`
}

/** New-look program clock labels, in sentence case (OL-108b, #326). */
const NL_PROGRAM_LABEL: Record<ProgramMode, string> = {
  idle: 'Program',
  scheduled: 'Scheduled',
  countdown: 'Countdown',
  onair: 'On air',
  expired: 'Past',
}

// ── Component ─────────────────────────────────────────────────────────────────
export function TimerBar() {
  const [serverOffset, setServerOffset] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const [tz] = useState(tzAbbr)
  const isNewLook = useLook() === 'new'
  const startInputId = useId()

  const activeProductionId = useProductionStore((s) => s.activeProductionId)
  const updateAirTime = useProductionsStore((s) => s.updateAirTime)
  const programStartMs = useProgramStartMs()

  // Popover
  const [popoverOpen, setPopoverOpen] = useState(false)
  const [inputDefaultValue, setInputDefaultValue] = useState('')
  const [popoverKey, setPopoverKey] = useState(0)
  const popoverRef  = useRef<HTMLDivElement>(null)
  const inputRef    = useRef<HTMLInputElement>(null)

  // Server time sync (once on mount). The `live` flag drops a late answer after unmount: a state set from a promise
  // that settles after the component (or a test's jsdom environment) is gone is at best wasted, and under vitest it
  // throws `ReferenceError: window is not defined` as an unhandled error once the environment is torn down.
  useEffect(() => {
    let live = true
    void fetchServerOffset().then((offset) => { if (live) setServerOffset(offset) })
    return () => { live = false }
  }, [])

  // Tick every second
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  // Close popover on outside click
  useEffect(() => {
    if (!popoverOpen) return
    const handler = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node))
        setPopoverOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [popoverOpen])

  // Focus input when popover opens
  useEffect(() => {
    if (popoverOpen) setTimeout(() => inputRef.current?.focus(), 0)
  }, [popoverOpen])

  const serverNow = now + serverOffset

  // ── Wall clock ───────────────────────────────────────────────────────────
  const wallTime = new Date(serverNow).toLocaleTimeString('en-GB', {
    hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit',
  })

  // ── Program clock ────────────────────────────────────────────────────────
  const mode = getProgramMode(programStartMs, serverNow)

  let programDisplay = '--:--:--'
  let programLabel   = 'PROGRAM'
  let programColor   = 'text-zinc-400'

  if (programStartMs !== null) {
    const diffMs = programStartMs - serverNow

    if (mode === 'scheduled') {
      programDisplay = new Date(programStartMs).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })
      programLabel   = 'SCHED'
      programColor   = 'text-zinc-400'
    } else if (mode === 'countdown') {
      programDisplay = '-' + formatHMS(Math.ceil(diffMs / 1000))
      programLabel   = 'COUNTDOWN'
      programColor   = 'text-yellow-400'
    } else if (mode === 'onair') {
      programDisplay = formatHMS(Math.floor(-diffMs / 1000))
      programLabel   = 'ON AIR'
      programColor   = 'text-red-400'
    } else {
      // expired — show the scheduled wall time so it's not mistaken for "not set"
      programDisplay = new Date(programStartMs).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })
      programLabel   = 'PAST'
      programColor   = 'text-zinc-500'
    }
  }

  // ── Popover helpers ──────────────────────────────────────────────────────
  const openPopover = useCallback(() => {
    const pad = (n: number) => String(n).padStart(2, '0')
    const defaultVal = programStartMs !== null
      ? (() => { const d = new Date(programStartMs); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}` })()
      : ''
    setInputDefaultValue(defaultVal)
    setPopoverKey((k) => k + 1)
    setPopoverOpen(true)
  }, [programStartMs])

  const commitStartTime = useCallback(() => {
    if (!activeProductionId) { setPopoverOpen(false); return }
    const val = inputRef.current?.value ?? ''
    if (!val) { setPopoverOpen(false); return }
    const t = new Date(val)
    if (isNaN(t.getTime())) { setPopoverOpen(false); return }
    void updateAirTime(activeProductionId, t.toISOString())
    setPopoverOpen(false)
  }, [activeProductionId, updateAirTime])

  const clearStartTime = useCallback(() => {
    if (activeProductionId) void updateAirTime(activeProductionId, null)
    setPopoverOpen(false)
  }, [activeProductionId, updateAirTime])

  // New look (OL-108b, #326): the same clocks and start-time setting, in the
  // new style. The state is in the label (Countdown, On air), not only in the mark.
  if (isNewLook) {
    const programMark = mode === 'onair' ? 'bg-[var(--nl-on-air)]' : mode === 'countdown' ? 'bg-[var(--nl-warning)]' : null
    const programText = NL_PROGRAM_LABEL[mode]
    return (
      <div data-testid="nl-timer" className="flex items-center gap-1 text-[var(--nl-text)]">
        <div className="flex flex-col justify-center h-8 px-2 leading-tight" title="Local time (server-synced)">
          <span className="text-[10px] text-[var(--nl-text-muted)]">{tz}</span>
          <span className="nl-mono text-xs tabular-nums">{wallTime}</span>
        </div>
        <div className="relative" ref={popoverRef}>
          <button
            type="button"
            onClick={openPopover}
            title={activeProductionId ? 'Set program start time' : 'No active production'}
            disabled={!activeProductionId}
            aria-expanded={popoverOpen}
            className={cn(
              'flex flex-col justify-center items-start h-8 px-2 leading-tight rounded-[var(--nl-radius-control)] border-0 text-left normal-case tracking-normal cursor-pointer',
              'bg-[var(--nl-button)] hover:bg-[var(--nl-button-hover)] text-[var(--nl-text)]',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nl-accent)]',
              'disabled:opacity-50 disabled:cursor-not-allowed',
              popoverOpen && 'bg-[var(--nl-button-hover)]',
            )}
          >
            <span className="inline-flex items-center gap-1 text-[10px] text-[var(--nl-text-muted)]">
              {programMark && <span aria-hidden="true" className={cn('inline-block w-1.5 h-1.5 rounded-full', programMark)} />}
              {programText}
            </span>
            <span className="nl-mono text-xs tabular-nums">{programDisplay}</span>
          </button>

          {popoverOpen && (
            <div className="absolute top-full right-0 mt-1 z-50 flex flex-col gap-2 p-3 rounded-[var(--nl-radius-panel)] bg-[var(--nl-popover)] shadow-xl" style={{ minWidth: 240 }}>
              <label htmlFor={startInputId} className="text-xs font-medium text-[var(--nl-text-muted)]">Program start time</label>
              <input
                id={startInputId}
                key={popoverKey}
                ref={inputRef}
                type="datetime-local"
                defaultValue={inputDefaultValue}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitStartTime()
                  if (e.key === 'Escape') setPopoverOpen(false)
                }}
                className="w-full h-8 px-2 rounded-[var(--nl-radius-control)] border-0 bg-[var(--nl-field)] text-[var(--nl-text)] text-xs focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--nl-accent)]"
              />
              <div className="flex gap-1.5">
                <NlButton size="sm" variant="primary" className="flex-1" onClick={commitStartTime}>Set</NlButton>
                {programStartMs !== null && <NlButton size="sm" onClick={clearStartTime}>Clear</NlButton>}
              </div>
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="flex items-center gap-0 text-[10px] font-mono border border-zinc-800 bg-zinc-950">

      {/* Real-time clock */}
      <div className="px-3 py-1.5 border-r border-zinc-800 text-zinc-400" title="Local time (server-synced)">
        <span className="block text-[8px] uppercase tracking-widest text-zinc-600 mb-0.5">{tz}</span>
        <span>{wallTime}</span>
      </div>

      {/* Program clock — click to set start time */}
      <div className="relative" ref={popoverRef}>
        <button
          onClick={openPopover}
          title={activeProductionId ? 'Set program start time' : 'No active production'}
          disabled={!activeProductionId}
          className={[
            'btn-hardware flex flex-col px-3 py-1.5 border-r border-zinc-800 text-left transition-colors',
            activeProductionId ? 'cursor-pointer' : 'cursor-default opacity-50',
            popoverOpen ? 'bg-zinc-900' : activeProductionId ? 'hover:bg-zinc-900/50' : '',
          ].join(' ')}
        >
          <span className="block text-[8px] uppercase tracking-widest text-zinc-600 mb-0.5">{programLabel}</span>
          <span className={`tabular-nums ${programColor}`}>{programDisplay}</span>
        </button>

        {popoverOpen && (
          <div className="absolute top-full right-0 mt-1 z-50 bg-zinc-900 border border-zinc-700 shadow-xl p-3 flex flex-col gap-2" style={{ minWidth: 220 }}>
            <span className="text-[9px] uppercase tracking-widest text-zinc-500">Program start time</span>
            <input
              key={popoverKey}
              ref={inputRef}
              type="datetime-local"
              defaultValue={inputDefaultValue}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitStartTime()
                if (e.key === 'Escape') setPopoverOpen(false)
              }}
              className="bg-zinc-800 border border-zinc-600 px-2 py-1 text-[11px] text-zinc-200 focus:outline-none focus:border-orange-500 w-full"
            />
            <div className="flex gap-1">
              <button
                onClick={commitStartTime}
                className="btn-hardware flex-1 px-2 py-1 text-[9px] uppercase tracking-widest bg-orange-500 text-black border-0 hover:bg-orange-400 cursor-pointer transition-colors"
              >
                Set
              </button>
              {programStartMs !== null && (
                <button
                  onClick={clearStartTime}
                  className="btn-hardware px-2 py-1 text-[9px] uppercase tracking-widest text-zinc-400 bg-zinc-800 border border-zinc-600 hover:text-white cursor-pointer transition-colors"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        )}
      </div>

    </div>
  )
}
