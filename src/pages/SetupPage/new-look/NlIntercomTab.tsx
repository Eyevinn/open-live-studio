import { NlButton, NlPanel, NlStatus, NlTextField, type NlState } from '@/components/new-look'
import type { ApiIntercomConnectionStatus, IntercomConnectionTestResult } from '@/lib/api'
import {
  INTERCOM_KEY_UNKNOWN_TEXT,
  INTERCOM_NOT_CONFIGURED_TEXT,
  INTERCOM_NO_KEY_TEXT,
  INTERCOM_TEST_SCOPE_TEXT,
  intercomTestHeadline,
  intercomTestOutcome,
  sourceText,
  WHIP_KEY_HELP_TEXT,
  whipKeyNote,
  type IntercomConnectionForm,
} from '@/lib/intercomConnection'
import { useIntercomConnectionForm } from '../IntercomPanel'
import { NlDeleteDialog } from './NlDeleteDialog'
import { ErrorText, Fact, Hint, Notice, type NoticeTone } from './NlSidePanel'

/**
 * The Intercom tab of the new-look Inputs and outputs page (OL-117c,
 * studio#348): the Open Intercom manager connection as a form. It uses the
 * same state and requests as Classic (`useIntercomConnectionForm`), so keys
 * are shown and sent no more than there: they are never read back, only sent
 * when typed and only once the backend reported the mode for the address (the
 * API key in `direct` mode, the WHIP key in `direct` and `osc` mode,
 * studio#419), and dropped on save. **Test
 * connection** tests the unsaved values through `POST
 * /api/v1/intercom-connection/test` and says in plain words what worked or
 * what to check. When the manager needs no API key, the form says so instead
 * of only hiding the field. `isPhone` shows the status only (ADR-001).
 */

export const INTERCOM_DESCRIPTION =
  'The Open Intercom manager used for guest talkback. Guests who joined before a change get talkback when they rejoin.'

function statusState(status: ApiIntercomConnectionStatus): NlState {
  if (status.source === 'none') return 'off'
  return status.configured ? 'on' : 'warning'
}

function statusLabel(status: ApiIntercomConnectionStatus): string {
  if (status.source === 'none') return INTERCOM_NOT_CONFIGURED_TEXT
  return status.configured ? 'Configured' : 'Not usable'
}

function ConnectionStatus({ status }: { status: ApiIntercomConnectionStatus }) {
  return (
    <div data-testid="intercom-status" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <NlStatus state={statusState(status)} label={<span data-testid="intercom-status-headline">{statusLabel(status)}</span>} />
        {status.source !== 'none' && <span className="text-xs text-[var(--nl-text-muted)]">{sourceText(status)}</span>}
      </div>
      {status.problem && <ErrorText testId="intercom-status-problem">{status.problem}</ErrorText>}
      <div className="grid grid-cols-2 gap-3">
        {status.url && <Fact label="Manager URL"><span className="nl-mono text-[12px] break-all">{status.url}</span></Fact>}
        {status.mode && <Fact label="Sign-in"><span className="nl-mono text-[12px]">{status.mode === 'direct' ? 'API key (direct)' : 'Access token (osc)'}</span></Fact>}
        {status.mode === 'direct' && (
          <Fact label="API key"><span data-testid="intercom-status-api-key">{status.tokenSet ? 'set' : 'not set'}</span></Fact>
        )}
        {status.mode && (
          <Fact label="WHIP key"><span data-testid="intercom-status-whip-key">{status.whipKeySet ? 'set' : 'not set'}</span></Fact>
        )}
        {status.mode === 'osc' && <Fact label="Access token from">{status.patSource ?? 'not set'}</Fact>}
        {status.updatedAt && <Fact label="Updated">{new Date(status.updatedAt).toLocaleString()}</Fact>}
      </div>
    </div>
  )
}

const OUTCOME_TONE: Record<ReturnType<typeof intercomTestOutcome>, NoticeTone> = {
  success: 'ok',
  warning: 'neutral',
  error: 'warning',
}

function TestResult({ result }: { result: IntercomConnectionTestResult }) {
  const whip = whipKeyNote(result)
  return (
    <Notice tone={OUTCOME_TONE[intercomTestOutcome(result)]} role="status" testId="intercom-test-result">
      <strong data-testid="intercom-test-status" className="font-semibold">
        {intercomTestHeadline(result)}
        {result.httpStatus !== undefined && result.status !== 'ok' ? ` (HTTP ${result.httpStatus})` : ''}
      </strong>
      <p className="m-0">{result.message}</p>
      <p className="m-0 text-[11px] text-[var(--nl-text-muted)]">
        Tested {result.source === 'unsaved' ? 'the values in the form' : `the ${result.source} connection`}
        {result.url ? <> at <span className="nl-mono">{result.url}</span></> : null}
        {result.mode ? ` · sign-in: ${result.mode}` : ''}
        {result.patSource ? ` · access token from ${result.patSource}` : ''}
      </p>
      {whip && <p data-testid="intercom-test-whip" className="m-0 text-[11px] text-[var(--nl-text-muted)]">{whip}</p>}
    </Notice>
  )
}

/**
 * The WHIP key field (write-only) and, when a key is stored for this manager
 * origin, the checkbox that removes it on save. Shown in `direct` mode (under
 * Advanced) and in `osc` mode (studio#419).
 */
function WhipKeyField({ form, patchForm, whipKeyStored }: {
  form: IntercomConnectionForm
  patchForm: (next: Partial<IntercomConnectionForm>) => void
  whipKeyStored: boolean
}) {
  return (
    <div className="flex flex-col gap-2">
      <NlTextField
        id="intercom-whip-key"
        label="WHIP key"
        type="password"
        value={form.whipKey}
        onChange={(e) => patchForm({ whipKey: e.target.value, clearWhipKey: false })}
        autoComplete="new-password"
        placeholder={whipKeyStored ? 'WHIP key set (leave empty to keep it)' : 'optional'}
        hint={WHIP_KEY_HELP_TEXT}
      />
      {whipKeyStored && (
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={form.clearWhipKey}
            disabled={form.whipKey !== ''}
            onChange={(e) => patchForm({ clearWhipKey: e.target.checked })}
          />
          Remove the stored WHIP key on save
        </label>
      )}
    </div>
  )
}

export function NlIntercomTab({ isPhone }: { isPhone: boolean }) {
  const {
    status, isLoading, loadError, loadStatus,
    form, patchForm, mode, apiKeyStored, whipKeyStored,
    saving, saveError, untrusted, handleSave,
    testing, testResult, testError, handleTest,
    confirmClear, setConfirmClear, clearError, setClearError, handleClear,
  } = useIntercomConnectionForm()

  return (
    <div className="flex flex-col gap-3 max-w-2xl min-w-0">
      <div className="flex flex-wrap items-center gap-3">
        <p className="m-0 mr-auto text-[13px] text-[var(--nl-text-muted)]">{INTERCOM_DESCRIPTION}</p>
        {isLoading && <span className="nl-mono text-[11px] text-[var(--nl-text-muted)]">refreshing…</span>}
      </div>

      {loadError && (
        <Notice tone="warning" role="alert">
          <div className="flex items-center gap-3">
            <span data-testid="intercom-load-error" className="mr-auto">Could not load the intercom connection: {loadError}</span>
            <NlButton size="sm" onClick={() => void loadStatus()}>Retry</NlButton>
          </div>
        </Notice>
      )}

      {status && (
        <NlPanel title="Connection in use" className="gap-2">
          <ConnectionStatus status={status} />
        </NlPanel>
      )}

      {!isPhone && (
        <NlPanel title="Manager" className="gap-3">
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => { e.preventDefault(); void handleSave() }}
            aria-label="Intercom connection"
          >
            <NlTextField
              id="intercom-url"
              label="Manager URL"
              value={form.url}
              onChange={(e) => patchForm({ url: e.target.value })}
              placeholder="https://<tenant>.eyevinn-intercom-manager.auto.prod.osaas.io"
              autoComplete="off"
            />

            {mode === 'direct' ? (
              <>
                <NlTextField
                  id="intercom-api-key"
                  label="Manager API key"
                  type="password"
                  value={form.apiKey}
                  onChange={(e) => patchForm({ apiKey: e.target.value })}
                  autoComplete="new-password"
                  placeholder={apiKeyStored ? 'API key set (leave empty to keep it)' : ''}
                  hint={apiKeyStored ? 'API key set. Type a new one only to replace it.' : 'This manager needs an API key.'}
                />
                <details className="rounded-[var(--nl-radius-control)] bg-[var(--nl-button)] px-3 py-2">
                  <summary className="text-xs text-[var(--nl-text-muted)] cursor-pointer">Advanced</summary>
                  <div className="mt-2">
                    <WhipKeyField form={form} patchForm={patchForm} whipKeyStored={whipKeyStored} />
                  </div>
                </details>
              </>
            ) : mode === 'osc' ? (
              <>
                <Fact label="API key">
                  <span data-testid="intercom-key-note" className="text-[13px]">{INTERCOM_NO_KEY_TEXT}</span>
                </Fact>
                <WhipKeyField form={form} patchForm={patchForm} whipKeyStored={whipKeyStored} />
              </>
            ) : (
              <Fact label="Key">
                <span data-testid="intercom-key-note" className="text-[13px]">{INTERCOM_KEY_UNKNOWN_TEXT}</span>
              </Fact>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <NlButton onClick={() => void handleTest()} disabled={testing}>
                {testing ? 'Testing…' : 'Test connection'}
              </NlButton>
              <NlButton type="submit" variant="primary" disabled={saving}>
                {saving ? 'Saving…' : 'Save'}
              </NlButton>
              {status?.source === 'stored' && (
                <NlButton variant="ghost" className="ml-auto" onClick={() => { setClearError(null); setConfirmClear(true) }}>
                  Remove
                </NlButton>
              )}
            </div>
            <Hint testId="intercom-test-scope">{INTERCOM_TEST_SCOPE_TEXT}</Hint>

            {saveError && <ErrorText testId="intercom-save-error">{saveError}</ErrorText>}
            {testError && <ErrorText testId="intercom-test-error">{testError}</ErrorText>}
            {untrusted && (
              <Hint>Studio cannot change this. The server administrator must add the manager host to TRUSTED_INTERCOM_HOSTS.</Hint>
            )}
            {testResult && <TestResult result={testResult} />}
          </form>
        </NlPanel>
      )}

      {confirmClear && (
        <NlDeleteDialog
          name="the stored intercom connection"
          message="The environment configuration applies again if there is one; otherwise guest talkback is off."
          error={clearError}
          onCancel={() => setConfirmClear(false)}
          onDelete={() => { void handleClear() }}
        />
      )}
    </div>
  )
}
