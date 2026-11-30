// ─── TAMS connection form helpers (studio#271, OL-81 ticket 5) ───────────────
// Pure helpers behind the Setup TAMS tab, kept out of the component so the
// auth-mode handling and the write-only token are unit-testable. Contract:
// open-live `src/routes/tams-connections.ts` (PR #650), spec
// `docs/specs/tams-capture.md` §3.1 / §8.1.
//
// The token is NEVER read back from the API (only `tokenSet` is), never logged
// and never toasted; these helpers only put it in a request body when the
// operator typed one and the effective mode is `static`.
//
// "Detected from URL": with no explicit mode the backend infers it from the
// gateway host (`osaas.io` or a subdomain → `osc`, else `static`).
// `detectTamsAuthMode` mirrors that rule only to show the operator which mode
// the backend will pick; the backend stays the authority (Studio never sends
// the detected mode as an explicit one).
import type {
  ApiTamsConnection,
  TamsAuthMode,
  TamsConnectionCreateInput,
  TamsConnectionPatchInput,
  TamsConnectionTestResult,
  TamsTestStage,
} from '@/lib/api'
import { ApiError } from '@/lib/api'

/** OSC service id of the Eyevinn TAMS Gateway, the backend default for `osc`. */
export const DEFAULT_TAMS_OSC_SERVICE_ID = 'eyevinn-tams-gateway'

const OSC_SERVICE_ID_RE = /^[a-z0-9-]{1,64}$/

/** The form's mode choice: `auto` = let the backend detect it from the URL. */
export type TamsAuthModeChoice = 'auto' | TamsAuthMode

export const TAMS_AUTH_MODE_LABELS: Record<TamsAuthMode, string> = {
  osc: 'OSC service token',
  static: 'Static token',
}

export interface TamsConnectionForm {
  name: string
  gatewayUrl: string
  authMode: TamsAuthModeChoice
  /** `osc` only (Advanced). Empty = the backend default. */
  oscServiceId: string
  /** Write-only. Never prefilled; only sent in `static` mode when typed. */
  token: string
  /** `static` only: clear the stored token on save (`token: null`). */
  clearToken: boolean
}

export const emptyTamsConnectionForm: TamsConnectionForm = {
  name: '',
  gatewayUrl: '',
  authMode: 'auto',
  oscServiceId: '',
  token: '',
  clearToken: false,
}

/**
 * Seeds the edit form from a stored connection. The token is always empty. A
 * detected mode stays `auto`; an explicitly set one is shown as such (the
 * backend has no way to go back to detection once a mode was set).
 */
export function formFromTamsConnection(c: ApiTamsConnection): TamsConnectionForm {
  return {
    name: c.name,
    gatewayUrl: c.gatewayUrl,
    authMode: c.modeOverridden ? c.authMode : 'auto',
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

/** The mode the backend detects for `url`, or null when the URL does not parse yet. */
export function detectTamsAuthMode(url: string): TamsAuthMode | null {
  const u = parseHttpUrl(url)
  if (!u) return null
  return isOscHost(u.hostname) ? 'osc' : 'static'
}

/** The mode a save will use: the explicit choice, else the detected one (null = unknown yet). */
export function effectiveTamsAuthMode(form: TamsConnectionForm): TamsAuthMode | null {
  return form.authMode === 'auto' ? detectTamsAuthMode(form.gatewayUrl) : form.authMode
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
export function tokenDroppedByUrlChange(form: TamsConnectionForm, original: ApiTamsConnection | null): boolean {
  if (!original?.tokenSet || form.token || form.clearToken) return false
  if (effectiveTamsAuthMode(form) !== 'static') return false
  const next = originOf(form.gatewayUrl)
  return next !== null && next !== originOf(original.gatewayUrl)
}

/** Validates the form for Save. Returns an error string or null. */
export function validateTamsConnectionForm(form: TamsConnectionForm): string | null {
  const name = form.name.trim()
  if (!name) return 'Name is required'
  if (name.length > 100) return 'Name must be at most 100 characters'
  if (!form.gatewayUrl.trim()) return 'Gateway URL is required'
  const u = parseHttpUrl(form.gatewayUrl)
  if (!u) return 'Gateway URL must be a valid http(s) URL'
  if (u.search || u.hash || form.gatewayUrl.includes('?') || form.gatewayUrl.includes('#')) {
    return 'Gateway URL must not contain a query string or fragment'
  }
  const mode = effectiveTamsAuthMode(form)
  if (mode === 'osc') {
    const id = form.oscServiceId.trim()
    if (id && !OSC_SERVICE_ID_RE.test(id)) return 'OSC service id may only contain a-z, 0-9 and "-" (at most 64)'
  }
  if (mode === 'static' && form.token.length > 4096) return 'Token must be at most 4096 characters'
  return null
}

/** Builds the `POST` body. Mode-specific fields are only sent for that mode. */
export function buildTamsCreateInput(form: TamsConnectionForm): TamsConnectionCreateInput {
  const body: TamsConnectionCreateInput = { name: form.name.trim(), gatewayUrl: form.gatewayUrl.trim() }
  if (form.authMode !== 'auto') body.authMode = form.authMode
  const mode = effectiveTamsAuthMode(form)
  const serviceId = form.oscServiceId.trim()
  if (mode === 'osc' && serviceId) body.oscServiceId = serviceId
  if (mode === 'static' && form.token) body.token = form.token
  return body
}

/**
 * Builds the `PATCH` body with only what changed. The token is included only
 * when typed (or `null` when the operator asked to clear it), and only in
 * `static` mode; otherwise it is absent and the backend keeps it.
 */
export function buildTamsPatchInput(form: TamsConnectionForm, original: ApiTamsConnection): TamsConnectionPatchInput {
  const patch: TamsConnectionPatchInput = {}
  const name = form.name.trim()
  if (name !== original.name) patch.name = name
  if (normalizeGatewayUrl(form.gatewayUrl) !== original.gatewayUrl) patch.gatewayUrl = form.gatewayUrl.trim()
  // An explicit choice is sent when it differs from what is stored, or when
  // the stored mode was only detected (choosing it pins it).
  if (form.authMode !== 'auto' && (form.authMode !== original.authMode || !original.modeOverridden)) {
    patch.authMode = form.authMode
  }
  const mode = effectiveTamsAuthMode(form)
  if (mode === 'osc') {
    const serviceId = form.oscServiceId.trim()
    if (serviceId && serviceId !== (original.oscServiceId ?? '')) patch.oscServiceId = serviceId
  }
  if (mode === 'static') {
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

/** Production ids from a `DELETE` 409 (connection still in use), else null. */
export function productionIdsInUse(err: unknown): string[] | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null
  const ids = (err.body as { productionIds?: unknown } | undefined)?.productionIds
  if (!Array.isArray(ids)) return null
  return ids.filter((id): id is string => typeof id === 'string')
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
