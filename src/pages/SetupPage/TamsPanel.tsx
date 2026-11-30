import { useCallback, useEffect, useState } from 'react'
import { useEditFromLink } from '@/hooks/useEditFromLink'
import { useTamsConnectionsStore } from '@/store/tamsConnections.store'
import { useProductionsStore } from '@/store/productions.store'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { inputCls, labelCls } from '@/components/ui/SrtDirectionFields'
import { tamsConnectionsApi, type ApiTamsConnection, type TamsConnectionTestResult } from '@/lib/api'
import {
  DEFAULT_TAMS_OSC_SERVICE_ID,
  TAMS_AUTH_MODE_LABELS,
  TAMS_TEST_STAGE_LABELS,
  buildTamsCreateInput,
  buildTamsPatchInput,
  detectTamsAuthMode,
  effectiveTamsAuthMode,
  emptyTamsConnectionForm,
  formFromTamsConnection,
  isUntrustedTamsHostError,
  productionIdsInUse,
  tamsErrorMessage,
  tamsTestSummary,
  tokenDroppedByUrlChange,
  validateTamsConnectionForm,
  type TamsAuthModeChoice,
  type TamsConnectionForm,
} from '@/lib/tamsConnection'

const MODE_CHOICES: TamsAuthModeChoice[] = ['auto', 'osc', 'static']

function timeSince(ts: number): string {
  const secs = Math.floor((Date.now() - ts) / 1000)
  if (secs < 5) return 'just now'
  if (secs < 60) return `${secs}s ago`
  return `${Math.floor(secs / 60)}m ago`
}

/** Add / Edit dialog state. `original` is set when editing. */
interface FormState {
  original: ApiTamsConnection | null
  form: TamsConnectionForm
}

interface TestState {
  connection: ApiTamsConnection
  running: boolean
  result: TamsConnectionTestResult | null
  error: string | null
}

interface DeleteState {
  connection: ApiTamsConnection
  deleting: boolean
  error: string | null
  /** Productions using the connection, from the `409`. */
  productionIds: string[] | null
}

function TestResultView({ result }: { result: TamsConnectionTestResult }) {
  const tone = result.ok ? 'border-emerald-700 text-emerald-300' : 'border-red-700 text-red-300'
  return (
    <div data-testid="tams-test-result" className={`flex flex-col gap-2 rounded border p-3 ${tone}`}>
      <p className="text-sm">{tamsTestSummary(result)}</p>
      <div className="flex items-center justify-between text-xs">
        <span className="text-[--color-text-muted]">Stage</span>
        <span>{TAMS_TEST_STAGE_LABELS[result.stage]}</span>
      </div>
      {result.ok ? (
        <div className="flex items-center justify-between text-xs">
          <span className="text-[--color-text-muted]">Event streams</span>
          <span>{result.gateway.eventStreamMechanisms.join(', ') || 'none'}</span>
        </div>
      ) : (
        <p className="text-xs">{result.error}</p>
      )}
      <p className="text-xs text-[--color-text-muted]">Checked from open-live</p>
    </div>
  )
}

function modeChoiceLabel(choice: TamsAuthModeChoice): string {
  return choice === 'auto' ? 'Detect from URL' : TAMS_AUTH_MODE_LABELS[choice]
}

/**
 * Setup → TAMS (studio#271, OL-81 ticket 5; spec `tams-capture.md` §8.1).
 * Lists, creates, edits, tests and deletes the TAMS gateway connections that
 * production Replay capture writes to. The static token is write-only: it
 * lives only in this dialog's state while typed, is sent only when non-empty,
 * and is dropped as soon as the dialog closes or saves. Backend errors are
 * shown inline once (the API calls are `quiet`).
 */
export function TamsPanel({ editId, onEditOpened }: {
  /** Open this connection's edit dialog once it is loaded (`?edit=<id>`). */
  editId?: string | null
  onEditOpened?: () => void
} = {}) {
  const { connections, isLoading, loadError, lastFetchedAt, fetchAll, addConnection, updateConnection, removeConnection } =
    useTamsConnectionsStore()
  const productions = useProductionsStore((s) => s.productions)

  const refresh = useCallback(() => fetchAll(), [fetchAll])
  useEffect(() => { void refresh() }, [refresh])

  const [formState, setFormState] = useState<FormState | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [untrusted, setUntrusted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const [testState, setTestState] = useState<TestState | null>(null)
  const [deleteState, setDeleteState] = useState<DeleteState | null>(null)

  function openAdd() {
    setFormState({ original: null, form: { ...emptyTamsConnectionForm } })
    setFormError(null)
    setUntrusted(false)
  }

  function openEdit(c: ApiTamsConnection) {
    setFormState({ original: c, form: formFromTamsConnection(c) })
    setFormError(null)
    setUntrusted(false)
  }

  useEditFromLink(editId, connections, openEdit, onEditOpened)

  function closeForm() {
    // Dropping the form state also drops any typed token.
    setFormState(null)
    setFormError(null)
    setUntrusted(false)
    setSaving(false)
  }

  function patchForm(next: Partial<TamsConnectionForm>) {
    setFormState((s) => (s ? { ...s, form: { ...s.form, ...next } } : s))
  }

  async function handleSave() {
    if (!formState || saving) return
    const { original, form } = formState
    const invalid = validateTamsConnectionForm(form)
    if (invalid) { setFormError(invalid); return }
    setSaving(true)
    setFormError(null)
    setUntrusted(false)
    try {
      if (original) {
        const patch = buildTamsPatchInput(form, original)
        if (Object.keys(patch).length > 0) {
          const updated = await updateConnection(original.id, patch)
          setNotice(
            updated.appliesFrom === 'next-activation'
              ? `${updated.name} saved. A production using it is live: the change applies from its next activation.`
              : null,
          )
        }
      } else {
        await addConnection(buildTamsCreateInput(form))
        setNotice(null)
      }
      closeForm()
    } catch (err) {
      // Keep the dialog open with the entered values; show the backend message once.
      setFormError(tamsErrorMessage(err, 'Failed to save the TAMS connection'))
      setUntrusted(isUntrustedTamsHostError(err))
      setSaving(false)
    }
  }

  async function runTest(connection: ApiTamsConnection) {
    setTestState({ connection, running: true, result: null, error: null })
    try {
      const result = await tamsConnectionsApi.test(connection.id)
      setTestState((s) => (s && s.connection.id === connection.id ? { ...s, running: false, result } : s))
    } catch (err) {
      const message = tamsErrorMessage(err, 'Test failed')
      setTestState((s) => (s && s.connection.id === connection.id ? { ...s, running: false, error: message } : s))
    }
  }

  async function handleDelete() {
    if (!deleteState || deleteState.deleting) return
    const { connection } = deleteState
    setDeleteState({ ...deleteState, deleting: true, error: null, productionIds: null })
    try {
      await removeConnection(connection.id)
      setDeleteState(null)
    } catch (err) {
      setDeleteState((s) => (s && s.connection.id === connection.id
        ? {
            ...s,
            deleting: false,
            error: tamsErrorMessage(err, 'Failed to delete the TAMS connection'),
            productionIds: productionIdsInUse(err),
          }
        : s))
    }
  }

  function productionLabel(id: string): string {
    return productions.find((p) => p.id === id)?.name ?? id
  }

  const editing = formState?.original ?? null
  const form = formState?.form
  const detected = form ? detectTamsAuthMode(form.gatewayUrl) : null
  const mode = form ? effectiveTamsAuthMode(form) : null

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs text-[--color-text-muted] font-mono">
            {connections.length} TAMS gateways · refreshed {timeSince(lastFetchedAt)}
          </span>
          {isLoading && <span className="text-xs text-[--color-accent]">Refreshing…</span>}
        </div>
        <Button size="sm" variant="active" onClick={openAdd}>+ New Connection</Button>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded border border-amber-600 px-3 py-2 text-xs text-amber-300">
          <span>{notice}</span>
          <Button size="sm" variant="ghost" onClick={() => setNotice(null)}>Dismiss</Button>
        </div>
      )}

      {loadError && (
        <div className="flex items-center justify-between rounded border border-red-800 px-3 py-2 text-xs text-red-300">
          <span>Could not load TAMS connections: {loadError}</span>
          <Button size="sm" variant="ghost" onClick={() => void refresh()}>Retry</Button>
        </div>
      )}

      <div className="flex flex-col gap-1">
        {connections.map((c) => (
          <div
            key={c.id}
            data-testid="tams-connection-row"
            className="flex items-center gap-3 px-3 py-2.5 rounded bg-[--color-surface-3] border border-[--color-border]"
          >
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-[--color-text-primary] truncate">{c.name}</span>
                <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-[--color-surface-raised] text-[--color-text-muted]">
                  {TAMS_AUTH_MODE_LABELS[c.authMode]}{c.modeOverridden ? '' : ' · detected'}
                </span>
              </div>
              <span className="text-xs text-[--color-text-muted] font-mono truncate block">
                {c.gatewayUrl}
                {c.authMode === 'osc'
                  ? ` · service ${c.oscServiceId ?? DEFAULT_TAMS_OSC_SERVICE_ID}`
                  : ` · ${c.tokenSet ? 'Token set' : 'No token'}`}
              </span>
            </div>
            <Button size="sm" variant="ghost" className="text-white hover:text-orange-500" onClick={() => void runTest(c)}>
              Test
            </Button>
            <Button size="sm" variant="ghost" className="text-white hover:text-orange-500" onClick={() => openEdit(c)}>
              Edit
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-white hover:text-red-400"
              onClick={() => setDeleteState({ connection: c, deleting: false, error: null, productionIds: null })}
            >
              Delete
            </Button>
          </div>
        ))}
        {connections.length === 0 && !isLoading && !loadError && (
          <p className="text-sm text-[--color-text-muted] py-4 text-center">
            No TAMS gateways. Add one to capture productions for Open Replay.
          </p>
        )}
      </div>

      {/* Add / Edit */}
      {formState && form && (
        <Modal
          open
          title={editing ? 'Edit TAMS Gateway' : 'New TAMS Gateway'}
          onClose={closeForm}
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={closeForm}>Cancel</Button>
              <Button variant="active" onClick={() => void handleSave()} disabled={saving}>
                {saving ? 'Saving…' : 'Save'}
              </Button>
            </div>
          }
        >
          <div className="flex flex-col gap-3">
            <div>
              <label className={labelCls} htmlFor="tams-name">Name</label>
              <input id="tams-name" type="text" value={form.name} onChange={(e) => patchForm({ name: e.target.value })} placeholder="OSC replay store" className={inputCls} />
            </div>
            <div>
              <label className={labelCls} htmlFor="tams-url">Gateway URL</label>
              <input
                id="tams-url"
                type="text"
                value={form.gatewayUrl}
                onChange={(e) => patchForm({ gatewayUrl: e.target.value })}
                placeholder="https://acme-replay.eyevinn-tams-gateway.auto.prod.osaas.io"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Authentication</label>
              <div className="grid grid-cols-3 gap-2">
                {MODE_CHOICES.map((choice) => {
                  // The backend cannot go back to detection once a mode was set explicitly.
                  const disabled = choice === 'auto' && editing?.modeOverridden === true
                  return (
                    <button
                      key={choice}
                      type="button"
                      disabled={disabled}
                      aria-pressed={form.authMode === choice}
                      onClick={() => patchForm({ authMode: choice })}
                      className={`py-2 rounded text-sm border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                        form.authMode === choice
                          ? 'bg-[var(--color-accent)] border-[var(--color-accent)] text-white'
                          : 'bg-[var(--color-surface-2)] border-[var(--color-border-strong)] text-[var(--color-text-muted)] hover:text-orange-500'
                      }`}
                    >
                      {modeChoiceLabel(choice)}
                    </button>
                  )
                })}
              </div>
              <p data-testid="tams-mode-note" className="text-xs text-[--color-text-muted] mt-1">
                {form.authMode === 'auto'
                  ? detected
                    ? `Detected from URL: ${TAMS_AUTH_MODE_LABELS[detected]}${detected === 'osc' ? ' (OSC host)' : ''}`
                    : 'Detected from URL once a valid URL is entered (OSC hosts use an OSC service token)'
                  : detected && detected !== form.authMode
                    ? `Set explicitly; the URL suggests ${TAMS_AUTH_MODE_LABELS[detected]}`
                    : 'Set explicitly'}
              </p>
            </div>

            {mode === 'osc' && (
              <p className="text-xs text-[--color-text-muted]">
                open-live mints an OSC service access token with this instance&apos;s OSC access token. No token is stored.
              </p>
            )}

            {mode === 'static' && (
              <div>
                <label className={labelCls} htmlFor="tams-token">Token</label>
                <input
                  id="tams-token"
                  type="password"
                  value={form.token}
                  onChange={(e) => patchForm({ token: e.target.value, ...(e.target.value ? { clearToken: false } : {}) })}
                  autoComplete="new-password"
                  placeholder={editing?.tokenSet ? 'Token set (leave empty to keep it)' : 'Optional bearer token'}
                  className={inputCls}
                />
                {editing?.tokenSet && (
                  <>
                    <p className="text-xs text-[--color-text-muted] mt-1">Token set. Type a new one only to replace it.</p>
                    <label className="flex items-center gap-2 text-xs text-[--color-text-primary] mt-1">
                      <input
                        type="checkbox"
                        checked={form.clearToken}
                        disabled={!!form.token}
                        onChange={(e) => patchForm({ clearToken: e.target.checked })}
                      />
                      Remove the stored token
                    </label>
                  </>
                )}
                {tokenDroppedByUrlChange(form, editing) && (
                  <p className="text-xs text-amber-300 mt-1">
                    The gateway host changed: the stored token is not sent to a new host and will be removed. Enter it again to keep using one.
                  </p>
                )}
              </div>
            )}

            {mode === 'osc' && (
              <details className="rounded border border-[--color-border] px-3 py-2">
                <summary className="text-xs text-[--color-text-muted] cursor-pointer">Advanced</summary>
                <div className="mt-2">
                  <label className={labelCls} htmlFor="tams-osc-service">OSC service id</label>
                  <input
                    id="tams-osc-service"
                    type="text"
                    value={form.oscServiceId}
                    onChange={(e) => patchForm({ oscServiceId: e.target.value })}
                    placeholder={DEFAULT_TAMS_OSC_SERVICE_ID}
                    className={inputCls}
                  />
                  <p className="text-xs text-[--color-text-muted] mt-1">Leave empty for {DEFAULT_TAMS_OSC_SERVICE_ID}.</p>
                </div>
              </details>
            )}

            {formError && <p className="text-xs text-red-400">{formError}</p>}
            {untrusted && (
              <p className="text-xs text-[--color-text-muted]">
                Studio cannot change this. The server administrator must add the gateway host to TRUSTED_TAMS_HOSTS.
              </p>
            )}
          </div>
        </Modal>
      )}

      {/* Test */}
      {testState && (
        <Modal open title={`Test ${testState.connection.name}`} onClose={() => setTestState(null)}>
          <div className="flex flex-col gap-3">
            <div className="flex justify-end">
              <Button variant="active" onClick={() => void runTest(testState.connection)} disabled={testState.running}>
                {testState.running ? 'Testing…' : 'Test again'}
              </Button>
            </div>
            {testState.error && <p className="text-xs text-red-400">{testState.error}</p>}
            {testState.result && <TestResultView result={testState.result} />}
          </div>
        </Modal>
      )}

      {/* Delete */}
      {deleteState && (
        <Modal open title="Delete TAMS Gateway" onClose={() => setDeleteState(null)} className="max-w-sm">
          <div className="flex flex-col gap-4">
            <p className="text-sm text-[--color-text-primary]">
              Delete <span className="font-semibold">{deleteState.connection.name}</span>? This cannot be undone.
            </p>
            {deleteState.error && <p className="text-xs text-red-400">{deleteState.error}</p>}
            {deleteState.productionIds && deleteState.productionIds.length > 0 && (
              <div className="text-xs text-[--color-text-muted]">
                <p>Turn off Replay capture or pick another gateway in these productions first:</p>
                <ul data-testid="tams-in-use" className="list-disc pl-5 mt-1">
                  {deleteState.productionIds.map((id) => <li key={id}>{productionLabel(id)}</li>)}
                </ul>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setDeleteState(null)}>Cancel</Button>
              <Button variant="danger" onClick={() => void handleDelete()} disabled={deleteState.deleting}>Delete</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
