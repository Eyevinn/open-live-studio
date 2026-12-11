// ─── TAMS gateway storage connection form helpers (OL-83, studio#276; OL-85) ─
// Pure helpers behind the TAMS form of the Setup Storage tab, kept out of the
// component so the URL rule and the write-only token are unit-testable.
// Contract: open-live `src/routes/storage-connections.ts` (`kind: 'tams'`),
// spec `docs/specs/tams-storage-output.md` §3.1 / §8.1.
//
// The token is NEVER read back from the API (only `tokenSet` is), never logged
// and never toasted; these helpers only put it in a request body when the
// operator typed one for a self-hosted gateway.
//
// OL-85: the form has no authentication choice and never sends `authMode`.
// The URL decides it on the backend (open-live `validateTamsTarget`): any
// `osaas.io` host is a Liivo gateway and must be an https instance host of the
// service id (`isOscServiceHost`), anything else is self-hosted with an
// optional bearer token. `classifyTamsGatewayUrl` applies the same rule so the
// form never promises a save the backend refuses.
import type {
  ApiTamsStorageConnection,
  TamsConnectionTestResult,
  TamsStorageCreateInput,
  TamsStoragePatchInput,
  TamsTestStage,
} from '@/lib/api'
import { ApiError } from '@/lib/api'

/** Liivo (OSC) service id of the Eyevinn TAMS Gateway, the backend default. */
export const DEFAULT_TAMS_OSC_SERVICE_ID = 'eyevinn-tams-gateway'

const OSC_SERVICE_ID_RE = /^[a-z0-9-]{1,64}$/

export interface TamsConnectionForm {
  name: string
  gatewayUrl: string
  /** Liivo gateways only (Advanced). Empty = the backend default. */
  oscServiceId: string
  /** Write-only. Never prefilled; only sent for a self-hosted gateway when typed. */
  token: string
  /** Self-hosted only: clear the stored token on save (`token: null`). */
  clearToken: boolean
}

export const emptyTamsConnectionForm: TamsConnectionForm = {
  name: '',
  gatewayUrl: '',
  oscServiceId: '',
  token: '',
  clearToken: false,
}

/**
 * Seeds the edit form from a stored connection. The token is always empty. A
 * stored auth mode (explicit or detected) is not part of the form: the URL
 * decides it (OL-85).
 */
export function formFromTamsConnection(c: ApiTamsStorageConnection): TamsConnectionForm {
  return {
    name: c.name,
    gatewayUrl: c.gatewayUrl,
    oscServiceId: c.oscServiceId ?? '',
    token: '',
    clearToken: false,
  }
}

/** Parsed http(s) URL, or null. */
function parseHttpUrl(raw: string): URL | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const u = new URL(trimmed)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u : null
  } catch {
    return null
  }
}

/** True for `osaas.io` or a subdomain (open-live `isOscHost`). */
export function isOscHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  return host === 'osaas.io' || host.endsWith('.osaas.io')
}

/**
 * True when `hostname` is an instance host of the Liivo (OSC) service
 * `serviceId`: `<tenant>-<name>.<serviceId>.<…>.osaas.io` with at least one
 * label between `<serviceId>` and `osaas.io`. Must stay identical to open-live
 * `isOscServiceHost` (`src/lib/tams-connection.ts`).
 */
export function isOscServiceHost(hostname: string, serviceId: string): boolean {
  if (!OSC_SERVICE_ID_RE.test(serviceId)) return false
  const host = hostname.toLowerCase().replace(/\.$/, '')
  const labels = host.split('.')
  // tenant-instance, serviceId, ≥1 region label, osaas, io
  if (labels.length < 5) return false
  if (labels.some((l) => l === '')) return false
  if (labels[labels.length - 2] !== 'osaas' || labels[labels.length - 1] !== 'io') return false
  if (!/^[a-z0-9]+-[a-z0-9-]+$/.test(labels[0]!)) return false
  return labels[1] === serviceId
}

/** The service id a save will use: the typed one, else the backend default. */
export function effectiveTamsServiceId(form: Pick<TamsConnectionForm, 'oscServiceId'>): string {
  return form.oscServiceId.trim() || DEFAULT_TAMS_OSC_SERVICE_ID
}

/**
 * What the gateway URL means (OL-85):
 * - `none`: no valid http(s) URL yet;
 * - `liivo`: an https instance host of the service id (open-live mints the token);
 * - `liivo-invalid`: an `osaas.io` host that is not one, which the backend refuses;
 * - `self-hosted`: any other host (optional bearer token).
 */
export type TamsGatewayKind = 'none' | 'liivo' | 'liivo-invalid' | 'self-hosted'

export function classifyTamsGatewayUrl(url: string, serviceId: string = DEFAULT_TAMS_OSC_SERVICE_ID): TamsGatewayKind {
  const u = parseHttpUrl(url)
  if (!u) return 'none'
  if (!isOscHost(u.hostname)) return 'self-hosted'
  return u.protocol === 'https:' && isOscServiceHost(u.hostname, serviceId) ? 'liivo' : 'liivo-invalid'
}

/** The kind of the form's gateway URL, using its effective service id. */
export function tamsFormGatewayKind(form: TamsConnectionForm): TamsGatewayKind {
  return classifyTamsGatewayUrl(form.gatewayUrl, effectiveTamsServiceId(form))
}

/** The error line for a `liivo-invalid` URL. */
export function tamsLiivoAddressError(form: TamsConnectionForm): string {
  const u = parseHttpUrl(form.gatewayUrl)
  if (u && u.protocol !== 'https:') return 'Liivo gateways are only reachable over https. Use an https:// URL.'
  return `This Liivo address is not a ${effectiveTamsServiceId(form)} instance. Check the URL, or the service id under Advanced.`
}

/** True when Save must stay disabled: the URL is a Liivo address the backend would refuse. */
export function tamsSaveBlocked(form: TamsConnectionForm): boolean {
  return tamsFormGatewayKind(form) === 'liivo-invalid'
}

/** Canonical gateway URL for comparison (trailing slashes dropped), mirroring the backend. */
export function normalizeGatewayUrl(raw: string): string {
  const u = parseHttpUrl(raw)
  if (!u) return raw.trim()
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}`
}

function originOf(raw: string): string | null {
  return parseHttpUrl(raw)?.origin ?? null
}

/**
 * True when saving would silently drop the stored token: the backend keeps a
 * static token only while the gateway origin is unchanged, so a token is never
 * sent to a host the operator did not re-enter it for.
 */
export function tokenDroppedByUrlChange(form: TamsConnectionForm, original: ApiTamsStorageConnection | null): boolean {
  if (!original?.tokenSet || form.token || form.clearToken) return false
  if (tamsFormGatewayKind(form) !== 'self-hosted') return false
  const next = originOf(form.gatewayUrl)
  return next !== null && next !== originOf(original.gatewayUrl)
}

/** Validates the form for Save. Returns an error string or null. */
export function validateTamsConnectionForm(form: TamsConnectionForm): string | null {
  const name = form.name.trim()
  if (!name) return 'Name is required'
  if (name.length > 256) return 'Name must be at most 256 characters'
  if (!form.gatewayUrl.trim()) return 'Gateway URL is required'
  const u = parseHttpUrl(form.gatewayUrl)
  if (!u) return 'Gateway URL must be a valid http(s) URL'
  if (u.search || u.hash || form.gatewayUrl.includes('?') || form.gatewayUrl.includes('#')) {
    return 'Gateway URL must not contain a query string or fragment'
  }
  const kind = tamsFormGatewayKind(form)
  if (kind === 'liivo' || kind === 'liivo-invalid') {
    const id = form.oscServiceId.trim()
    if (id && !OSC_SERVICE_ID_RE.test(id)) return 'Service id may only contain a-z, 0-9 and "-" (at most 64)'
  }
  if (kind === 'liivo-invalid') return tamsLiivoAddressError(form)
  if (kind === 'self-hosted' && form.token.length > 4096) return 'Token must be at most 4096 characters'
  return null
}

/**
 * Builds the `POST` body. Never sends `authMode` (the backend infers it from
 * the URL); the service id is only sent for a Liivo gateway, the token only for
 * a self-hosted one.
 */
export function buildTamsCreateInput(form: TamsConnectionForm): TamsStorageCreateInput {
  const body: TamsStorageCreateInput = { kind: 'tams', name: form.name.trim(), gatewayUrl: form.gatewayUrl.trim() }
  const kind = tamsFormGatewayKind(form)
  const serviceId = form.oscServiceId.trim()
  if (kind === 'liivo' && serviceId) body.oscServiceId = serviceId
  if (kind === 'self-hosted' && form.token) body.token = form.token
  return body
}

/**
 * Builds the `PATCH` body with only what changed. Never sends `authMode`. The
 * token is included only when typed (or `null` when the operator asked to
 * clear it), and only for a self-hosted gateway; otherwise it is absent and
 * the backend keeps it.
 */
export function buildTamsPatchInput(form: TamsConnectionForm, original: ApiTamsStorageConnection): TamsStoragePatchInput {
  const patch: TamsStoragePatchInput = {}
  const name = form.name.trim()
  if (name !== original.name) patch.name = name
  if (normalizeGatewayUrl(form.gatewayUrl) !== original.gatewayUrl) patch.gatewayUrl = form.gatewayUrl.trim()
  const kind = tamsFormGatewayKind(form)
  if (kind === 'liivo' || kind === 'liivo-invalid') {
    // The backend validates a PATCH against `body.oscServiceId ?? <stored id>`,
    // while this form treats an empty field as the default. So send the
    // effective id whenever it differs from the stored one, including a
    // cleared field over a custom stored id (sent as the default explicitly).
    // A static connection stores no id, which the backend reads as the default.
    // (`liivo-invalid` keeps Save blocked; the body still states the id the
    // client validated against, so both sides always check the same id.)
    const serviceId = effectiveTamsServiceId(form)
    const stored = original.authMode === 'osc' ? (original.oscServiceId ?? DEFAULT_TAMS_OSC_SERVICE_ID) : DEFAULT_TAMS_OSC_SERVICE_ID
    if (serviceId !== stored) patch.oscServiceId = serviceId
  }
  if (kind === 'self-hosted') {
    if (form.token) patch.token = form.token
    else if (form.clearToken && original.tokenSet) patch.token = null
  }
  return patch
}

/** True when the backend rejected the URL by the TRUSTED_TAMS_HOSTS gate. */
export function isUntrustedTamsHostError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 400 && /TRUSTED_TAMS_HOSTS/.test(err.message)
}

/**
 * Readable inline message for a failed save. A zod validation 400 has
 * `issues` whose paths and messages are appended (zod issues carry no input
 * values, so the token cannot leak through them).
 */
export function tamsErrorMessage(err: unknown, fallback: string): string {
  if (!(err instanceof ApiError)) return fallback
  const issues = (err.body as { issues?: { path?: (string | number)[]; message?: string }[] } | undefined)?.issues
  if (Array.isArray(issues) && issues.length > 0) {
    const detail = issues
      .map((i) => `${(i.path ?? []).join('.') || 'body'}: ${i.message ?? 'invalid'}`)
      .join('; ')
    return `${err.message}: ${detail}`
  }
  return err.message
}

export const TAMS_TEST_STAGE_LABELS: Record<TamsTestStage | 'done', string> = {
  credential: 'Credential',
  connect: 'Connect',
  auth: 'Authentication',
  response: 'Gateway response',
  done: 'Done',
}

/** One-line summary of a test result. */
export function tamsTestSummary(r: TamsConnectionTestResult): string {
  if (r.ok) return `Connected in ${r.latencyMs} ms`
  return `Failed at stage: ${TAMS_TEST_STAGE_LABELS[r.stage]}`
}
