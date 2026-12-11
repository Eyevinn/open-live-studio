import { useState } from 'react'
import { inputCls, labelCls } from '@/components/ui/SrtDirectionFields'
import type { ApiTamsStorageConnection, TamsConnectionTestResult } from '@/lib/api'
import {
  DEFAULT_TAMS_OSC_SERVICE_ID,
  TAMS_TEST_STAGE_LABELS,
  tamsFormGatewayKind,
  tamsLiivoAddressError,
  tamsTestSummary,
  tokenDroppedByUrlChange,
  type TamsConnectionForm,
} from '@/lib/tamsConnection'

/** Subtitle of a TAMS row in the Storage list: URL plus service id or token state. */
export function tamsRowDetail(c: ApiTamsStorageConnection): string {
  const auth = c.authMode === 'osc'
    ? `service ${c.oscServiceId ?? DEFAULT_TAMS_OSC_SERVICE_ID}`
    : c.tokenSet ? 'Token set' : 'No token'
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
 * The TAMS gateway form of the Storage tab (OL-83 §8.1, OL-85): name, gateway
 * URL and one line under it saying what the URL means. There is no
 * authentication choice: a Liivo gateway instance gets its token from
 * open-live (service id under Advanced), any other host is self-hosted with a
 * write-only token and "Clear token". A Liivo address that is not a gateway
 * instance shows an error line (Save is disabled by the panel). The token
 * lives only in the dialog's state while typed.
 */
export function TamsStorageFields({ form, editing, onChange }: Props) {
  const kind = tamsFormGatewayKind(form)
  const isLiivo = kind === 'liivo' || kind === 'liivo-invalid'
  // Forced open while the address is wrong; stays open once shown (onToggle).
  const [advancedOpen, setAdvancedOpen] = useState(false)
  return (
    <>
      <div>
        <label className={labelCls} htmlFor="tams-name">Name</label>
        <input id="tams-name" type="text" value={form.name} onChange={(e) => onChange({ name: e.target.value })} placeholder="Liivo replay store" className={inputCls} />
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
        {kind === 'liivo' && (
          <p data-testid="tams-url-line" className="text-xs text-[--color-text-muted] mt-1">
            Liivo gateway: Open Live uses this instance&apos;s Liivo access token. No token is stored here.
          </p>
        )}
        {kind === 'liivo-invalid' && (
          <p data-testid="tams-url-line" role="alert" className="text-xs text-red-400 mt-1">
            {tamsLiivoAddressError(form)}
          </p>
        )}
        {kind === 'self-hosted' && (
          <p data-testid="tams-url-line" className="text-xs text-[--color-text-muted] mt-1">
            Self-hosted gateway: add a bearer token if it needs one.
          </p>
        )}
      </div>

      {kind === 'self-hosted' && (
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

      {isLiivo && (
        <details
          data-testid="tams-advanced"
          open={advancedOpen || kind === 'liivo-invalid'}
          onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}
          className="rounded border border-[--color-border] px-3 py-2"
        >
          <summary className="text-xs text-[--color-text-muted] cursor-pointer">Advanced</summary>
          <div className="mt-2">
            <label className={labelCls} htmlFor="tams-osc-service">Service id</label>
            <input
              id="tams-osc-service"
              type="text"
              value={form.oscServiceId}
              onChange={(e) => onChange({ oscServiceId: e.target.value })}
              placeholder={DEFAULT_TAMS_OSC_SERVICE_ID}
              className={inputCls}
            />
            <p className="text-xs text-[--color-text-muted] mt-1">Liivo service of the gateway. Leave empty for {DEFAULT_TAMS_OSC_SERVICE_ID}.</p>
          </div>
        </details>
      )}
    </>
  )
}
