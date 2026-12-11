import { useCallback, useEffect, useState } from 'react'
import { inputCls, labelCls } from '@/components/ui/SrtDirectionFields'
import { storageConnectionsApi, type ApiTamsStorageConnection, type TamsContainer, type TamsDefaultsView } from '@/lib/api'
import {
  NO_TAMS_STORAGE,
  TAMS_CAPABILITY_MISSING,
  TAMS_CONTAINER_LABELS,
  TAMS_SEGMENT_HELP,
  expectedDelayMs,
  expectedDelayText,
  segmentForDelay,
  tamsPickerConnections,
  type RetentionChoice,
  type TamsOutputForm,
} from '@/lib/tamsOutput'

export interface TamsStorageList {
  connections: ApiTamsStorageConnection[]
  loaded: boolean
  error: string | null
  reload: () => void
}

/**
 * The `kind: 'tams'` storage connections for the TAMS output's picker, from
 * `GET /storage-connections?kind=tams` (OL-83 §8.3). Loaded when `enabled`
 * turns true (a New/Edit dialog on the TAMS type).
 */
export function useTamsStorageConnections(enabled: boolean): TamsStorageList {
  const [connections, setConnections] = useState<ApiTamsStorageConnection[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [seq, setSeq] = useState(0)
  const reload = useCallback(() => setSeq((n) => n + 1), [])

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    storageConnectionsApi.list('tams').then(
      (all) => {
        if (cancelled) return
        // Filter again: an older backend ignores `?kind=` and lists S3 too.
        setConnections(tamsPickerConnections(all))
        setLoaded(true)
        setError(null)
      },
      (err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load storage connections')
      },
    )
    return () => { cancelled = true }
  }, [enabled, seq])

  return { connections, loaded, error, reload }
}

/** True when the picker holds a TAMS connection that exists (Save is enabled). */
export function tamsStorageReady(list: TamsStorageList, connectionId: string): boolean {
  return list.loaded && list.connections.some((c) => c.id === connectionId)
}

interface Props {
  form: TamsOutputForm
  onChange: (next: Partial<TamsOutputForm>) => void
  storage: TamsStorageList
  /** `GET /outputs/tams-defaults`; null until loaded (no placeholders then). */
  defaults: TamsDefaultsView | null
  /** Switches Setup to the Storage tab (the "No TAMS storage" link). */
  onOpenStorage?: () => void
}

function retentionDefaultLabel(defaults: TamsDefaultsView | null): string {
  const d = defaults?.defaults.retentionS
  if (d === undefined) return 'Instance default'
  return d === 0 ? 'Instance default (keep all)' : `Instance default (${d} s)`
}

/**
 * The TAMS output's fields in the New/Edit Output dialog (OL-83 §8.3): TAMS
 * storage picker, segment length with the expected delay behind live, rolling
 * buffer, container and video bitrate. An empty field is the instance default,
 * shown as the placeholder.
 */
export function TamsOutputFields({ form, onChange, storage, defaults, onOpenStorage }: Props) {
  const d = defaults?.defaults
  const segment = segmentForDelay(form, d?.segmentMs)
  const delay = segment !== null ? expectedDelayText(expectedDelayMs(segment)) : null
  const storedMissing = !!form.connectionId && storage.loaded && !storage.connections.some((c) => c.id === form.connectionId)

  return (
    <>
      {defaults?.capability.state === 'missing' && (
        <p role="alert" className="text-xs text-amber-400 border border-amber-700 rounded px-2 py-1">{TAMS_CAPABILITY_MISSING}</p>
      )}

      <div>
        <label className={labelCls} htmlFor="tams-output-storage">Storage</label>
        {!storage.loaded ? (
          storage.error ? (
            <p className="text-xs text-red-400">
              Could not load storage connections: {storage.error}{' '}
              <button type="button" className="underline hover:text-orange-500" onClick={storage.reload}>Retry</button>
            </p>
          ) : (
            <p className="text-xs text-[--color-text-muted]">Loading storage connections…</p>
          )
        ) : storage.connections.length === 0 && !form.connectionId ? (
          <>
            <p className="text-sm text-amber-400">{NO_TAMS_STORAGE}</p>
            <p className="text-xs text-[--color-text-muted] mt-1">
              A TAMS output writes to a TAMS gateway storage connection.{' '}
              {onOpenStorage
                ? <button type="button" className="underline text-[--color-accent] hover:text-orange-500" onClick={onOpenStorage}>Add one in the Storage tab</button>
                : 'Add one in the Storage tab'}
              .
            </p>
          </>
        ) : (
          <select
            id="tams-output-storage"
            value={form.connectionId}
            onChange={(e) => onChange({ connectionId: e.target.value })}
            className={inputCls}
          >
            {!form.connectionId && <option value="">— choose a TAMS gateway —</option>}
            {storage.connections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            {storedMissing && <option value={form.connectionId} disabled>Unknown connection ({form.connectionId})</option>}
          </select>
        )}
      </div>

      <div>
        <label className={labelCls} htmlFor="tams-output-segment">Segment length (ms)</label>
        <input
          id="tams-output-segment"
          type="number"
          min={defaults?.ranges.segmentMs[0]}
          max={defaults?.ranges.segmentMs[1]}
          value={form.segmentMs}
          placeholder={d ? String(d.segmentMs) : 'instance default'}
          onChange={(e) => onChange({ segmentMs: e.target.value })}
          className={inputCls}
        />
        <p className="text-[10px] text-[--color-text-muted] mt-1">{TAMS_SEGMENT_HELP}</p>
        {delay && <p data-testid="tams-output-delay" className="text-xs text-[--color-text-primary] mt-0.5">{delay}</p>}
      </div>

      <div>
        <label className={labelCls} htmlFor="tams-output-retention">Rolling buffer</label>
        <select
          id="tams-output-retention"
          value={form.retention}
          onChange={(e) => onChange({ retention: e.target.value as RetentionChoice })}
          className={inputCls}
        >
          <option value="default">{retentionDefaultLabel(defaults)}</option>
          <option value="all">Keep all</option>
          <option value="seconds">Seconds</option>
        </select>
        {form.retention === 'seconds' && (
          <input
            aria-label="Rolling buffer (seconds)"
            type="number"
            min={defaults?.ranges.retentionS[0]}
            max={defaults?.ranges.retentionS[1]}
            value={form.retentionS}
            placeholder="seconds, e.g. 14400"
            onChange={(e) => onChange({ retentionS: e.target.value })}
            className={`${inputCls} mt-1`}
          />
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls} htmlFor="tams-output-container">Container</label>
          <select
            id="tams-output-container"
            value={form.container}
            onChange={(e) => onChange({ container: e.target.value as TamsContainer | '' })}
            className={inputCls}
          >
            <option value="">Instance default{d ? ` (${TAMS_CONTAINER_LABELS[d.container]})` : ''}</option>
            {(Object.keys(TAMS_CONTAINER_LABELS) as TamsContainer[]).map((c) => (
              <option key={c} value={c}>{TAMS_CONTAINER_LABELS[c]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="tams-output-bitrate">Video bitrate (kbps)</label>
          <input
            id="tams-output-bitrate"
            type="number"
            min={defaults?.ranges.videoBitrateKbps[0]}
            max={defaults?.ranges.videoBitrateKbps[1]}
            value={form.videoBitrateKbps}
            placeholder={d ? String(d.videoBitrateKbps) : 'instance default'}
            onChange={(e) => onChange({ videoBitrateKbps: e.target.value })}
            className={inputCls}
          />
        </div>
      </div>
      <p className="text-[10px] text-[--color-text-muted]">
        An empty field uses the instance default. Which feeds are captured is chosen per production, on its TAMS output slot.
      </p>
    </>
  )
}
