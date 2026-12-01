import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/Button'
import { InlineCopyButton } from '@/components/ui/InlineCopyButton'
import { inputCls, labelCls } from '@/components/ui/SrtDirectionFields'
import { tamsCaptureApi, type TamsCaptureContainer, type TamsCaptureFlowStatus, type TamsCaptureView } from '@/lib/api'
import {
  SEGMENT_MS_MAX,
  SEGMENT_MS_MIN,
  TAMS_CAPABILITY_MISSING,
  TAMS_CAPTURE_NEXT_ACTIVATION,
  TAMS_CAPTURE_STATE_LABELS,
  TAMS_CONTAINER_LABELS,
  buildTamsCaptureInput,
  captureTags,
  expectedDelayText,
  flowIndicator,
  formFromTamsCapture,
  pgmFlow,
  validateTamsCaptureForm,
  type FlowIndicatorTone,
  type TamsCaptureForm,
} from '@/lib/tamsCapture'
import { tamsErrorMessage } from '@/lib/tamsConnection'
import { useTamsConnectionsStore } from '@/store/tamsConnections.store'

const TONE_CLASSES: Record<FlowIndicatorTone, string> = {
  green: 'bg-emerald-500',
  amber: 'bg-amber-400',
  red: 'bg-red-500',
}

/**
 * Live state of one captured flow (§8.3): green writing, amber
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

function TagRow({ tag }: { tag: string }) {
  return (
    <div className="flex items-center gap-2 min-w-0">
      <code className="text-[11px] font-mono text-[--color-text-primary] truncate">{tag}</code>
      <InlineCopyButton label="Copy" value={tag} />
    </div>
  )
}

interface Props {
  productionId: string
  /** The production is live: settings apply from the next activation. */
  isActive: boolean
  /** Latest `GET .../tams-capture` (polled by the parent), null while loading. */
  view: TamsCaptureView | null
  loadError: string | null
  /** A save or reset changed the settings: the parent replaces its view. */
  onChanged: (view: TamsCaptureView | null) => void
  /** Reloads the view after a reset. */
  reload: () => Promise<TamsCaptureView | null>
}

/**
 * Production Options → "Replay capture (TAMS)" (studio#272, OL-81 §8.2):
 * enable switch, connection picker, program switch, segment length with the
 * expected replay delay, rolling buffer, container and capture bitrate, plus
 * the live PGM indicator and the tags that pick this production in Open Replay.
 */
export function TamsCapturePanel({ productionId, isActive, view, loadError, onChanged, reload }: Props) {
  const connections = useTamsConnectionsStore((s) => s.connections)
  const connectionsLoaded = useTamsConnectionsStore((s) => s.loaded)
  const fetchConnections = useTamsConnectionsStore((s) => s.fetchAll)
  const [form, setForm] = useState<TamsCaptureForm | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedNote, setSavedNote] = useState<string | null>(null)

  useEffect(() => { void fetchConnections() }, [fetchConnections])

  // Seed the form once; later polls only refresh the status, never the
  // operator's unsaved edits.
  useEffect(() => {
    if (view && !form) setForm(formFromTamsCapture(view.settings))
  }, [view, form])

  const tags = captureTags(productionId)

  function update(patch: Partial<TamsCaptureForm>) {
    setForm((f) => (f ? { ...f, ...patch } : f))
    setError(null)
    setSavedNote(null)
  }

  async function handleSave() {
    if (!form || !view) return
    const invalid = validateTamsCaptureForm(form)
    if (invalid) { setError(invalid); return }
    setSaving(true)
    setError(null)
    try {
      const saved = await tamsCaptureApi.put(productionId, buildTamsCaptureInput(form, view.settings))
      onChanged(saved)
      setForm(formFromTamsCapture(saved.settings))
      setSavedNote(saved.appliesFrom === 'next-activation' ? `Saved. ${TAMS_CAPTURE_NEXT_ACTIVATION}` : 'Saved.')
    } catch (err) {
      setError(tamsErrorMessage(err, 'Could not save replay capture settings'))
    } finally {
      setSaving(false)
    }
  }

  async function handleReset() {
    setSaving(true)
    setError(null)
    setSavedNote(null)
    try {
      await tamsCaptureApi.remove(productionId)
      const fresh = await reload()
      if (fresh) {
        onChanged(fresh)
        setForm(formFromTamsCapture(fresh.settings))
      }
      setSavedNote('Replay capture settings removed.')
    } catch (err) {
      setError(tamsErrorMessage(err, 'Could not remove replay capture settings'))
    } finally {
      setSaving(false)
    }
  }

  const pgm = pgmFlow(view?.status.flows)
  const delay = form && view ? expectedDelayText(form, view) : null
  const connectionMissing = form?.connectionId && connectionsLoaded && !connections.some((c) => c.id === form.connectionId)

  return (
    <div className="flex flex-col gap-2" data-testid="tams-capture-panel">
      <span className="text-xs uppercase tracking-wider text-orange-500">Replay capture (TAMS)</span>

      {loadError && !view && <p role="alert" className="text-xs text-red-400">{loadError}</p>}
      {!view && !loadError && <span className="text-xs text-[--color-text-muted] italic">Loading…</span>}

      {view && form && (
        <>
          {view.capability.state === 'missing' && (
            <p role="alert" className="text-xs text-amber-400 border border-amber-700 rounded px-2 py-1">{TAMS_CAPABILITY_MISSING}</p>
          )}

          {(isActive || view.status.state !== 'off') && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-[--color-text-muted]">Status</span>
              <span data-testid="tams-capture-state" className="text-[--color-text-primary]">
                {TAMS_CAPTURE_STATE_LABELS[view.status.state]}
              </span>
              {view.status.reason && <span className="text-[--color-text-muted]">({view.status.reason})</span>}
              {pgm && <CaptureFlowIndicator flow={pgm} name="PGM" />}
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-[--color-text-primary]">
            <input type="checkbox" className="accent-orange-500" checked={form.enabled} onChange={(e) => update({ enabled: e.target.checked })} />
            Capture to TAMS for Open Replay
          </label>

          <div>
            <label htmlFor="tams-capture-connection" className={labelCls}>Connection</label>
            <select
              id="tams-capture-connection"
              className={inputCls}
              value={form.connectionId}
              onChange={(e) => update({ connectionId: e.target.value })}
            >
              <option value="">— choose a TAMS connection —</option>
              {connections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              {connectionMissing && <option value={form.connectionId}>{form.connectionId} (not found)</option>}
            </select>
            <Link to="/setup?tab=tams" className="text-[10px] text-[--color-accent] hover:opacity-80">
              {connections.length === 0 ? 'Create a TAMS connection' : 'Manage TAMS connections'}
            </Link>
          </div>

          <label className="flex items-center gap-2 text-xs text-[--color-text-primary]">
            <input type="checkbox" className="accent-orange-500" checked={form.program} onChange={(e) => update({ program: e.target.checked })} />
            Capture program
          </label>

          <div>
            <label htmlFor="tams-capture-segment" className={labelCls}>Segment length (ms)</label>
            <input
              id="tams-capture-segment"
              type="number"
              min={SEGMENT_MS_MIN}
              max={SEGMENT_MS_MAX}
              className={inputCls}
              value={form.segmentMs}
              placeholder={view.defaults.segmentMs !== undefined ? String(view.defaults.segmentMs) : undefined}
              onChange={(e) => update({ segmentMs: e.target.value })}
            />
            <p className="text-[10px] text-[--color-text-muted]">
              {view.defaults.segmentMs !== undefined && <>default {view.defaults.segmentMs}. </>}
              {delay && <span data-testid="tams-capture-delay">{delay}</span>}
            </p>
          </div>

          <div>
            <label className="flex items-center gap-2 text-xs text-[--color-text-primary]">
              <input
                type="checkbox"
                className="accent-orange-500"
                checked={form.rollingBuffer}
                onChange={(e) => update({ rollingBuffer: e.target.checked })}
              />
              Rolling buffer
            </label>
            {form.rollingBuffer && (
              <input
                aria-label="Rolling buffer (seconds)"
                type="number"
                min={30}
                className={inputCls}
                value={form.retentionS}
                placeholder="seconds, e.g. 14400"
                onChange={(e) => update({ retentionS: e.target.value })}
              />
            )}
            {!form.rollingBuffer && <p className="text-[10px] text-[--color-text-muted]">Off: every segment is kept.</p>}
          </div>

          <div>
            <label htmlFor="tams-capture-container" className={labelCls}>Container</label>
            <select
              id="tams-capture-container"
              className={inputCls}
              value={form.container}
              onChange={(e) => update({ container: e.target.value as TamsCaptureContainer })}
            >
              {(Object.keys(TAMS_CONTAINER_LABELS) as TamsCaptureContainer[]).map((c) => (
                <option key={c} value={c}>{TAMS_CONTAINER_LABELS[c]}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="tams-capture-bitrate" className={labelCls}>Capture bitrate (kbps)</label>
            <input
              id="tams-capture-bitrate"
              type="number"
              min={500}
              max={50000}
              className={inputCls}
              value={form.videoBitrateKbps}
              placeholder={view.defaults.videoBitrateKbps !== undefined ? String(view.defaults.videoBitrateKbps) : undefined}
              onChange={(e) => update({ videoBitrateKbps: e.target.value })}
            />
          </div>

          {isActive && <p role="note" className="text-[10px] text-[--color-text-muted]">{TAMS_CAPTURE_NEXT_ACTIVATION}</p>}
          {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
          {savedNote && <p className="text-[10px] text-emerald-400">{savedNote}</p>}

          <div className="flex items-center gap-2">
            <Button size="sm" variant="active" onClick={() => void handleSave()} disabled={saving}>{saving ? 'Saving…' : 'Save replay capture'}</Button>
            <Button size="sm" variant="ghost" onClick={() => void handleReset()} disabled={saving}>Reset</Button>
          </div>

          <div className="flex flex-col gap-1 pt-1">
            <span className={labelCls}>Open Replay tags</span>
            <TagRow tag={tags.production} />
            <TagRow tag={tags.role} />
            <p className="text-[10px] text-[--color-text-muted]">
              Pick this production&apos;s sources in Open Replay with both tags: the program flow carries the production tag too.
            </p>
          </div>
        </>
      )}
    </div>
  )
}
