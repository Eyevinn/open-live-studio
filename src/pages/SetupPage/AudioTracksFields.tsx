import type { AudioStreamInfo } from '@/lib/api'
import { MAX_AUDIO_TRACKS, audioStreamLabel, MAX_AUDIO_TRACK_LABEL_LENGTH, moveAudioTrackRow, nextAudioTrackRow, type AudioTrackRow } from '@/lib/audio-tracks'
import type { ComponentProps } from 'react'
import { Button } from '@/components/ui/Button'
import { useFieldClasses } from '@/components/ui/SrtDirectionFields'
import { NlButton } from '@/components/new-look/NlButton'
import { nlForm } from '@/components/new-look/nlForm'
import { useLook } from '@/store/look.store'

/** Classic's small ghost button, or the new look's (OL-137, #403). */
function RowButton({ nl, ...props }: { nl: boolean } & ComponentProps<'button'>) {
  return nl
    ? <NlButton variant="ghost" size="sm" {...props} />
    : <Button variant="ghost" size="sm" {...props} />
}

/**
 * The audio track list of an MPEG-TS/SRT source (studio#286, OL-91b): one row
 * per mixer strip, in strip order, each with a stream and an optional label.
 * With discovered streams each row is a select; without, the operator types
 * the 0-based stream number. The first row keeps the id the single "Audio
 * stream" field had (`idPrefix`), so a source with one track looks as before;
 * labels appear once a second track is added or a label is stored.
 */
export function AudioTracksFields({ idPrefix, rows, onChange, streams, streamsSaved = false, tracksLocked = false, error, hint }: {
  /** Id of the first row's stream control, e.g. `edit-audio-stream`. */
  idPrefix: string
  rows: AudioTrackRow[]
  onChange: (rows: AudioTrackRow[]) => void
  /** Discovered streams, or `null` for manual entry. */
  streams: AudioStreamInfo[] | null
  /** `streams` is the list saved from when the source was last live (open-live#736): each option says so. */
  streamsSaved?: boolean
  /** The source is live: the stream list cannot change, labels can. */
  tracksLocked?: boolean
  error?: string | null
  hint?: React.ReactNode
}) {
  const nl = useLook() === 'new'
  const c = useFieldClasses()
  const showLabels = rows.length > 1 || rows.some((r) => r.label !== '')
  const update = (i: number, patch: Partial<AudioTrackRow>) =>
    onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  return (
    <div>
      <label className={c.label} htmlFor={idPrefix}>{rows.length > 1 ? 'Audio tracks' : 'Audio stream'}</label>
      <div className="space-y-1.5">
        {rows.map((row, i) => {
          const id = i === 0 ? idPrefix : `${idPrefix}-${i}`
          const n = i + 1
          return (
            <div key={i} className="flex items-center gap-1.5">
              {streams ? (
                <select
                  id={id}
                  aria-label={rows.length > 1 ? `Track ${n} stream` : undefined}
                  value={row.stream}
                  disabled={tracksLocked}
                  onChange={(e) => update(i, { stream: e.target.value })}
                  className={c.input}
                >
                  {!streams.some((st) => String(st.index) === row.stream) && (
                    <option value={row.stream}>Stream {row.stream} (current)</option>
                  )}
                  {streams.map((st) => (
                    <option key={st.index} value={String(st.index)}>
                      {audioStreamLabel(st)}{streamsSaved ? ' (saved)' : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id={id}
                  aria-label={rows.length > 1 ? `Track ${n} stream` : undefined}
                  type="number"
                  min={0}
                  step={1}
                  value={row.stream}
                  disabled={tracksLocked}
                  onChange={(e) => update(i, { stream: e.target.value })}
                  className={c.input}
                />
              )}
              {showLabels && (
                <input
                  id={`${idPrefix}-label-${i}`}
                  aria-label={`Track ${n} label`}
                  type="text"
                  maxLength={MAX_AUDIO_TRACK_LABEL_LENGTH}
                  placeholder={/^\d+$/.test(row.stream.trim()) ? `A${Number(row.stream) + 1}` : 'Label'}
                  value={row.label}
                  onChange={(e) => update(i, { label: e.target.value })}
                  className={c.input}
                />
              )}
              {rows.length > 1 && (
                <>
                  <RowButton
                    nl={nl} aria-label={`Move track ${n} up`} title="Move up"
                    disabled={tracksLocked || i === 0}
                    onClick={() => onChange(moveAudioTrackRow(rows, i, -1))}
                  >↑</RowButton>
                  <RowButton
                    nl={nl} aria-label={`Move track ${n} down`} title="Move down"
                    disabled={tracksLocked || i === rows.length - 1}
                    onClick={() => onChange(moveAudioTrackRow(rows, i, 1))}
                  >↓</RowButton>
                  <RowButton
                    nl={nl} aria-label={`Remove track ${n}`} title="Remove"
                    disabled={tracksLocked}
                    onClick={() => onChange(rows.filter((_, j) => j !== i))}
                  >×</RowButton>
                </>
              )}
            </div>
          )
        })}
      </div>
      {rows.length < MAX_AUDIO_TRACKS && !tracksLocked && (
        <RowButton
          nl={nl} className="mt-1"
          onClick={() => onChange([...rows, nextAudioTrackRow(rows, streams?.map((st) => st.index))])}
        >+ Add track</RowButton>
      )}
      {error && <p className={`${c.error} mt-1`}>{error}</p>}
      {hint && <p className={nl ? `mt-1 ${nlForm.hint}` : 'mt-1 text-xs text-[--color-text-muted] opacity-70'}>{hint}</p>}
    </div>
  )
}
