import { useEffect, useId, useState, type ReactNode } from 'react'
import { NlButton, NlSelectField, NlStatus, NlTextField } from '@/components/new-look'
import { useProductionStore, type TransitionType } from '@/store/production.store'
import type { OutboundMessage } from '@/hooks/useControllerWs'
import { useMixerInputs } from '../useMixerInputs'
import {
  DELAY_MAX_MS,
  DELAY_MIN_MS,
  FAVOURITE_COUNT,
  TRANSITION_GROUPS,
  TRANSITION_NAMES,
  parseDelay,
  type ControllerSettings,
} from './controller-settings'

/**
 * Settings of the new-look controller (OL-109a, #334): the PGM row, the
 * favourite transitions, the hold for Fade to black, and a video and an audio
 * delay for each source. The first three are saved in this browser. The delays
 * are sent with the same commands as Classic's controller options
 * (SOURCE_OFFSET_SET, SOURCE_AUDIO_OFFSET_SET) and apply to every client.
 * Nothing changes until Save.
 */
interface NlControllerSettingsProps {
  open: boolean
  settings: ControllerSettings
  onSave: (settings: ControllerSettings) => void
  send: (msg: OutboundMessage) => void
  onClose: () => void
}

export function NlControllerSettings(props: NlControllerSettingsProps) {
  if (!props.open) return null
  return <SettingsDialog {...props} />
}

function SettingsDialog({ settings, onSave, send, onClose }: NlControllerSettingsProps) {
  const titleId = useId()
  const { slots } = useMixerInputs()
  const sourceOffsets = useProductionStore((s) => s.sourceOffsets)
  const sourceAudioOffsets = useProductionStore((s) => s.sourceAudioOffsets)

  const [draft, setDraft] = useState<ControllerSettings>(() => ({ ...settings, favourites: [...settings.favourites] }))
  const [video, setVideo] = useState<Record<string, string>>(() => Object.fromEntries(slots.map((s) => [s.mixerInput, String(sourceOffsets[s.mixerInput] ?? 0)])))
  const [audio, setAudio] = useState<Record<string, string>>(() => Object.fromEntries(slots.map((s) => [s.mixerInput, String(sourceAudioOffsets[s.mixerInput] ?? 0)])))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const delayOf = (values: Record<string, string>, mixerInput: string) => parseDelay(values[mixerInput] ?? '0')
  const invalid = slots.some((s) => delayOf(video, s.mixerInput) === null || delayOf(audio, s.mixerInput) === null)

  const chooseFavourite = (index: number, type: TransitionType) => {
    setDraft((prev) => {
      const favourites = [...prev.favourites]
      // A type already in another place swaps with this one, so the three stay different.
      const other = favourites.indexOf(type)
      const previous = favourites[index]
      if (other !== -1 && other !== index && previous !== undefined) favourites[other] = previous
      favourites[index] = type
      return { ...prev, favourites }
    })
  }

  const save = () => {
    if (invalid) return
    onSave(draft)
    for (const { mixerInput } of slots) {
      const v = delayOf(video, mixerInput)
      if (v !== null && v !== (sourceOffsets[mixerInput] ?? 0)) send({ type: 'SOURCE_OFFSET_SET', mixerInput, offsetMs: v })
      const a = delayOf(audio, mixerInput)
      if (a !== null && a !== (sourceAudioOffsets[mixerInput] ?? 0)) send({ type: 'SOURCE_AUDIO_OFFSET_SET', mixerInput, offsetMs: a })
    }
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[calc(100dvh-2rem)] flex flex-col rounded-[var(--nl-radius-panel)] bg-[var(--nl-popover)] text-[var(--nl-text)] font-[family-name:var(--nl-font-sans)] normal-case tracking-normal"
      >
        <h2 id={titleId} className="m-0 px-4 pt-4 pb-2 text-[15px] font-semibold normal-case tracking-normal">Controller settings</h2>
        <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-2 flex flex-col gap-5">
          <Section title="Buttons">
            <Checkbox
              checked={draft.showPgmRow}
              onChange={(showPgmRow) => setDraft((d) => ({ ...d, showPgmRow }))}
              label="Show the PGM row"
              hint="A row above the source buttons where one click cuts a source straight to air. Saved in this browser."
            />
            <Checkbox
              checked={draft.ftbHold}
              onChange={(ftbHold) => setDraft((d) => ({ ...d, ftbHold }))}
              label="Hold Fade to black for half a second"
              hint="Turn off to fade to black with one click or one press of the key."
            />
          </Section>

          <Section title="Favourite transitions">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {Array.from({ length: FAVOURITE_COUNT }, (_, i) => (
                <NlSelectField
                  key={i}
                  label={`Favourite ${i + 1}`}
                  value={draft.favourites[i]}
                  onChange={(e) => chooseFavourite(i, e.target.value as TransitionType)}
                >
                  {TRANSITION_GROUPS.map((g) => (
                    <optgroup key={g.label} label={g.label}>
                      {g.types.map((t) => <option key={t} value={t}>{TRANSITION_NAMES[t]}</option>)}
                    </optgroup>
                  ))}
                </NlSelectField>
              ))}
            </div>
            <p className="m-0 text-[11px] text-[var(--nl-text-muted)]">Every other type is under More.</p>
          </Section>

          <Section title="Video and audio delay per source">
            <p className="m-0 text-[11px] text-[var(--nl-text-muted)]">
              Delay a source&apos;s video or its sound to fix lip sync, in whole ms from {DELAY_MIN_MS} to {DELAY_MAX_MS.toLocaleString('en')}. Applies to everyone using this production.
            </p>
            {slots.length === 0 ? (
              <p className="m-0 text-xs text-[var(--nl-text-muted)]">No sources in this production.</p>
            ) : (
              <ul className="m-0 p-0 list-none flex flex-col gap-2">
                {slots.map(({ mixerInput, name }) => {
                  const v = delayOf(video, mixerInput)
                  const a = delayOf(audio, mixerInput)
                  const delayed = (v ?? 0) !== 0 || (a ?? 0) !== 0
                  return (
                    <li key={mixerInput} data-testid={`delay-${mixerInput}`} className="grid grid-cols-[minmax(0,1fr)_7rem_7rem] items-end gap-2">
                      <div className="flex flex-col gap-1 min-w-0 pb-1.5">
                        <span className="text-[13px] font-semibold truncate" title={name}>{name}</span>
                        {delayed && <NlStatus state="on" label="Delayed" />}
                      </div>
                      <NlTextField
                        label="Video, ms"
                        inputMode="numeric"
                        aria-label={`${name} video delay in ms`}
                        aria-invalid={v === null || undefined}
                        value={video[mixerInput] ?? '0'}
                        onChange={(e) => setVideo((prev) => ({ ...prev, [mixerInput]: e.target.value }))}
                      />
                      <NlTextField
                        label="Audio, ms"
                        inputMode="numeric"
                        aria-label={`${name} audio delay in ms`}
                        aria-invalid={a === null || undefined}
                        value={audio[mixerInput] ?? '0'}
                        onChange={(e) => setAudio((prev) => ({ ...prev, [mixerInput]: e.target.value }))}
                      />
                    </li>
                  )
                })}
              </ul>
            )}
            {invalid && (
              <p role="alert" className="m-0 text-xs text-[var(--nl-warning)]">
                A delay must be a whole number of ms from {DELAY_MIN_MS} to {DELAY_MAX_MS.toLocaleString('en')}.
              </p>
            )}
          </Section>
        </div>
        <div className="flex justify-end gap-2 px-4 py-3">
          <NlButton variant="ghost" onClick={onClose}>Cancel</NlButton>
          <NlButton variant="primary" onClick={save} disabled={invalid}>Save</NlButton>
        </div>
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="m-0 text-[13px] font-semibold normal-case tracking-normal">{title}</h3>
      {children}
    </section>
  )
}

function Checkbox({ checked, onChange, label, hint }: { checked: boolean; onChange: (checked: boolean) => void; label: string; hint: string }) {
  const id = useId()
  return (
    <div className="flex items-start gap-2">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        aria-describedby={`${id}-hint`}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 w-4 h-4 cursor-pointer accent-[var(--nl-accent)]"
      />
      <div className="flex flex-col gap-0.5">
        <label htmlFor={id} className="text-[13px] cursor-pointer">{label}</label>
        <p id={`${id}-hint`} className="m-0 text-[11px] text-[var(--nl-text-muted)]">{hint}</p>
      </div>
    </div>
  )
}
