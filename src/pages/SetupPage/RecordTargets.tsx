import { useState, type ReactNode } from 'react'
import type { TamsCaptureFlowStatus } from '@/lib/api'
import { flowIndicator, type FlowIndicatorTone } from '@/lib/tamsOutput'

const TONE_CLASSES: Record<FlowIndicatorTone, string> = {
  green: 'bg-emerald-500',
  amber: 'bg-amber-400',
  red: 'bg-red-500',
}

/**
 * Live state of one TAMS-captured feed (OL-83 §8.5), next to its TAMS box:
 * green writing, amber starting/stalled, red error with `lastError` in the
 * tooltip.
 */
export function CaptureFlowIndicator({ flow, name }: { flow: TamsCaptureFlowStatus; name: string }) {
  const { tone, label, title } = flowIndicator(flow)
  return (
    <span
      role="status"
      aria-label={`${name} TAMS capture: ${label}`}
      title={title}
      data-tone={tone}
      className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-[--color-text-muted]"
    >
      <span className={`inline-block w-2 h-2 rounded-full ${TONE_CLASSES[tone]}`} aria-hidden="true" />
      {label}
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
  if (!s3 && !tams) return null
  return (
    <div className="flex flex-col gap-0.5 pl-1" data-testid={`record-row-${idPrefix}`}>
      <div className="flex items-center gap-3 flex-wrap">
        <span className="text-[10px] text-[--color-text-muted]">Record to</span>
        {s3 && <TargetBox id={`${idPrefix}-s3`} label="S3" ariaLabel={`Record ${name} to S3`} accent="accent-red-500" target={s3} />}
        {tams && <TargetBox id={`${idPrefix}-tams`} label="TAMS" ariaLabel={`Record ${name} to TAMS`} accent="accent-orange-500" target={tams} />}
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

function TargetBox({ id, label, ariaLabel, accent, target }: {
  id: string
  label: string
  ariaLabel: string
  accent: string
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
      <label htmlFor={id} className={`text-[10px] text-[--color-text-muted] ${blocked ? 'opacity-60' : ''}`}>{label}</label>
      {target.status}
      {busy && <span className="text-[10px] text-[--color-accent]">Saving…</span>}
      {error && <span role="alert" className="text-[10px] text-red-400">{error}</span>}
    </span>
  )
}
