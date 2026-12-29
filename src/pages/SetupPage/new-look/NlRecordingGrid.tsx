import { useId, type ReactNode } from 'react'
import { NlButton } from '@/components/new-look'
import { cn } from '@/lib/cn'
import { RECORD_LIVE_NOTE } from '@/lib/input-recording'
import type { RecordingColumn, RecordingColumns, RecordTargetPair } from '../ProductionsPanel'
import { useRecordTarget, type RecordTarget } from '../RecordTargets'

/**
 * Sources by recordings in the new look (OL-116d, #330; design OL-116 #319
 * item 5): one column per recording output of the production (today at most
 * one S3 and one TAMS output), one row for Program and one per source. The
 * boxes write through the same calls as Classic's "Record to" rows
 * (`useProductionOptions`), so they stay editable while the production runs
 * and apply from the next activation. A box that cannot be used is grey and
 * says why in text, not only in a tooltip.
 */

export const NO_RECORDING_OUTPUT =
  'Nothing is recorded: this production has no recording output. To record, add a Recording (S3) or TAMS output under Outputs.'

export const NO_RECORDING_OUTPUT_LIVE =
  'Nothing is recorded: this production has no recording output. Deactivate it, then add a Recording (S3) or TAMS output under Outputs.'

type Kind = 'S3' | 'TAMS'

/**
 * What the limit the backend reports for a recording output says before it is
 * reached (#319 item 7). Null when the backend reports no limit; nothing is
 * hard-coded here.
 */
export function recordLimitHint(kind: Kind, column: Pick<RecordingColumn, 'used' | 'max'> & { guestUsed?: number }): string | null {
  const { used, max, guestUsed = 0 } = column
  if (max === null) return null
  if (max === 0) return `Recording sources to ${kind} is turned off on this instance.`
  // Guest places count towards the limit, but their boxes are under Guests.
  const guests = guestUsed > 0 ? ` (${guestUsed} under Guests)` : ''
  if (used >= max) {
    const where = guestUsed > 0 ? ' here or under Guests' : ''
    return `Limit reached: at most ${max} ${max === 1 ? 'source is' : 'sources are'} recorded to ${kind} per production${guests}. Untick one${where} to choose another.`
  }
  return `${used} of ${max} sources chosen${guests}. At most ${max} can be recorded to ${kind} per production.`
}

export interface RecordingGridRow extends RecordTargetPair {
  key: string
  /** Feed name in the accessible labels ("Cam 1"). */
  name: string
  /** Shown in the first column; the name when absent. */
  label?: ReactNode
}

interface Props {
  idPrefix: string
  columns: RecordingColumns
  program: RecordTargetPair
  rows: RecordingGridRow[]
  /** The production runs: outputs cannot be added, and the boxes apply from the next activation. */
  live: boolean
  /** Opens the Outputs section (offered while no recording output is assigned). */
  onOpenOutputs?: () => void
}

export function NlRecordingGrid({ idPrefix, columns, program, rows, live, onOpenOutputs }: Props) {
  const headingId = useId()
  const cols: Array<{ kind: Kind; field: keyof RecordTargetPair; col: RecordingColumn }> = []
  if (columns.s3) cols.push({ kind: 'S3', field: 's3', col: columns.s3 })
  if (columns.tams) cols.push({ kind: 'TAMS', field: 'tams', col: columns.tams })

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2 pt-2 border-t border-[var(--nl-line)]">
      <h4 id={headingId} className="m-0 text-[13px] font-semibold">Recordings</h4>
      {cols.length === 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="note" className="m-0 text-xs text-[var(--nl-text-muted)]">{live ? NO_RECORDING_OUTPUT_LIVE : NO_RECORDING_OUTPUT}</p>
          {!live && onOpenOutputs && <NlButton size="sm" onClick={onOpenOutputs}>Go to Outputs</NlButton>}
        </div>
      ) : (
        <>
          {live && <p role="note" className="m-0 text-xs text-[var(--nl-warning)]">{RECORD_LIVE_NOTE}</p>}
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr>
                <th scope="col" className="text-left font-normal text-xs text-[var(--nl-text-muted)] pb-1 pr-3">Feed</th>
                {cols.map(({ kind, col }) => (
                  <th key={kind} scope="col" className="text-left align-bottom font-normal pb-1 pr-3">
                    <span className="nl-mono text-[10px] uppercase tracking-wider text-[var(--nl-text-muted)]">{kind}</span>
                    <span className="block font-semibold">{col.outputName}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[{ key: 'program', name: 'Program', label: undefined, ...program }, ...rows].map((row) => (
                <tr key={row.key} className="border-t border-[var(--nl-line)]">
                  <th scope="row" className="text-left font-normal py-1.5 pr-3 align-top">{row.label ?? row.name}</th>
                  {cols.map(({ kind, field }) => {
                    const target = row[field]
                    return (
                      <td key={kind} className="py-1.5 pr-3 align-top">
                        {target && <RecordCell id={`${idPrefix}-${row.key}-${field}`} ariaLabel={`Record ${row.name} to ${kind}`} target={target} />}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {cols.map(({ kind, col }) => {
            const hint = recordLimitHint(kind, col)
            return hint && <p key={kind} role="note" className="m-0 text-xs text-[var(--nl-text-muted)]">{hint}</p>
          })}
        </>
      )}
    </section>
  )
}

function RecordCell({ id, ariaLabel, target }: { id: string; ariaLabel: string; target: RecordTarget }) {
  const { busy, error, blocked, disabled, change } = useRecordTarget(target)
  const reasonId = `${id}-reason`
  return (
    <div className="flex flex-col gap-0.5">
      <span className="inline-flex items-center gap-1.5">
        <input
          id={id}
          type="checkbox"
          className={cn('accent-[var(--nl-accent)]', blocked && 'opacity-50')}
          checked={target.checked}
          disabled={disabled}
          aria-label={ariaLabel}
          aria-describedby={blocked ? reasonId : undefined}
          title={blocked ? undefined : target.hint}
          onChange={(e) => void change(e.target.checked)}
        />
        {target.status}
        {busy && <span className="text-[11px] text-[var(--nl-accent-text)]">Saving…</span>}
      </span>
      {blocked && <span id={reasonId} className="text-[11px] text-[var(--nl-text-muted)]">{target.blockedReason}</span>}
      {error && <span role="alert" className="text-[11px] text-[var(--nl-warning)]">{error}</span>}
    </div>
  )
}
