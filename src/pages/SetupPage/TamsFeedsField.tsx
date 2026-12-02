import { useState } from 'react'
import { InlineCopyButton } from '@/components/ui/InlineCopyButton'
import type { OutputFeeds, ProductionSourceAssignment, TamsCaptureFlowStatus, TamsStatusView } from '@/lib/api'
import { useProductionsStore } from '@/store/productions.store'
import {
  TAMS_NEXT_ACTIVATION,
  captureTags,
  feedSourceCapped,
  feedSourceOptions,
  flowForFeed,
  flowIndicator,
  maxInputsNote,
  toggleFeedSource,
  type FeedKey,
  type FlowIndicatorTone,
} from '@/lib/tamsOutput'
import { tamsErrorMessage } from '@/lib/tamsConnection'

/** The server's defaults for a `tams` assignment (program on, no sources). */
const DEFAULT_FEEDS: OutputFeeds = { program: true, sources: [] }

const TONE_CLASSES: Record<FlowIndicatorTone, string> = {
  green: 'bg-emerald-500',
  amber: 'bg-amber-400',
  red: 'bg-red-500',
}

/**
 * Live state of one captured feed (§8.5): green writing, amber
 * starting/stalled, red error with `lastError` in the tooltip.
 */
export function CaptureFlowIndicator({ flow, name }: { flow: TamsCaptureFlowStatus; name: string }) {
  const { tone, label, title } = flowIndicator(flow)
  return (
    <span
      role="status"
      aria-label={`${name} replay capture: ${label}`}
      title={title}
      data-tone={tone}
      className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-[--color-text-muted]"
    >
      <span className={`inline-block w-2 h-2 rounded-full ${TONE_CLASSES[tone]}`} aria-hidden="true" />
      {label}
    </span>
  )
}

interface Props {
  productionId: string
  outputId: string
  /** The assignment's stored feeds; absent = the server defaults. */
  feeds: OutputFeeds | undefined
  /** The production's stored source assignments (pads). */
  assignments: readonly ProductionSourceAssignment[]
  /** Display name of a source id. */
  sourceName: (sourceId: string) => string
  /** Display label of a pad ("input 3", "guest slot 1"). */
  padLabel?: (mixerInput: string) => string
  /** The production is live: changes apply from the next activation. */
  isActive: boolean
  /** Polled `GET .../tams-status` while live, else null. */
  status: TamsStatusView | null
  /** `TAMS_MAX_INPUTS`, from `tams-status` or `tams-defaults`; undefined while unknown. */
  maxInputs: number | undefined
}

/**
 * Feeds of a production's TAMS output slot (OL-83 §8.4/§8.5): a Program
 * checkbox and one checkbox per distinct assigned source id. Each change
 * sends `PATCH /productions/:id/outputs/:outputId { feeds }`. Once
 * `maxInputs` sources are ticked the rest are disabled. While live, every
 * ticked feed shows its capture state from the polled status.
 */
export function TamsFeedsField({ productionId, outputId, feeds, assignments, sourceName, padLabel, isActive, status, maxInputs }: Props) {
  const setOutputFeeds = useProductionsStore((s) => s.setOutputFeeds)
  // The store holds what the last PATCH stored; the prop is the fallback.
  const storedFeeds = useProductionsStore((s) =>
    s.productions.find((p) => p.id === productionId)?.outputAssignments.find((a) => a.outputId === outputId)?.feeds)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const stored = storedFeeds ?? feeds ?? DEFAULT_FEEDS
  const options = feedSourceOptions(assignments, sourceName, padLabel)
  // Defensive: never send or count a source id that is no longer on a pad.
  const assignedIds = new Set(assignments.map((a) => a.sourceId))
  const current = { ...stored, sources: stored.sources.filter((id) => assignedIds.has(id)) }
  const capReached = maxInputs !== undefined && current.sources.length >= maxInputs
  const flows = status?.outputId === outputId ? status.status.flows : undefined
  const tags = captureTags(productionId)

  async function save(next: Partial<OutputFeeds>) {
    setSaving(true)
    setError(null)
    try {
      await setOutputFeeds(productionId, outputId, next)
    } catch (err) {
      setError(tamsErrorMessage(err, 'Could not save the feeds'))
    } finally {
      setSaving(false)
    }
  }

  function indicator(feed: FeedKey, name: string, ticked: boolean) {
    if (!isActive || !ticked) return null
    const flow = flowForFeed(flows, feed)
    return flow ? <CaptureFlowIndicator flow={flow} name={name} /> : null
  }

  return (
    <div className="flex flex-col gap-1 pl-2 border-l border-[--color-border]" data-testid="tams-feeds">
      <span className="text-[10px] uppercase tracking-wider text-[--color-text-muted]">Feeds</span>
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-2 text-xs text-[--color-text-primary]">
          <input
            type="checkbox"
            className="accent-orange-500"
            checked={current.program}
            disabled={saving}
            onChange={(e) => void save({ program: e.target.checked })}
          />
          Program
        </label>
        {indicator({ role: 'pgm' }, 'Program', current.program)}
      </div>
      {options.map((o) => {
        const ticked = current.sources.includes(o.sourceId)
        const capped = feedSourceCapped(current, o.sourceId, maxInputs)
        return (
          <div key={o.sourceId} className="flex items-center gap-2">
            <label className={`flex items-center gap-2 text-xs ${capped ? 'text-[--color-text-muted]' : 'text-[--color-text-primary]'}`}>
              <input
                type="checkbox"
                className="accent-orange-500"
                checked={ticked}
                disabled={saving || capped}
                title={capped && maxInputs !== undefined ? maxInputsNote(maxInputs) : undefined}
                onChange={(e) => void save({ sources: toggleFeedSource(current.sources, o.sourceId, e.target.checked) })}
              />
              {o.label}
            </label>
            {o.note && <span className="text-[10px] text-[--color-text-muted]">{o.note}</span>}
            {indicator({ role: 'iso', sourceId: o.sourceId }, o.label, ticked)}
          </div>
        )
      })}
      {options.length === 0 && <span className="text-[10px] text-[--color-text-muted] italic">No sources assigned</span>}
      {capReached && maxInputs !== undefined && options.length > maxInputs && (
        <p className="text-[10px] text-[--color-text-muted]" role="note">{maxInputsNote(maxInputs)}</p>
      )}
      {isActive && <p className="text-[10px] text-amber-400" role="note">{TAMS_NEXT_ACTIVATION}</p>}
      {error && <p className="text-[10px] text-red-400" role="alert">{error}</p>}
      <div className="flex flex-col gap-0.5 pt-1">
        <span className="text-[10px] text-[--color-text-muted]">Open Replay tags</span>
        {[tags.production, tags.role].map((tag) => (
          <div key={tag} className="flex items-center gap-2 min-w-0">
            <code className="text-[10px] font-mono text-[--color-text-primary] truncate">{tag}</code>
            <InlineCopyButton label="Copy" value={tag} />
          </div>
        ))}
      </div>
    </div>
  )
}
