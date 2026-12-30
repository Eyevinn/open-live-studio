import { useState, type ReactNode } from 'react'
import type { TamsCaptureFlowStatus } from '@/lib/api'
import { flowIndicator, type FlowIndicatorTone } from '@/lib/tamsOutput'
import { useLook } from '@/store/look.store'

const TONE_CLASSES: Record<FlowIndicatorTone, string> = {
  green: 'bg-emerald-500',
  amber: 'bg-amber-400',
  red: 'bg-red-500',
}

/**
 * The new look keeps red for on air (#310): an error or a stall is the warning
 * colour, and the label says which. Writing is the "next"/healthy green, not the
 * accent, so it does not read as a selected item.
 */
const NL_TONE_CLASSES: Record<FlowIndicatorTone, string> = {
  green: 'bg-[var(--nl-next)]',
  amber: 'bg-[var(--nl-warning)]',
  red: 'bg-[var(--nl-warning)]',
}

/**
 * Live state of one TAMS-captured feed (OL-83 §8.5), next to its TAMS box:
 * green writing, amber starting/stalled, red error with `lastError` in the
 * tooltip.
 */
export function CaptureFlowIndicator({ flow, name }: { flow: TamsCaptureFlowStatus; name: string }) {
  const { tone, label, title } = flowIndicator(flow)
  const nl = useLook() === 'new'
  return (
    <span
      role="status"
      aria-label={`${name} TAMS capture: ${label}`}
      title={title}
      data-tone={tone}
      className={nl
        ? 'inline-flex items-center gap-1 text-[11px] font-medium text-[var(--nl-text-muted)]'
        : 'inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-[--color-text-muted]'}
    >
      <span className={`inline-block w-2 h-2 rounded-full ${(nl ? NL_TONE_CLASSES : TONE_CLASSES)[tone]}`} aria-hidden="true" />
      {label}
    </span>
  )
}

/**
 * "Recording now" next to a guest or source S3 box while the production is
 * live. Classic keeps its uppercase red label; the new look uses sentence case,
 * muted text and an on-air dot (red means on air there), so the text carries the
 * state and the colour is not the only signal.
 */
export function RecordingNowMark() {
  const nl = useLook() === 'new'
  if (!nl) return <span className="text-[9px] font-bold uppercase tracking-wider text-red-400">Recording now</span>
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--nl-text-muted)]">
      <span className="inline-block w-2 h-2 rounded-full bg-[var(--nl-on-air)]" aria-hidden="true" />
      Recording now
    </span>
  )
}

/** One storage target ("S3" or "TAMS") of a record row. */
export interface RecordTarget {
  checked: boolean
  /**
   * Why this feed may not be ticked for this target (source type, cap). The
   * box is disabled with this as its tooltip; a ticked box stays enabled so it
   * can be unticked.
   */
  blockedReason?: string | null
  /** Not stored yet (for example a source picked a moment ago): disabled, no tooltip. */
  pending?: boolean
  /** Tooltip while the box is usable. */
  hint?: string
  /** Writes the choice; a rejection is shown under the row via `errorMessage`. */
  onChange: (next: boolean) => Promise<void>
  errorMessage: (err: unknown) => string
  /** Shown next to the box (capture indicator, "Recording now"). */
  status?: ReactNode
}

interface Props {
  /** Stable part of the checkbox ids. */
  idPrefix: string
  /** Feed name in the accessible labels ("Program", "Cam 2", "Guest slot 1"). */
  name: string
  /** The S3 box; null without a Recording output assigned. */
  s3: RecordTarget | null
  /** The TAMS box; null without a TAMS output assigned. */
  tams: RecordTarget | null
}

/**
 * "Record to" row of one feed (OL-87): one checkbox per storage target the
 * production has, S3 when a Recording output is assigned and TAMS when a TAMS
 * output is. With neither it renders nothing. A rule that blocks a target is
 * only a disabled box with a tooltip, never a line of text.
 */
export function RecordTargets({ idPrefix, name, s3, tams }: Props) {
  const nl = useLook() === 'new'
  if (!s3 && !tams) return null
  // The new look: purple boxes, no red or orange (#310, OL-137 part 2).
  const nlAccent = 'accent-[var(--nl-accent)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--nl-accent)]'
  const s3Accent = nl ? nlAccent : 'accent-red-500'
  const tamsAccent = nl ? nlAccent : 'accent-orange-500'
  return (
    <div className="flex flex-col gap-0.5 pl-1" data-testid={`record-row-${idPrefix}`}>
      <div className="flex items-center gap-3 flex-wrap">
        <span className={nl ? 'text-[11px] text-[var(--nl-text-muted)]' : 'text-[10px] text-[--color-text-muted]'}>Record to</span>
        {s3 && <TargetBox id={`${idPrefix}-s3`} label="S3" ariaLabel={`Record ${name} to S3`} accent={s3Accent} nl={nl} target={s3} />}
        {tams && <TargetBox id={`${idPrefix}-tams`} label="TAMS" ariaLabel={`Record ${name} to TAMS`} accent={tamsAccent} nl={nl} target={tams} />}
      </div>
    </div>
  )
}

/**
 * State of one record box, shared by Classic's row and the new look's grid
 * (OL-116d): saving, the last error, and whether it is blocked or disabled.
 */
export function useRecordTarget(target: RecordTarget) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const blocked = !!target.blockedReason && !target.checked
  const disabled = busy || !!target.pending || blocked

  async function change(next: boolean) {
    setBusy(true)
    setError(null)
    try {
      await target.onChange(next)
    } catch (err) {
      setError(target.errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return { busy, error, blocked, disabled, change }
}

function TargetBox({ id, label, ariaLabel, accent, nl, target }: {
  id: string
  label: string
  ariaLabel: string
  accent: string
  /** The new look's colours: purple while saving, the warning colour with an icon for an error. */
  nl: boolean
  target: RecordTarget
}) {
  const { busy, error, blocked, disabled, change } = useRecordTarget(target)

  return (
    <span className="inline-flex items-center gap-1.5">
      <input
        id={id}
        type="checkbox"
        className={accent}
        checked={target.checked}
        disabled={disabled}
        aria-label={ariaLabel}
        title={blocked ? target.blockedReason ?? undefined : target.hint}
        onChange={(e) => void change(e.target.checked)}
      />
      {nl ? (
        <>
          <label htmlFor={id} className={`text-[11px] text-[var(--nl-text-muted)] ${blocked ? 'opacity-60' : ''}`}>{label}</label>
          {target.status}
          {busy && <span className="text-[11px] text-[var(--nl-accent-text)]">Saving…</span>}
          {error && <span role="alert" className="inline-flex items-center gap-1 text-[11px] text-[var(--nl-warning)]"><span aria-hidden="true">⚠</span><span>{error}</span></span>}
        </>
      ) : (
        <>
          <label htmlFor={id} className={`text-[10px] text-[--color-text-muted] ${blocked ? 'opacity-60' : ''}`}>{label}</label>
          {target.status}
          {busy && <span className="text-[10px] text-[--color-accent]">Saving…</span>}
          {error && <span role="alert" className="text-[10px] text-red-400">{error}</span>}
        </>
      )}
    </span>
  )
}
