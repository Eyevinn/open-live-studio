import { useCallback, useEffect, useId, useState } from 'react'
import { BucketBrowserModal } from '@/components/ui/BucketBrowserModal'
import { Button } from '@/components/ui/Button'
import { NlButton, NlSelectField, NlTextField } from '@/components/new-look'
import { inputCls, labelCls } from '@/components/ui/SrtDirectionFields'
import { CLIP_REF_LABELS, type ClipRefState, type ClipRefType } from '@/lib/clipRef'
import { DEFAULT_STORAGE_CONNECTION_ID, isS3Connection } from '@/lib/api'
import { clipPickerConnections } from '@/lib/storageConnection'
import { useStorageStore } from '@/store/storage.store'
import { useLook } from '@/store/look.store'

/**
 * Storage-connection picker for an `s3` reference (studio#217). Offers the
 * instance default plus stored connections with role `clip` or `both`. '' is
 * the default and serializes to no `connectionId`. A reference that already
 * points at a connection not in that list (deleted, or role `recording`) keeps
 * it as an extra option so editing the source does not silently drop it. The
 * "no longer exists" warning waits for the first successful list (`loaded`) so
 * it does not flash while the connections are still being fetched.
 */
function ConnectionPicker({ value, onChange }: { value: ClipRefState; onChange: (next: ClipRefState) => void }) {
  const connections = useStorageStore((s) => s.connections)
  const loadError = useStorageStore((s) => s.loadError)
  const loaded = useStorageStore((s) => s.loaded)
  const fetchAll = useStorageStore((s) => s.fetchAll)

  useEffect(() => { void fetchAll() }, [fetchAll])

  const defaultEntry = connections.find((c) => c.id === DEFAULT_STORAGE_CONNECTION_ID)
  const options = clipPickerConnections(connections)
  const current = value.connectionId
  const currentListed = !current || options.some((c) => c.id === current)
  const currentStored = connections.find((c) => c.id === current)

  const isNewLook = useLook() === 'new'

  function choose(id: string) {
    const picked = options.find((c) => c.id === id)
    onChange({
      ...value,
      connectionId: id,
      // Pre-fill Bucket from the connection's default bucket; still editable.
      ...(picked?.defaultBucket ? { bucket: picked.defaultBucket } : {}),
    })
  }

  const optionList = (
    <>
      <option value="">{defaultEntry ? defaultEntry.name : 'Default (instance storage)'}</option>
      {options.map((c) => (
        <option key={c.id} value={c.id}>{c.name}{c.defaultBucket ? ` (${c.defaultBucket})` : ''}</option>
      ))}
      {!currentListed && (
        <option value={current}>
          {currentStored
            ? `${currentStored.name} (${isS3Connection(currentStored) ? `role: ${currentStored.role}` : 'TAMS gateway, not for clips'})`
            : loaded ? `Unknown connection (${current})` : `${current} (loading…)`}
        </option>
      )}
    </>
  )
  const missing = loaded && !currentListed && !currentStored && !loadError

  if (isNewLook) {
    return (
      <div className="flex flex-col gap-1">
        <NlSelectField label="Storage connection" value={current} onChange={(e) => choose(e.target.value)}>
          {optionList}
        </NlSelectField>
        {loadError && (
          <p className="m-0 text-[11px] text-[var(--nl-text-muted)]">Could not load storage connections: {loadError}</p>
        )}
        {missing && (
          <p role="alert" className="m-0 text-xs text-[var(--nl-warning)]">This connection no longer exists; cueing the clip will fail until another is chosen.</p>
        )}
      </div>
    )
  }

  return (
    <div>
      <label className={labelCls}>Storage Connection</label>
      <select value={current} onChange={(e) => choose(e.target.value)} className={inputCls}>
        {optionList}
      </select>
      {loadError && (
        <p className="text-xs text-[--color-text-muted] mt-1">Could not load storage connections: {loadError}</p>
      )}
      {missing && (
        <p className="text-xs text-amber-400 mt-1">This connection no longer exists; cueing the clip will fail until another is chosen.</p>
      )}
    </div>
  )
}

/**
 * Clip-reference form fields: a `url` / `s3` type selector plus the variant's
 * inputs. Shared by the New Source and Edit dialogs and the Clips panel New clip
 * dialog so all build the same `ClipReference` the backend resolves (studio#148,
 * studio#217). In `s3` mode a Browse button opens the read-only bucket browser
 * (studio#218), which fills Object Key and Bucket. `error` is the inline validation message surfaced under the fields.
 */
export function ClipReferenceFields({
  value,
  onChange,
  error,
}: {
  value: ClipRefState
  onChange: (next: ClipRefState) => void
  error: string | null
}) {
  // Read-only bucket browser behind the Browse button (studio#218).
  const [browsing, setBrowsing] = useState(false)
  const typeLabelId = useId()
  const closeBrowser = useCallback(() => setBrowsing(false), [])
  const isNewLook = useLook() === 'new'
  const browser = browsing && (
    <BucketBrowserModal
      connectionId={value.connectionId}
      formBucket={value.bucket}
      onPick={(bucket, key) => { onChange({ ...value, bucket, key }); setBrowsing(false) }}
      onClose={closeBrowser}
    />
  )

  // New look (OL-136, #401): the same fields and checks in the new-look
  // controls — sentence-case labels, purple for the chosen type, no orange.
  if (isNewLook) {
    return (
      <>
        <div className="flex flex-col gap-1">
          <span id={typeLabelId} className="text-xs font-medium text-[var(--nl-text-muted)]">Reference type</span>
          <div role="group" aria-labelledby={typeLabelId} className="grid grid-cols-2 gap-2">
            {(Object.keys(CLIP_REF_LABELS) as ClipRefType[]).map((t) => (
              <NlButton key={t} selected={value.type === t} onClick={() => onChange({ ...value, type: t })}>
                {CLIP_REF_LABELS[t]}
              </NlButton>
            ))}
          </div>
        </div>
        {value.type === 'url' ? (
          <NlTextField
            label="Clip URL"
            value={value.url}
            placeholder="https://example.com/clip.mp4"
            onChange={(e) => onChange({ ...value, url: e.target.value })}
          />
        ) : (
          <>
            <ConnectionPicker value={value} onChange={onChange} />
            <NlTextField
              label="Bucket"
              value={value.bucket}
              placeholder="my-clips"
              onChange={(e) => onChange({ ...value, bucket: e.target.value })}
            />
            <div className="flex items-end gap-2">
              <NlTextField
                label="Object key"
                className="flex-1"
                value={value.key}
                placeholder="highlights/clip.mp4"
                onChange={(e) => onChange({ ...value, key: e.target.value })}
              />
              <NlButton onClick={() => setBrowsing(true)}>Browse</NlButton>
            </div>
            {browser}
          </>
        )}
        {error && <p role="alert" className="m-0 text-xs text-[var(--nl-warning)]">{error}</p>}
      </>
    )
  }

  return (
    <>
      <div>
        <label className={labelCls}>Reference Type</label>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(CLIP_REF_LABELS) as ClipRefType[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => onChange({ ...value, type: t })}
              className={`py-2 rounded text-sm border transition-colors ${
                value.type === t
                  ? 'bg-[var(--color-accent)] border-[var(--color-accent)] text-white'
                  : 'bg-[var(--color-surface-2)] border-[var(--color-border-strong)] text-[var(--color-text-muted)] hover:text-orange-500'
              }`}
            >
              {CLIP_REF_LABELS[t]}
            </button>
          ))}
        </div>
      </div>
      {value.type === 'url' ? (
        <div>
          <label className={labelCls}>Clip URL</label>
          <input
            type="text"
            value={value.url}
            placeholder="https://example.com/clip.mp4"
            onChange={(e) => onChange({ ...value, url: e.target.value })}
            className={inputCls}
          />
        </div>
      ) : (
        <>
          <ConnectionPicker value={value} onChange={onChange} />
          <div>
            <label className={labelCls}>Bucket</label>
            <input
              type="text"
              value={value.bucket}
              placeholder="my-clips"
              onChange={(e) => onChange({ ...value, bucket: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Object Key</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={value.key}
                placeholder="highlights/clip.mp4"
                onChange={(e) => onChange({ ...value, key: e.target.value })}
                className={inputCls}
              />
              <Button type="button" variant="default" onClick={() => setBrowsing(true)}>Browse</Button>
            </div>
          </div>
          {browser}
        </>
      )}
      {error && <p className="text-xs text-red-400 mt-1">{error}</p>}
    </>
  )
}
