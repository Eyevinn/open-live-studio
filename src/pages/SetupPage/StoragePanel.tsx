import { useCallback, useEffect, useRef, useState } from 'react'
import { useEditFromLink } from '@/hooks/useEditFromLink'
import { useStorageStore } from '@/store/storage.store'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { inputCls, labelCls } from '@/components/ui/SrtDirectionFields'
import {
  isS3Connection,
  storageConnectionsApi,
  type ApiS3StorageConnection,
  type ApiStorageConnection,
  type ApiTamsStorageConnection,
  type StorageConnectionKind,
  type StorageConnectionRole,
  type StorageConnectionTestResult,
  type TamsConnectionTestResult,
} from '@/lib/api'
import {
  STORAGE_ROLE_LABELS,
  buildCreateInput,
  buildPatchInput,
  emptyStorageConnectionForm,
  formFromConnection,
  isUntrustedEndpointError,
  saveErrorMessage,
  testOutcome,
  validateStorageConnectionForm,
  type StorageConnectionForm,
} from '@/lib/storageConnection'
import { capacityText, type CapacityState } from '@/lib/storageCapacity'
import {
  buildTamsCreateInput,
  buildTamsPatchInput,
  emptyTamsConnectionForm,
  formFromTamsConnection,
  isUntrustedTamsHostError,
  tamsErrorMessage,
  tamsSaveBlocked,
  validateTamsConnectionForm,
  type TamsConnectionForm,
} from '@/lib/tamsConnection'
import { TamsStorageFields, TamsTestResultView, tamsRowDetail } from './TamsStorageFields'

/** Label of each kind in the Type column and the New storage choice (OL-83 §8.1). */
export const STORAGE_KIND_LABELS: Record<StorageConnectionKind, string> = {
  s3: 'S3',
  tams: 'TAMS gateway',
}

export const STORAGE_ROLES: StorageConnectionRole[] = ['clip', 'recording', 'both']

function timeSince(ts: number): string {
  const secs = Math.floor((Date.now() - ts) / 1000)
  if (secs < 5) return 'just now'
  if (secs < 60) return `${secs}s ago`
  return `${Math.floor(secs / 60)}m ago`
}

/**
 * Add / Edit dialog state, per kind. `original` is set when editing; the kind
 * of a stored connection cannot change (OL-82 §3.1).
 */
type FormState =
  | { kind: 's3'; original: ApiS3StorageConnection | null; form: StorageConnectionForm }
  | { kind: 'tams'; original: ApiTamsStorageConnection | null; form: TamsConnectionForm }

type TestState =
  | {
      kind: 's3'
      connection: ApiS3StorageConnection
      bucket: string
      running: boolean
      result: StorageConnectionTestResult | null
      error: string | null
    }
  | {
      kind: 'tams'
      connection: ApiTamsStorageConnection
      running: boolean
      result: TamsConnectionTestResult | null
      error: string | null
    }

function Fact({ label, value, ok }: { label: string; value: string; ok: boolean }) {
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-[--color-text-muted]">{label}</span>
      <span className={ok ? 'text-emerald-400' : 'text-red-400'}>{value}</span>
    </div>
  )
}

function TestResultView({ result }: { result: StorageConnectionTestResult }) {
  const outcome = testOutcome(result)
  const tone =
    outcome === 'success' ? 'border-emerald-700 text-emerald-300'
      : outcome === 'warning' ? 'border-amber-600 text-amber-300'
        : 'border-red-700 text-red-300'
  return (
    <div className={`flex flex-col gap-2 rounded border p-3 ${tone}`}>
      <p className="text-sm">{result.message}</p>
      <Fact label="Reachable" value={result.reachable ? 'yes' : 'no'} ok={result.reachable} />
      <Fact
        label="Credentials"
        value={result.auth === 'ok' ? 'ok' : result.auth === 'forbidden' ? 'valid, no list permission' : 'failed'}
        ok={result.auth === 'ok'}
      />
      <Fact
        label="Bucket"
        value={result.bucket === 'found' ? 'found' : result.bucket === 'not-found' ? 'not found' : 'not checked'}
        ok={result.bucket === 'found'}
      />
      {outcome === 'warning' && (
        <p className="text-xs text-amber-300">
          Warning: this key cannot list the bucket, so browsing objects from Studio will not work.
        </p>
      )}
      {result.note && <p className="text-xs text-[--color-text-muted]">{result.note}</p>}
      <p className="text-xs text-[--color-text-muted]">Checked from open-live</p>
    </div>
  )
}

/** Free-space line under a connection's subtitle (studio#245); nothing until first requested. */
function CapacityLine({ state }: { state: CapacityState | undefined }) {
  if (!state) return null
  return (
    <span data-testid="storage-capacity" className="text-xs text-[--color-text-muted] block">
      {capacityText(state)}
    </span>
  )
}

/** The S3 connection form (studio#217): endpoint, credentials, default bucket and role. */
function S3StorageFields({ form, editing, onChange }: {
  form: StorageConnectionForm
  editing: ApiS3StorageConnection | null
  onChange: (next: Partial<StorageConnectionForm>) => void
}) {
  const patchForm = onChange
  return (
    <>
      <div>
        <label className={labelCls}>Name</label>
        <input type="text" value={form.name} onChange={(e) => patchForm({ name: e.target.value })} placeholder="Customer clips" className={inputCls} />
      </div>
      <div>
        <label className={labelCls}>Endpoint</label>
        <input type="text" value={form.endpoint} onChange={(e) => patchForm({ endpoint: e.target.value })} placeholder="https://s3.eu-north-1.amazonaws.com" className={inputCls} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>Region</label>
          <input type="text" value={form.region} onChange={(e) => patchForm({ region: e.target.value })} placeholder="us-east-1" className={inputCls} />
        </div>
        <label className="flex items-center gap-2 text-sm text-[--color-text-primary] mt-5">
          <input type="checkbox" checked={form.useSsl} onChange={(e) => patchForm({ useSsl: e.target.checked })} />
          Use SSL (https)
        </label>
      </div>
      <div>
        <label className={labelCls}>Access Key</label>
        <input type="text" value={form.accessKey} onChange={(e) => patchForm({ accessKey: e.target.value })} autoComplete="off" className={inputCls} />
      </div>
      <div>
        <label className={labelCls}>Secret Key</label>
        <input
          type="password"
          value={form.secretKey}
          onChange={(e) => patchForm({ secretKey: e.target.value })}
          autoComplete="new-password"
          placeholder={editing?.secretKeySet ? 'Secret key set (leave empty to keep it)' : ''}
          className={inputCls}
        />
        {editing?.secretKeySet && (
          <p className="text-xs text-[--color-text-muted] mt-1">Secret key set. Type a new one only to replace it.</p>
        )}
      </div>
      <div>
        <label className={labelCls}>Default Bucket</label>
        <input type="text" value={form.defaultBucket} onChange={(e) => patchForm({ defaultBucket: e.target.value })} placeholder="my-clips" className={inputCls} />
      </div>
      <div>
        <label className={labelCls}>Role</label>
        <div className="grid grid-cols-3 gap-2">
          {STORAGE_ROLES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => patchForm({ role: r })}
              className={`py-2 rounded text-sm border transition-colors ${
                form.role === r
                  ? 'bg-[var(--color-accent)] border-[var(--color-accent)] text-white'
                  : 'bg-[var(--color-surface-2)] border-[var(--color-border-strong)] text-[var(--color-text-muted)] hover:text-orange-500'
              }`}
            >
              {STORAGE_ROLE_LABELS[r]}
            </button>
          ))}
        </div>
      </div>
    </>
  )
}

/**
 * Setup → Storage (studio#217, OL-21b.1). Lists, creates, edits, tests and
 * deletes storage connections of both kinds: S3 and TAMS gateway (OL-83
 * §8.1). The secret key and the TAMS token are write-only: they live only in
 * this dialog's state while typed, are sent only when non-empty, and are
 * dropped as soon as the dialog closes or saves. Backend errors are shown
 * inline once (the API calls are `quiet`, so no toast duplicates them).
 */
export function useStorageEditor({ editId, onEditOpened }: StoragePanelProps = {}) {
  const { connections, isLoading, loadError, lastFetchedAt, fetchAll, addConnection, updateConnection, removeConnection } =
    useStorageStore()

  // Per-row free space (studio#245). Each row is fetched independently and a
  // failure stays on its own row; a per-id sequence number drops stale replies
  // when a row is re-fetched (refresh, edit) before the previous reply lands.
  const [capacity, setCapacity] = useState<Record<string, CapacityState>>({})
  const capacitySeq = useRef<Record<string, number>>({})

  const loadCapacity = useCallback((id: string) => {
    const seq = (capacitySeq.current[id] ?? 0) + 1
    capacitySeq.current[id] = seq
    setCapacity((m) => ({ ...m, [id]: { kind: 'loading' } }))
    const settle = (next: CapacityState) => {
      if (capacitySeq.current[id] === seq) setCapacity((m) => ({ ...m, [id]: next }))
    }
    storageConnectionsApi.capacity(id).then(
      (result) => settle({ kind: 'loaded', result }),
      () => settle({ kind: 'error' }),
    )
  }, [])

  /** Reloads the list, then every row's capacity in parallel (mount and Retry). */
  const refresh = useCallback(async () => {
    await fetchAll()
    const { connections: loadedConnections, loadError: listError } = useStorageStore.getState()
    if (listError) return
    // Capacity is S3-only: the backend refuses it on a TAMS connection.
    for (const c of loadedConnections) if (isS3Connection(c)) loadCapacity(c.id)
  }, [fetchAll, loadCapacity])

  useEffect(() => { void refresh() }, [refresh])

  const [formState, setFormState] = useState<FormState | null>(null)
  /** "New storage" first asks for the kind (OL-83 §8.1). */
  const [choosingKind, setChoosingKind] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [untrusted, setUntrusted] = useState(false)
  const [saving, setSaving] = useState(false)

  const [testState, setTestState] = useState<TestState | null>(null)

  const [deleteTarget, setDeleteTarget] = useState<ApiStorageConnection | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  function openAdd() {
    setChoosingKind(true)
  }

  function startAdd(kind: StorageConnectionKind) {
    setChoosingKind(false)
    setFormState(kind === 'tams'
      ? { kind: 'tams', original: null, form: { ...emptyTamsConnectionForm } }
      : { kind: 's3', original: null, form: { ...emptyStorageConnectionForm } })
    setFormError(null)
    setUntrusted(false)
  }

  function openEdit(c: ApiStorageConnection) {
    setFormState(isS3Connection(c)
      ? { kind: 's3', original: c, form: formFromConnection(c) }
      : { kind: 'tams', original: c, form: formFromTamsConnection(c) })
    setFormError(null)
    setUntrusted(false)
  }

  useEditFromLink(editId, connections, (c) => { if (!c.isDefault) openEdit(c) }, onEditOpened)

  function closeForm() {
    // Dropping the form state also drops any typed secret.
    setFormState(null)
    setFormError(null)
    setUntrusted(false)
    setSaving(false)
  }

  function patchForm(next: Partial<StorageConnectionForm>) {
    setFormState((s) => (s?.kind === 's3' ? { ...s, form: { ...s.form, ...next } } : s))
  }

  function patchTamsForm(next: Partial<TamsConnectionForm>) {
    setFormState((s) => (s?.kind === 'tams' ? { ...s, form: { ...s.form, ...next } } : s))
  }

  async function handleSaveTams(state: Extract<FormState, { kind: 'tams' }>) {
    const { original, form } = state
    const invalid = validateTamsConnectionForm(form)
    if (invalid) { setFormError(invalid); return }
    setSaving(true)
    setFormError(null)
    setUntrusted(false)
    try {
      if (original) {
        const patch = buildTamsPatchInput(form, original)
        if (Object.keys(patch).length > 0) await updateConnection(original.id, patch)
      } else {
        await addConnection(buildTamsCreateInput(form))
      }
      closeForm()
    } catch (err) {
      // Keep the dialog open with the entered values; show the backend message once.
      setFormError(tamsErrorMessage(err, 'Failed to save the TAMS gateway'))
      setUntrusted(isUntrustedTamsHostError(err))
      setSaving(false)
    }
  }

  async function handleSave() {
    if (!formState || saving) return
    if (formState.kind === 'tams') { await handleSaveTams(formState); return }
    const { original, form } = formState
    const invalid = validateStorageConnectionForm(form, original ?? undefined)
    if (invalid) { setFormError(invalid); return }
    setSaving(true)
    setFormError(null)
    setUntrusted(false)
    try {
      if (original) {
        const patch = buildPatchInput(form, original)
        if (Object.keys(patch).length > 0) await updateConnection(original.id, patch)
        // Endpoint, credentials or bucket may have changed.
        loadCapacity(original.id)
      } else {
        const created = await addConnection(buildCreateInput(form))
        loadCapacity(created.id)
      }
      closeForm()
    } catch (err) {
      // Keep the dialog open with the entered values; show the backend message once.
      setFormError(saveErrorMessage(err))
      setUntrusted(isUntrustedEndpointError(err))
      setSaving(false)
    }
  }

  function openTest(c: ApiStorageConnection) {
    setTestState(isS3Connection(c)
      ? { kind: 's3', connection: c, bucket: c.defaultBucket ?? '', running: false, result: null, error: null }
      : { kind: 'tams', connection: c, running: false, result: null, error: null })
  }

  async function runTamsTest(connection: ApiTamsStorageConnection) {
    setTestState({ kind: 'tams', connection, running: true, result: null, error: null })
    try {
      const result = await storageConnectionsApi.testTams(connection.id)
      setTestState((s) => (s?.kind === 'tams' && s.connection.id === connection.id ? { ...s, running: false, result } : s))
    } catch (err) {
      const message = tamsErrorMessage(err, 'Test failed')
      setTestState((s) => (s?.kind === 'tams' && s.connection.id === connection.id ? { ...s, running: false, error: message } : s))
    }
  }

  async function runTest() {
    if (!testState || testState.running) return
    if (testState.kind === 'tams') { await runTamsTest(testState.connection); return }
    const { connection, bucket } = testState
    setTestState({ ...testState, running: true, result: null, error: null })
    try {
      const result = await storageConnectionsApi.test(connection.id, bucket.trim() || undefined)
      setTestState((s) => (s?.kind === 's3' && s.connection.id === connection.id ? { ...s, running: false, result } : s))
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Test failed'
      setTestState((s) => (s?.kind === 's3' && s.connection.id === connection.id ? { ...s, running: false, error: message } : s))
    }
  }

  async function handleDelete() {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    setDeleteError(null)
    try {
      await removeConnection(deleteTarget.id)
      setDeleteTarget(null)
    } catch (err) {
      // 409 carries the backend's reference counts in its message.
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete the storage connection')
    } finally {
      setDeleting(false)
    }
  }

  return {
    connections, isLoading, loadError, lastFetchedAt, refresh, capacity,
    formState, choosingKind, setChoosingKind, formError, untrusted, saving,
    openAdd, startAdd, openEdit, closeForm, patchForm, patchTamsForm, handleSave,
    testState, setTestState, openTest, runTest,
    deleteTarget, setDeleteTarget, deleteError, setDeleteError, deleting, handleDelete,
  }
}

/** The Storage tab's state and actions, shared by Classic and the new look (OL-117c). */
export type StorageEditor = ReturnType<typeof useStorageEditor>

interface StoragePanelProps {
  /** Open this connection's edit dialog once it is loaded (`?edit=<id>`, studio#266). */
  editId?: string | null
  onEditOpened?: () => void
}

/** Setup → Storage: Classic's layout; the state and requests are in `useStorageEditor`. */
export function StoragePanel(props: StoragePanelProps = {}) {
  const {
    connections, isLoading, loadError, lastFetchedAt, refresh, capacity,
    formState, choosingKind, setChoosingKind, formError, untrusted, saving,
    openAdd, startAdd, openEdit, closeForm, patchForm, patchTamsForm, handleSave,
    testState, setTestState, openTest, runTest,
    deleteTarget, setDeleteTarget, deleteError, setDeleteError, deleting, handleDelete,
  } = useStorageEditor(props)
  const editing = formState?.original ?? null

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs text-[--color-text-muted] font-mono">
            {connections.length} connections · refreshed {timeSince(lastFetchedAt)}
          </span>
          {isLoading && <span className="text-xs text-[--color-accent]">Refreshing…</span>}
        </div>
        <Button size="sm" variant="active" onClick={openAdd}>+ New Connection</Button>
      </div>

      {loadError && (
        <div className="flex items-center justify-between rounded border border-red-800 px-3 py-2 text-xs text-red-300">
          <span>Could not load storage connections: {loadError}</span>
          <Button size="sm" variant="ghost" onClick={() => void refresh()}>Retry</Button>
        </div>
      )}

      <div className="flex flex-col gap-1">
        {connections.map((c) => (
          <div
            key={c.id}
            data-testid="storage-connection-row"
            className="flex items-center gap-3 px-3 py-2.5 rounded bg-[--color-surface-3] border border-[--color-border]"
          >
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-[--color-text-primary] truncate">{c.name}</span>
                {c.isDefault && (
                  <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-[--color-surface-raised] text-[--color-text-muted] uppercase">
                    Instance default · read-only
                  </span>
                )}
                <span data-testid="storage-kind" className="text-xs font-mono px-1.5 py-0.5 rounded bg-[--color-surface-raised] text-[--color-text-muted]">
                  {STORAGE_KIND_LABELS[isS3Connection(c) ? 's3' : 'tams']}
                </span>
                {isS3Connection(c) && (
                  <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-[--color-surface-raised] text-[--color-text-muted]">
                    {STORAGE_ROLE_LABELS[c.role]}
                  </span>
                )}
              </div>
              <span className="text-xs text-[--color-text-muted] font-mono truncate block">
                {isS3Connection(c)
                  ? `${c.endpoint} · bucket ${c.defaultBucket ?? '(none)'} · ${c.secretKeySet ? 'Secret key set' : 'No secret key'}`
                  : tamsRowDetail(c)}
              </span>
              {/* Capacity (and bucket browsing) are S3-only (OL-83 §8.1). */}
              {isS3Connection(c) && <CapacityLine state={capacity[c.id]} />}
            </div>
            <Button size="sm" variant="ghost" className="text-white hover:text-orange-500" onClick={() => openTest(c)}>
              Test
            </Button>
            {!c.isDefault && (
              <>
                <Button size="sm" variant="ghost" className="text-white hover:text-orange-500" onClick={() => openEdit(c)}>
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-white hover:text-red-400"
                  onClick={() => { setDeleteError(null); setDeleteTarget(c) }}
                >
                  Delete
                </Button>
              </>
            )}
          </div>
        ))}
        {connections.length === 0 && !isLoading && !loadError && (
          <p className="text-sm text-[--color-text-muted] py-4 text-center">
            No storage connections. Add an S3 bucket for clips and recordings, or a TAMS gateway for time-addressable recordings.
          </p>
        )}
      </div>

      {/* New storage: type choice first (OL-83 §8.1) */}
      {choosingKind && (
        <Modal open title="New Storage Connection" onClose={() => setChoosingKind(false)} className="max-w-sm">
          <div className="flex flex-col gap-3">
            <p className="text-sm text-[--color-text-primary]">What kind of storage?</p>
            <div className="grid grid-cols-2 gap-2">
              {(['s3', 'tams'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => startAdd(k)}
                  className="py-3 rounded text-sm border bg-[var(--color-surface-2)] border-[var(--color-border-strong)] text-[var(--color-text-primary)] hover:text-orange-500 hover:border-orange-500 transition-colors"
                >
                  {STORAGE_KIND_LABELS[k]}
                </button>
              ))}
            </div>
            <p className="text-xs text-[--color-text-muted]">
              S3: clips and recordings in an S3-compatible bucket. TAMS gateway: time-addressable media storage.
            </p>
          </div>
        </Modal>
      )}

      {/* Add / Edit */}
      {formState && (
        <Modal
          open
          title={`${editing ? 'Edit' : 'New'} ${formState.kind === 'tams' ? 'TAMS Gateway' : 'Storage Connection'}`}
          onClose={closeForm}
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={closeForm}>Cancel</Button>
              <Button
                variant="active"
                onClick={() => void handleSave()}
                disabled={saving || (formState.kind === 'tams' && tamsSaveBlocked(formState.form))}
              >
                {saving ? 'Saving…' : 'Save'}
              </Button>
            </div>
          }
        >
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[--color-text-muted]">Type</span>
              <span data-testid="storage-form-kind" className="font-mono text-[--color-text-primary]">
                {STORAGE_KIND_LABELS[formState.kind]}{editing ? ' (cannot be changed)' : ''}
              </span>
            </div>
            {formState.kind === 'tams' ? (
              <TamsStorageFields form={formState.form} editing={formState.original} onChange={patchTamsForm} />
            ) : (
              <S3StorageFields form={formState.form} editing={formState.original} onChange={patchForm} />
            )}
            {formError && <p className="text-xs text-red-400">{formError}</p>}
            {untrusted && (
              <p className="text-xs text-[--color-text-muted]">
                {formState.kind === 'tams'
                  ? 'Studio cannot change this. The server administrator must add the gateway host to TRUSTED_TAMS_HOSTS.'
                  : 'Studio cannot change this. The server administrator must add the endpoint host to TRUSTED_STORAGE_HOSTS.'}
              </p>
            )}
          </div>
        </Modal>
      )}

      {/* Test */}
      {testState && (
        <Modal open title={`Test ${testState.connection.name}`} onClose={() => setTestState(null)}>
          <div className="flex flex-col gap-3">
            {testState.kind === 's3' && (
            <div>
              <label className={labelCls}>Bucket</label>
              <input
                type="text"
                value={testState.bucket}
                onChange={(e) => setTestState({ ...testState, bucket: e.target.value })}
                placeholder={testState.connection.defaultBucket ?? 'bucket to test'}
                className={inputCls}
              />
            </div>
            )}
            {testState.kind === 'tams' && (
              <p className="text-xs text-[--color-text-muted]">
                Checks the credential, then calls <code>GET /service</code> on {testState.connection.gatewayUrl}.
              </p>
            )}
            <div className="flex justify-end">
              <Button variant="active" onClick={() => void runTest()} disabled={testState.running}>
                {testState.running ? 'Testing…' : 'Test connection'}
              </Button>
            </div>
            {testState.error && <p className="text-xs text-red-400">{testState.error}</p>}
            {testState.kind === 's3' && testState.result && <TestResultView result={testState.result} />}
            {testState.kind === 'tams' && testState.result && <TamsTestResultView result={testState.result} />}
          </div>
        </Modal>
      )}

      {/* Delete */}
      {deleteTarget && (
        <Modal open title="Delete Storage Connection" onClose={() => { setDeleteTarget(null); setDeleteError(null) }} className="max-w-sm">
          <div className="flex flex-col gap-4">
            <p className="text-sm text-[--color-text-primary]">
              Delete <span className="font-semibold">{deleteTarget.name}</span>? This cannot be undone.
            </p>
            {deleteError && <p className="text-xs text-red-400">{deleteError}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => { setDeleteTarget(null); setDeleteError(null) }}>Cancel</Button>
              <Button variant="danger" onClick={() => void handleDelete()} disabled={deleting}>Delete</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
