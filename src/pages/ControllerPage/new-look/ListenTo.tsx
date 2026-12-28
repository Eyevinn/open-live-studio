import { useId } from 'react'
import { cn } from '@/lib/cn'
import { listenChoiceFromValue, listenChoiceToValue, listenOptions, type ListenChoice } from '@/lib/listen'

/**
 * "Listen to" (OL-110, #313): one control that both chooses the sound and
 * turns it on. Off, Program, Monitor (what PFL and AFL put on MON) and each
 * AUX the stream carries. Each panel has its own.
 */
interface ListenToProps {
  value: ListenChoice
  trackCount: number
  onChange: (choice: ListenChoice) => void
  /** Accessible name suffix, e.g. "multiviewer", so two panels are told apart. */
  panelName: string
}

export function ListenTo({ value, trackCount, onChange, panelName }: ListenToProps) {
  const id = useId()
  const on = value !== 'off'
  return (
    <div className="flex items-center gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-[var(--nl-text-muted)] whitespace-nowrap">
        Listen to
      </label>
      <select
        id={id}
        aria-label={`Listen to, ${panelName}`}
        title="Monitor is what you hear with PFL and AFL"
        value={listenChoiceToValue(value)}
        onChange={(e) => onChange(listenChoiceFromValue(e.target.value))}
        className={cn(
          'h-7 px-1.5 rounded-[var(--nl-radius-control)] border-0 text-xs cursor-pointer',
          'font-[family-name:var(--nl-font-sans)] normal-case tracking-normal',
          'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--nl-accent)]',
          // Sound on is shown by the accent bar and the text of the choice, not by colour alone.
          on
            ? 'bg-[var(--nl-accent-tint)] text-[var(--nl-text-on-fill)] shadow-[inset_0_-3px_0_var(--nl-accent)]'
            : 'bg-[var(--nl-field)] text-[var(--nl-text)]',
        )}
      >
        {listenOptions(trackCount, value).map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  )
}
