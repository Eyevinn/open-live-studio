import { inputCls, labelCls } from '@/components/ui/SrtDirectionFields'
import type { ApiTamsStorageConnection, TamsConnectionTestResult } from '@/lib/api'
import {
  DEFAULT_TAMS_OSC_SERVICE_ID,
  TAMS_AUTH_MODE_LABELS,
  TAMS_TEST_STAGE_LABELS,
  detectTamsAuthMode,
  effectiveTamsAuthMode,
  tamsTestSummary,
  tokenDroppedByUrlChange,
  type TamsAuthModeChoice,
  type TamsConnectionForm,
} from '@/lib/tamsConnection'

const MODE_CHOICES: TamsAuthModeChoice[] = ['auto', 'osc', 'static']

function modeChoiceLabel(choice: TamsAuthModeChoice): string {
  return choice === 'auto' ? 'Detect from URL' : TAMS_AUTH_MODE_LABELS[choice]
}

/** Subtitle of a TAMS row in the Storage list: URL plus service id or token state. */
export function tamsRowDetail(c: ApiTamsStorageConnection): string {
  const auth = c.authMode === 'osc'
    ? `${TAMS_AUTH_MODE_LABELS.osc}${c.modeOverridden ? '' : ' (detected)'} · service ${c.oscServiceId ?? DEFAULT_TAMS_OSC_SERVICE_ID}`
    : `${TAMS_AUTH_MODE_LABELS.static}${c.modeOverridden ? '' : ' (detected)'} · ${c.tokenSet ? 'Token set' : 'No token'}`
  return `${c.gatewayUrl} · ${auth}`
}

/** Result of `POST /storage-connections/:id/test` on a TAMS connection: stage, latency or error. */
export function TamsTestResultView({ result }: { result: TamsConnectionTestResult }) {
  const tone = result.ok ? 'border-emerald-700 text-emerald-300' : 'border-red-700 text-red-300'
  return (
    <div data-testid="tams-test-result" className={`flex flex-col gap-2 rounded border p-3 ${tone}`}>
      <p className="text-sm">{tamsTestSummary(result)}</p>
      <div className="flex items-center justify-between text-xs">
        <span className="text-[--color-text-muted]">Stage</span>
        <span>{TAMS_TEST_STAGE_LABELS[result.stage]}</span>
      </div>
      {result.ok ? (
        <>
          <div className="flex items-center justify-between text-xs">
            <span className="text-[--color-text-muted]">Latency</span>
            <span>{result.latencyMs} ms</span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-[--color-text-muted]">Event streams</span>
            <span>{result.gateway.eventStreamMechanisms.join(', ') || 'none'}</span>
          </div>
        </>
      ) : (
        <p className="text-xs">{result.error}</p>
      )}
      <p className="text-xs text-[--color-text-muted]">Checked from open-live</p>
    </div>
  )
}

interface Props {
  form: TamsConnectionForm
  /** The stored connection when editing, else null. */
  editing: ApiTamsStorageConnection | null
  onChange: (next: Partial<TamsConnectionForm>) => void
}

/**
 * The TAMS gateway form of the Storage tab (OL-83 §8.1): name, gateway URL,
 * auth mode ("detected from URL" when not overridden), OSC service id under
 * Advanced (`osc` only) and a write-only token (`static` only) with "Clear
 * token". The token lives only in the dialog's state while typed.
 */
export function TamsStorageFields({ form, editing, onChange }: Props) {
  const detected = detectTamsAuthMode(form.gatewayUrl)
  const mode = effectiveTamsAuthMode(form)
  return (
    <>
      <div>
        <label className={labelCls} htmlFor="tams-name">Name</label>
        <input id="tams-name" type="text" value={form.name} onChange={(e) => onChange({ name: e.target.value })} placeholder="OSC replay store" className={inputCls} />
      </div>
      <div>
        <label className={labelCls} htmlFor="tams-url">Gateway URL</label>
        <input
          id="tams-url"
          type="text"
          value={form.gatewayUrl}
          onChange={(e) => onChange({ gatewayUrl: e.target.value })}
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
                onClick={() => onChange({ authMode: choice })}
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
            onChange={(e) => onChange({ token: e.target.value, ...(e.target.value ? { clearToken: false } : {}) })}
            autoComplete="new-password"
            placeholder={editing?.tokenSet && !form.clearToken ? 'Token set (leave empty to keep it)' : 'Optional bearer token'}
            className={inputCls}
          />
          {editing?.tokenSet && (
            <div className="flex items-center gap-2 mt-1">
              <p className="text-xs text-[--color-text-muted] flex-1">
                {form.clearToken ? 'The stored token will be removed on Save.' : 'Token set. Type a new one only to replace it.'}
              </p>
              <button
                type="button"
                className="text-xs underline text-[--color-text-muted] hover:text-orange-500 disabled:opacity-40"
                disabled={!!form.token}
                onClick={() => onChange({ clearToken: !form.clearToken })}
              >
                {form.clearToken ? 'Keep token' : 'Clear token'}
              </button>
            </div>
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
              onChange={(e) => onChange({ oscServiceId: e.target.value })}
              placeholder={DEFAULT_TAMS_OSC_SERVICE_ID}
              className={inputCls}
            />
            <p className="text-xs text-[--color-text-muted] mt-1">Leave empty for {DEFAULT_TAMS_OSC_SERVICE_ID}.</p>
          </div>
        </details>
      )}
    </>
  )
}
