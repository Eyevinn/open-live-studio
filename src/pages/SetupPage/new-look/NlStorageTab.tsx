import { useEffect, useRef } from 'react'
import { NlButton, NlTextField } from '@/components/new-look'
import {
  isS3Connection,
  type ApiS3StorageConnection,
  type ApiStorageConnection,
  type StorageConnectionKind,
  type StorageConnectionTestResult,
  type TamsConnectionTestResult,
} from '@/lib/api'
import { cn } from '@/lib/cn'
import { capacityText, type CapacityState } from '@/lib/storageCapacity'
import { STORAGE_ROLE_LABELS, testOutcome, type StorageConnectionForm } from '@/lib/storageConnection'
import { TAMS_TEST_STAGE_LABELS, tamsSaveBlocked, tamsTestSummary } from '@/lib/tamsConnection'
import { timeSince } from '../SourcesPanel'
import { STORAGE_KIND_LABELS, STORAGE_ROLES, useStorageEditor } from '../StoragePanel'
import { TamsStorageFields, tamsRowDetail } from '../TamsStorageFields'
import { NlDeleteDialog } from './NlDeleteDialog'
import { ErrorText, Hint, NlSidePanel, Notice, SIDE_PANEL_SLOT, TABLE_FRAME, tabGridClass, type NoticeTone } from './NlSidePanel'

/**
 * The Storage tab of the new-look Inputs and outputs page (OL-117c,
 * studio#348): S3 buckets and TAMS gateways in a table with their free
 * space, and New, Edit and Test in a side panel so the list stays visible.
 * It uses the same state and requests as Classic (`useStorageEditor`), so the
 * secret key and the TAMS token are shown and sent no more than there: never
 * read back, sent only when typed, dropped when the panel closes or saves.
 * The instance default is read-only, as in Classic. `isPhone` makes the tab
 * read-only (ADR-001).
 */

export const STORAGE_DESCRIPTION = 'Where clips and recordings are kept: S3 buckets and TAMS gateways.'

const KIND_HINTS: Record<StorageConnectionKind, string> = {
  s3: 'Clips and recordings in an S3-compatible bucket.',
  tams: 'Time-addressable media storage.',
}

/** Where the connection points, as one line. */
function storageDetail(c: ApiStorageConnection): string {
  return isS3Connection(c)
    ? `${c.endpoint} · bucket ${c.defaultBucket ?? '(none)'} · ${c.secretKeySet ? 'Secret key set' : 'No secret key'}`
    : tamsRowDetail(c)
}

function FreeSpace({ connection, state }: { connection: ApiStorageConnection; state: CapacityState | undefined }) {
  // Free space is S3-only: the backend refuses it on a TAMS connection.
  if (!isS3Connection(connection)) return <span className="text-[var(--nl-text-muted)]">Not reported</span>
  if (!state) return <span className="text-[var(--nl-text-muted)]">—</span>
  const text = capacityText(state)
  return <span data-testid="storage-capacity" className="block text-[11px] break-words" title={text}>{text}</span>
}

/** The S3 form (studio#217): endpoint, credentials, default bucket and role. */
function S3Fields({ form, editing, onChange }: {
  form: StorageConnectionForm
  editing: ApiS3StorageConnection | null
  onChange: (next: Partial<StorageConnectionForm>) => void
}) {
  return (
    <>
      <NlTextField label="Name" autoFocus value={form.name} onChange={(e) => onChange({ name: e.target.value })} placeholder="Customer clips" />
      <NlTextField label="Endpoint" value={form.endpoint} onChange={(e) => onChange({ endpoint: e.target.value })} placeholder="https://s3.eu-north-1.amazonaws.com" />
      <div className="grid grid-cols-2 gap-3 items-end">
        <NlTextField label="Region" value={form.region} onChange={(e) => onChange({ region: e.target.value })} placeholder="us-east-1" />
        <label className="flex items-center gap-2 h-8 text-xs">
          <input type="checkbox" checked={form.useSsl} onChange={(e) => onChange({ useSsl: e.target.checked })} />
          Use SSL (https)
        </label>
      </div>
      <NlTextField label="Access key" value={form.accessKey} onChange={(e) => onChange({ accessKey: e.target.value })} autoComplete="off" />
      <NlTextField
        label="Secret key"
        type="password"
        value={form.secretKey}
        onChange={(e) => onChange({ secretKey: e.target.value })}
        autoComplete="new-password"
        placeholder={editing?.secretKeySet ? 'Secret key set (leave empty to keep it)' : ''}
        hint={editing?.secretKeySet ? 'Secret key set. Type a new one only to replace it.' : undefined}
      />
      <NlTextField label="Default bucket" value={form.defaultBucket} onChange={(e) => onChange({ defaultBucket: e.target.value })} placeholder="my-clips" />
      <fieldset className="m-0 p-0 border-0 flex flex-col gap-1 min-w-0">
        <legend className="p-0 mb-1 text-xs font-medium text-[var(--nl-text-muted)]">Role</legend>
        <div className="grid grid-cols-3 gap-2">
          {STORAGE_ROLES.map((r) => (
            <NlButton key={r} size="sm" selected={form.role === r} onClick={() => onChange({ role: r })}>
              {STORAGE_ROLE_LABELS[r]}
            </NlButton>
          ))}
        </div>
      </fieldset>
    </>
  )
}

const OUTCOME_TONE: Record<ReturnType<typeof testOutcome>, NoticeTone> = { success: 'ok', warning: 'neutral', error: 'warning' }

function S3TestResult({ result }: { result: StorageConnectionTestResult }) {
  const outcome = testOutcome(result)
  return (
    <Notice tone={OUTCOME_TONE[outcome]} role="status" testId="storage-test-result">
      <strong className="font-semibold">{result.message}</strong>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[12px]">
        <dt className="text-[var(--nl-text-muted)]">Reachable</dt>
        <dd className="m-0">{result.reachable ? 'yes' : 'no'}</dd>
        <dt className="text-[var(--nl-text-muted)]">Credentials</dt>
        <dd className="m-0">{result.auth === 'ok' ? 'ok' : result.auth === 'forbidden' ? 'valid, no list permission' : 'failed'}</dd>
        <dt className="text-[var(--nl-text-muted)]">Bucket</dt>
        <dd className="m-0">{result.bucket === 'found' ? 'found' : result.bucket === 'not-found' ? 'not found' : 'not checked'}</dd>
      </dl>
      {outcome === 'warning' && <p className="m-0 text-xs">Warning: this key cannot list the bucket, so browsing objects from Studio will not work.</p>}
      {result.note && <p className="m-0 text-[11px] text-[var(--nl-text-muted)]">{result.note}</p>}
      <p className="m-0 text-[11px] text-[var(--nl-text-muted)]">Checked from open-live</p>
    </Notice>
  )
}

function TamsTestResult({ result }: { result: TamsConnectionTestResult }) {
  return (
    <Notice tone={result.ok ? 'ok' : 'warning'} role="status" testId="tams-test-result">
      <strong className="font-semibold">{tamsTestSummary(result)}</strong>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[12px]">
        <dt className="text-[var(--nl-text-muted)]">Stage</dt>
        <dd className="m-0">{TAMS_TEST_STAGE_LABELS[result.stage]}</dd>
        {result.ok && (
          <>
            <dt className="text-[var(--nl-text-muted)]">Latency</dt>
            <dd className="m-0">{result.latencyMs} ms</dd>
            <dt className="text-[var(--nl-text-muted)]">Event streams</dt>
            <dd className="m-0">{result.gateway.eventStreamMechanisms.join(', ') || 'none'}</dd>
          </>
        )}
      </dl>
      {!result.ok && <p className="m-0 nl-mono text-[12px] break-words">{result.error}</p>}
      <p className="m-0 text-[11px] text-[var(--nl-text-muted)]">Checked from open-live</p>
    </Notice>
  )
}

interface NlStorageTabProps {
  isPhone: boolean
  /** Open this connection in the side panel once it is loaded (`?edit=<id>`, studio#266). */
  editId?: string | null
  onEditOpened?: () => void
}

export function NlStorageTab({ isPhone, editId, onEditOpened }: NlStorageTabProps) {
  const editor = useStorageEditor({ editId: isPhone ? null : editId, onEditOpened })
  const {
    connections, isLoading, loadError, lastFetchedAt, refresh, capacity,
    formState, choosingKind, setChoosingKind, formError, untrusted, saving,
    openAdd, startAdd, openEdit, closeForm, patchForm, patchTamsForm, handleSave,
    testState, setTestState, openTest, runTest,
    deleteTarget, setDeleteTarget, deleteError, setDeleteError, deleting, handleDelete,
  } = editor
  const returnFocusRef = useRef<HTMLElement | null>(null)

  /** Which side panel is open: one at a time. */
  const panel = formState ? 'form' : testState ? 'test' : choosingKind ? 'kind' : null
  const panelOpen = !isPhone && panel !== null

  // Phone tier: nothing that changes state opens (ADR-001), so an open panel closes.
  useEffect(() => {
    if (!isPhone) return
    if (formState) closeForm()
    if (choosingKind) setChoosingKind(false)
  }, [isPhone, formState, choosingKind, closeForm, setChoosingKind])

  const prevPanel = useRef<string | null>(null)
  useEffect(() => {
    // Saving or closing the panel: give focus back to where it came from.
    if (prevPanel.current !== null && panel === null) {
      returnFocusRef.current?.focus()
      returnFocusRef.current = null
    }
    prevPanel.current = panel
  }, [panel])

  function closeAll() {
    closeForm()
    setTestState(null)
    setChoosingKind(false)
  }

  function remember(trigger: HTMLElement | null) {
    // Moving from one panel to another keeps the first opener.
    if (panel === null) returnFocusRef.current = trigger
  }

  const editing = formState?.original ?? null
  const selectedId = formState?.original?.id ?? testState?.connection.id ?? null

  return (
    <div className={tabGridClass(panelOpen)}>
      <div className="flex flex-col gap-3 min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          <p className="m-0 mr-auto text-[13px] text-[var(--nl-text-muted)]">{STORAGE_DESCRIPTION}</p>
          <span className="nl-mono text-[11px] text-[var(--nl-text-muted)]">
            {connections.length} connections · refreshed {timeSince(lastFetchedAt)}{isLoading ? ' · refreshing…' : ''}
          </span>
          {!isPhone && (
            <NlButton variant="primary" onClick={(e) => { remember(e.currentTarget); closeAll(); openAdd() }}>New storage</NlButton>
          )}
        </div>

        {loadError && (
          <Notice tone="warning" role="alert">
            <div className="flex items-center gap-3">
              <span className="mr-auto">Could not load storage connections: {loadError}</span>
              <NlButton size="sm" onClick={() => void refresh()}>Retry</NlButton>
            </div>
          </Notice>
        )}

        <div className={TABLE_FRAME}>
          <table className="w-full table-fixed border-collapse text-[13px]">
            <caption className="sr-only">Storage</caption>
            <colgroup>
              <col className="w-[18%]" />
              <col className="w-[11%]" />
              <col />
              <col className="w-[22%]" />
              <col className="w-[190px]" />
            </colgroup>
            <thead>
              <tr className="text-left text-[11px] font-medium text-[var(--nl-text-muted)]">
                <th scope="col" className="py-2 px-2 font-medium">Name</th>
                <th scope="col" className="py-2 px-2 font-medium">Type</th>
                <th scope="col" className="py-2 px-2 font-medium">Address</th>
                <th scope="col" className="py-2 px-2 font-medium">Free space</th>
                <th scope="col" className="py-2 px-2 font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {connections.length === 0 && !loadError && (
                <tr>
                  <td colSpan={5} className="py-4 px-2 text-[var(--nl-text-muted)]">
                    {isLoading
                      ? 'Loading storage…'
                      : 'No storage connections. Add an S3 bucket for clips and recordings, or a TAMS gateway for time-addressable recordings.'}
                  </td>
                </tr>
              )}
              {connections.map((c) => {
                const kind: StorageConnectionKind = isS3Connection(c) ? 's3' : 'tams'
                const detail = storageDetail(c)
                const selected = selectedId === c.id
                return (
                  <tr
                    key={c.id}
                    data-testid="storage-connection-row"
                    className={cn('border-t border-[var(--nl-line)] align-top', selected && 'bg-[var(--nl-accent-tint)] shadow-[inset_3px_0_0_var(--nl-accent)]')}
                  >
                    <td className="py-2 px-2 min-w-0">
                      <span className="block font-semibold truncate" title={c.name}>{c.name}</span>
                      {c.isDefault && <span className="block text-[11px] text-[var(--nl-text-muted)]">Instance default · read-only</span>}
                    </td>
                    <td className="py-2 px-2 min-w-0">
                      <span data-testid="storage-kind" className="nl-mono inline-block max-w-full truncate rounded-[var(--nl-radius-control)] bg-[var(--nl-button)] px-1.5 py-0.5 text-[11px]">
                        {STORAGE_KIND_LABELS[kind]}
                      </span>
                      {isS3Connection(c) && <span className="block mt-1 text-[11px] text-[var(--nl-text-muted)] truncate">{STORAGE_ROLE_LABELS[c.role]}</span>}
                    </td>
                    <td className="py-2 px-2 min-w-0"><span className="block nl-mono text-[11px] truncate" title={detail}>{detail}</span></td>
                    <td className="py-2 px-2 min-w-0"><FreeSpace connection={c} state={capacity[c.id]} /></td>
                    <td className="py-1.5 px-2">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {!isPhone && (
                        <NlButton
                          size="sm"
                          selected={testState?.connection.id === c.id}
                          aria-label={`Test ${c.name}`}
                          onClick={(e) => { remember(e.currentTarget); closeForm(); setChoosingKind(false); openTest(c) }}
                        >
                          Test
                        </NlButton>
                        )}
                        {!c.isDefault && !isPhone && (
                          <>
                            <NlButton
                              size="sm"
                              selected={formState?.original?.id === c.id}
                              aria-label={`Edit ${c.name}`}
                              onClick={(e) => { remember(e.currentTarget); setTestState(null); setChoosingKind(false); openEdit(c) }}
                            >
                              Edit
                            </NlButton>
                            <NlButton
                              size="sm"
                              variant="ghost"
                              aria-label={`Delete ${c.name}`}
                              onClick={() => { setDeleteError(null); setDeleteTarget(c) }}
                            >
                              Delete
                            </NlButton>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {panelOpen && (
        <div className={SIDE_PANEL_SLOT}>
          {panel === 'kind' && (
            <NlSidePanel title="New storage" subtitle="What kind of storage?" onClose={closeAll} testId="nl-storage-panel">
              <div className="flex flex-col gap-2">
                {(['s3', 'tams'] as const).map((k, i) => (
                  <NlButton key={k} autoFocus={i === 0} className="h-auto py-2 flex-col items-start" onClick={() => startAdd(k)}>
                    <span>{STORAGE_KIND_LABELS[k]}</span>
                    <span className="text-[11px] font-normal text-[var(--nl-text-muted)]">{KIND_HINTS[k]}</span>
                  </NlButton>
                ))}
              </div>
              <div className="flex justify-end pt-1">
                <NlButton onClick={closeAll}>Cancel</NlButton>
              </div>
            </NlSidePanel>
          )}

          {panel === 'form' && formState && (
            <NlSidePanel
              title={editing ? `Edit ${editing.name}` : `New ${formState.kind === 'tams' ? 'TAMS gateway' : 'S3 storage'}`}
              subtitle={<>Type: <span data-testid="storage-form-kind" className="nl-mono">{STORAGE_KIND_LABELS[formState.kind]}{editing ? ' (cannot be changed)' : ''}</span></>}
              onClose={closeAll}
              testId="nl-storage-panel"
            >
              <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void handleSave() }}>
                {formState.kind === 'tams' ? (
                  <TamsStorageFields form={formState.form} editing={formState.original} onChange={patchTamsForm} />
                ) : (
                  <S3Fields form={formState.form} editing={formState.original} onChange={patchForm} />
                )}
                {formError && <ErrorText>{formError}</ErrorText>}
                {untrusted && (
                  <Hint>
                    {formState.kind === 'tams'
                      ? 'Studio cannot change this. The server administrator must add the gateway host to TRUSTED_TAMS_HOSTS.'
                      : 'Studio cannot change this. The server administrator must add the endpoint host to TRUSTED_STORAGE_HOSTS.'}
                  </Hint>
                )}
                <div className="flex justify-end gap-2 pt-1">
                  <NlButton onClick={closeAll}>Cancel</NlButton>
                  <NlButton
                    type="submit"
                    variant="primary"
                    disabled={saving || (formState.kind === 'tams' && tamsSaveBlocked(formState.form))}
                  >
                    {saving ? 'Saving…' : 'Save'}
                  </NlButton>
                </div>
              </form>
            </NlSidePanel>
          )}

          {panel === 'test' && testState && (
            <NlSidePanel
              title={`Test ${testState.connection.name}`}
              subtitle={<>Type: <span className="nl-mono">{STORAGE_KIND_LABELS[testState.kind]}</span></>}
              onClose={closeAll}
              testId="nl-storage-panel"
            >
              <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void runTest() }}>
                {testState.kind === 's3' ? (
                  <NlTextField
                    label="Bucket"
                    autoFocus
                    value={testState.bucket}
                    onChange={(e) => setTestState({ ...testState, bucket: e.target.value })}
                    placeholder={testState.connection.defaultBucket ?? 'bucket to test'}
                  />
                ) : (
                  <Hint>Checks the credential, then calls <code>GET /service</code> on {testState.connection.gatewayUrl}.</Hint>
                )}
                {isS3Connection(testState.connection) && (
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xs font-medium text-[var(--nl-text-muted)]">Free space</span>
                    <FreeSpace connection={testState.connection} state={capacity[testState.connection.id]} />
                  </div>
                )}
                <div className="flex justify-end gap-2">
                  <NlButton onClick={closeAll}>Close</NlButton>
                  <NlButton type="submit" variant="primary" autoFocus={testState.kind === 'tams'} disabled={testState.running}>
                    {testState.running ? 'Testing…' : 'Test connection'}
                  </NlButton>
                </div>
                {testState.error && <ErrorText>{testState.error}</ErrorText>}
                {testState.kind === 's3' && testState.result && <S3TestResult result={testState.result} />}
                {testState.kind === 'tams' && testState.result && <TamsTestResult result={testState.result} />}
              </form>
            </NlSidePanel>
          )}
        </div>
      )}

      {deleteTarget && (
        <NlDeleteDialog
          name={deleteTarget.name}
          message=""
          error={deleteError}
          onCancel={() => { if (!deleting) { setDeleteTarget(null); setDeleteError(null) } }}
          onDelete={() => { void handleDelete() }}
        />
      )}
    </div>
  )
}
