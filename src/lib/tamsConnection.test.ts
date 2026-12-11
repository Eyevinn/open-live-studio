import { describe, expect, it, vi } from 'vitest'

// api.ts reads `window._env_` and the SAT auth on import; stub both so the real
// ApiError class can be loaded in the node test environment.
vi.mock('./base.js', () => ({ BASE: 'http://test' }))
vi.mock('./sat.js', () => ({ authenticateWithOpenLive: vi.fn(), getApiToken: vi.fn() }))

import { ApiError, type ApiTamsStorageConnection } from './api'
import {
  buildTamsCreateInput,
  buildTamsPatchInput,
  classifyTamsGatewayUrl,
  DEFAULT_TAMS_OSC_SERVICE_ID,
  emptyTamsConnectionForm,
  formFromTamsConnection,
  isOscServiceHost,
  isUntrustedTamsHostError,
  normalizeGatewayUrl,
  tamsErrorMessage,
  tamsSaveBlocked,
  tamsTestSummary,
  tokenDroppedByUrlChange,
  validateTamsConnectionForm,
  type TamsConnectionForm,
} from './tamsConnection'

const OSC_URL = 'https://acme-replay.eyevinn-tams-gateway.auto.prod.osaas.io'
const VENUE_URL = 'https://tams.venue.example.com'

function makeConnection(overrides: Partial<ApiTamsStorageConnection> = {}): ApiTamsStorageConnection {
  return {
    id: 'stconn-tams-1',
    kind: 'tams',
    name: 'Venue store',
    gatewayUrl: VENUE_URL,
    authMode: 'static',
    modeOverridden: false,
    tokenSet: true,
    createdAt: '2026-11-30T00:00:00.000Z',
    updatedAt: '2026-11-30T00:00:00.000Z',
    ...overrides,
  }
}

function form(overrides: Partial<TamsConnectionForm> = {}): TamsConnectionForm {
  return { ...emptyTamsConnectionForm, name: 'Store', gatewayUrl: VENUE_URL, ...overrides }
}

// Copied from open-live `src/__tests__/tams-connection.test.ts`
// ("isOscServiceHost / inferTamsAuthMode") so the client rule cannot drift
// from the backend's. Keep both tables in step.
const OSC_HOST = 'acme-replay.eyevinn-tams-gateway.auto.prod.osaas.io'
const OSC_HOST_SE = 'olivedev-openreplaytams.eyevinn-tams-gateway.auto.prod-se.osaas.io'

describe('isOscServiceHost (table from open-live tams-connection.test.ts)', () => {
  it('matches <tenant>-<name>.<serviceId>.auto.prod.osaas.io', () => {
    expect(isOscServiceHost(OSC_HOST, DEFAULT_TAMS_OSC_SERVICE_ID)).toBe(true)
    expect(isOscServiceHost(OSC_HOST.toUpperCase(), DEFAULT_TAMS_OSC_SERVICE_ID)).toBe(true)
    expect(isOscServiceHost(OSC_HOST, 'eyevinn-other')).toBe(false)
    expect(isOscServiceHost('acme.eyevinn-tams-gateway.auto.prod.osaas.io', DEFAULT_TAMS_OSC_SERVICE_ID)).toBe(false)
    expect(isOscServiceHost('a.b-c.eyevinn-tams-gateway.auto.prod.osaas.io', DEFAULT_TAMS_OSC_SERVICE_ID)).toBe(false)
    expect(isOscServiceHost('eyevinn-tams-gateway.auto.prod.osaas.io', DEFAULT_TAMS_OSC_SERVICE_ID)).toBe(false)
    expect(isOscServiceHost('acme-x.eyevinn-tams-gateway.auto.prod.osaas.io.evil.com', DEFAULT_TAMS_OSC_SERVICE_ID)).toBe(false)
  })

  it('accepts any OSC region (Strom service_id_of_host rule)', () => {
    expect(isOscServiceHost('acme-tams.eyevinn-tams-gateway.auto.prod-se.osaas.io', DEFAULT_TAMS_OSC_SERVICE_ID)).toBe(true)
    expect(isOscServiceHost(OSC_HOST_SE, DEFAULT_TAMS_OSC_SERVICE_ID)).toBe(true)
    expect(isOscServiceHost(`${OSC_HOST_SE}.`, DEFAULT_TAMS_OSC_SERVICE_ID)).toBe(true)
    expect(isOscServiceHost(OSC_HOST, DEFAULT_TAMS_OSC_SERVICE_ID)).toBe(true)
  })

  it('refuses malformed or foreign hosts in any region', () => {
    const id = DEFAULT_TAMS_OSC_SERVICE_ID
    // wrong service label
    expect(isOscServiceHost('acme-tams.eyevinn-other.auto.prod-se.osaas.io', id)).toBe(false)
    // service id only as a suffix / prefix of another label
    expect(isOscServiceHost('acme-tams.x-eyevinn-tams-gateway.auto.prod-se.osaas.io', id)).toBe(false)
    expect(isOscServiceHost('acme-tams.eyevinn-tams-gateway-x.auto.prod-se.osaas.io', id)).toBe(false)
    // missing tenant-instance label
    expect(isOscServiceHost('eyevinn-tams-gateway.auto.prod-se.osaas.io', id)).toBe(false)
    expect(isOscServiceHost('acme.eyevinn-tams-gateway.auto.prod-se.osaas.io', id)).toBe(false)
    // empty labels
    expect(isOscServiceHost('a-b.eyevinn-tams-gateway..osaas.io', id)).toBe(false)
    expect(isOscServiceHost('a-b.eyevinn-tams-gateway.auto..prod-se.osaas.io', id)).toBe(false)
    expect(isOscServiceHost('.a-b.eyevinn-tams-gateway.auto.prod-se.osaas.io', id)).toBe(false)
    // nothing between the service label and osaas.io
    expect(isOscServiceHost('a-b.eyevinn-tams-gateway.osaas.io', id)).toBe(false)
    expect(isOscServiceHost('eyevinn-tams-gateway.osaas.io', id)).toBe(false)
    // non-osaas host
    expect(isOscServiceHost('a-b.eyevinn-tams-gateway.auto.prod-se.example.com', id)).toBe(false)
    expect(isOscServiceHost('a-b.eyevinn-tams-gateway.auto.prod-se.osaas.io.evil.com', id)).toBe(false)
    expect(isOscServiceHost('a-b.eyevinn-tams-gateway.auto.prod-se.notosaas.io', id)).toBe(false)
  })

  it('refuses a malformed service id', () => {
    expect(isOscServiceHost('acme-x.bad_id.auto.prod.osaas.io', 'bad_id')).toBe(false)
    expect(isOscServiceHost(OSC_HOST, '')).toBe(false)
  })
})

describe('classifyTamsGatewayUrl', () => {
  it.each([
    ['', DEFAULT_TAMS_OSC_SERVICE_ID, 'none'],
    ['tams.example', DEFAULT_TAMS_OSC_SERVICE_ID, 'none'],
    ['ftp://tams.example', DEFAULT_TAMS_OSC_SERVICE_ID, 'none'],
    [OSC_URL, DEFAULT_TAMS_OSC_SERVICE_ID, 'liivo'],
    [`https://${OSC_HOST_SE}/`, DEFAULT_TAMS_OSC_SERVICE_ID, 'liivo'],
    [VENUE_URL, DEFAULT_TAMS_OSC_SERVICE_ID, 'self-hosted'],
    ['http://tams.local:8080', DEFAULT_TAMS_OSC_SERVICE_ID, 'self-hosted'],
    ['https://notosaas.io', DEFAULT_TAMS_OSC_SERVICE_ID, 'self-hosted'],
    ['https://osaas.io.example.com', DEFAULT_TAMS_OSC_SERVICE_ID, 'self-hosted'],
    // Any osaas.io host the backend would refuse (AC2).
    ['https://foo.osaas.io', DEFAULT_TAMS_OSC_SERVICE_ID, 'liivo-invalid'],
    ['https://osaas.io', DEFAULT_TAMS_OSC_SERVICE_ID, 'liivo-invalid'],
    ['https://foo.eyevinn-tams-gateway.auto.prod.osaas.io', DEFAULT_TAMS_OSC_SERVICE_ID, 'liivo-invalid'],
    ['https://acme-x.eyevinn-other.auto.prod.osaas.io', DEFAULT_TAMS_OSC_SERVICE_ID, 'liivo-invalid'],
    ['https://acme-x.eyevinn-other.auto.prod.osaas.io', 'eyevinn-other', 'liivo'],
    [OSC_URL.replace('https:', 'http:'), DEFAULT_TAMS_OSC_SERVICE_ID, 'liivo-invalid'],
  ] as const)('%s (service %s) is %s', (url, serviceId, kind) => {
    expect(classifyTamsGatewayUrl(url, serviceId)).toBe(kind)
  })

  it('uses the form service id, defaulting when empty, and blocks Save only for liivo-invalid', () => {
    const other = 'https://acme-x.eyevinn-other.auto.prod.osaas.io'
    expect(tamsSaveBlocked(form({ gatewayUrl: other }))).toBe(true)
    expect(tamsSaveBlocked(form({ gatewayUrl: other, oscServiceId: ' eyevinn-other ' }))).toBe(false)
    expect(tamsSaveBlocked(form({ gatewayUrl: OSC_URL }))).toBe(false)
    expect(tamsSaveBlocked(form({ gatewayUrl: VENUE_URL }))).toBe(false)
    expect(tamsSaveBlocked(form({ gatewayUrl: '' }))).toBe(false)
  })
})

describe('formFromTamsConnection', () => {
  it('never prefills the token and carries no auth mode, explicit or not', () => {
    const f = formFromTamsConnection(makeConnection())
    expect(f.token).toBe('')
    expect(f).not.toHaveProperty('authMode')
    expect(formFromTamsConnection(makeConnection({ modeOverridden: true }))).toEqual(f)
  })
})

describe('validateTamsConnectionForm', () => {
  it('requires a name and a valid http(s) URL without query or fragment', () => {
    expect(validateTamsConnectionForm(form({ name: ' ' }))).toBe('Name is required')
    expect(validateTamsConnectionForm(form({ gatewayUrl: '' }))).toBe('Gateway URL is required')
    expect(validateTamsConnectionForm(form({ gatewayUrl: 'not a url' }))).toMatch(/valid http\(s\) URL/)
    expect(validateTamsConnectionForm(form({ gatewayUrl: `${VENUE_URL}?x=1` }))).toMatch(/query string/)
    expect(validateTamsConnectionForm(form())).toBeNull()
  })

  it('checks the service id format for Liivo hosts only', () => {
    expect(validateTamsConnectionForm(form({ gatewayUrl: OSC_URL, oscServiceId: 'Bad_Id' }))).toMatch(/Service id/)
    expect(validateTamsConnectionForm(form({ oscServiceId: 'Bad_Id' }))).toBeNull()
  })

  it('refuses a Liivo address that is not a gateway instance, with the error line', () => {
    expect(validateTamsConnectionForm(form({ gatewayUrl: 'https://foo.osaas.io' }))).toBe(
      'This Liivo address is not a eyevinn-tams-gateway instance. Check the URL, or the service id under Advanced.',
    )
    expect(validateTamsConnectionForm(form({ gatewayUrl: OSC_URL, oscServiceId: 'my-gateway' }))).toMatch(/not a my-gateway instance/)
    expect(validateTamsConnectionForm(form({ gatewayUrl: OSC_URL.replace('https:', 'http:') }))).toMatch(/https/)
    expect(validateTamsConnectionForm(form({ gatewayUrl: OSC_URL }))).toBeNull()
  })
})

describe('buildTamsCreateInput', () => {
  it('never sends authMode, for either kind', () => {
    expect(buildTamsCreateInput(form({ gatewayUrl: OSC_URL }))).toEqual({ kind: 'tams', name: 'Store', gatewayUrl: OSC_URL })
    expect(buildTamsCreateInput(form())).toEqual({ kind: 'tams', name: 'Store', gatewayUrl: VENUE_URL })
  })

  it('sends the token only in static mode', () => {
    expect(buildTamsCreateInput(form({ token: 'secret' }))).toEqual({ kind: 'tams', name: 'Store', gatewayUrl: VENUE_URL, token: 'secret' })
    expect(buildTamsCreateInput(form({ gatewayUrl: OSC_URL, token: 'secret' }))).not.toHaveProperty('token')
  })

  it('sends the service id only for a Liivo gateway and when set', () => {
    const myGw = 'https://acme-replay.my-gw.auto.prod.osaas.io'
    expect(buildTamsCreateInput(form({ gatewayUrl: myGw, oscServiceId: ' my-gw ' }))).toEqual({
      kind: 'tams',
      name: 'Store',
      gatewayUrl: myGw,
      oscServiceId: 'my-gw',
    })
    expect(buildTamsCreateInput(form({ oscServiceId: 'my-gw' }))).not.toHaveProperty('oscServiceId')
  })
})

describe('buildTamsPatchInput', () => {
  it('is empty for an untouched form (the stored token is kept)', () => {
    const c = makeConnection()
    expect(buildTamsPatchInput(formFromTamsConnection(c), c)).toEqual({})
  })

  it('ignores a trailing slash the backend would strip anyway', () => {
    const c = makeConnection()
    expect(buildTamsPatchInput({ ...formFromTamsConnection(c), gatewayUrl: `${VENUE_URL}/` }, c)).toEqual({})
  })

  it('sends a typed token, or null when asked to clear it', () => {
    const c = makeConnection()
    expect(buildTamsPatchInput({ ...formFromTamsConnection(c), token: 'new' }, c)).toEqual({ token: 'new' })
    expect(buildTamsPatchInput({ ...formFromTamsConnection(c), clearToken: true }, c)).toEqual({ token: null })
  })

  it('never sends a token in osc mode', () => {
    const c = makeConnection({ gatewayUrl: OSC_URL, authMode: 'osc', oscServiceId: 'eyevinn-tams-gateway', tokenSet: false })
    expect(buildTamsPatchInput({ ...formFromTamsConnection(c), token: 'x', clearToken: true }, c)).toEqual({})
  })

  it('never sends authMode, also for a connection saved with an explicit mode switching kind', () => {
    const pinned = makeConnection({ modeOverridden: true })
    expect(buildTamsPatchInput(formFromTamsConnection(pinned), pinned)).toEqual({})
    expect(buildTamsPatchInput({ ...formFromTamsConnection(pinned), gatewayUrl: OSC_URL }, pinned)).toEqual({ gatewayUrl: OSC_URL })
    const pinnedOsc = makeConnection({ gatewayUrl: OSC_URL, authMode: 'osc', modeOverridden: true, oscServiceId: 'eyevinn-tams-gateway', tokenSet: false })
    expect(buildTamsPatchInput({ ...formFromTamsConnection(pinnedOsc), gatewayUrl: VENUE_URL, token: 't' }, pinnedOsc)).toEqual({
      gatewayUrl: VENUE_URL,
      token: 't',
    })
  })

  it('sends a changed service id', () => {
    const otherUrl = 'https://acme-replay.other-gw.auto.prod.osaas.io'
    const c = makeConnection({ gatewayUrl: OSC_URL, authMode: 'osc', oscServiceId: 'eyevinn-tams-gateway', tokenSet: false })
    expect(buildTamsPatchInput({ ...formFromTamsConnection(c), gatewayUrl: otherUrl, oscServiceId: 'other-gw' }, c)).toEqual({
      gatewayUrl: otherUrl,
      oscServiceId: 'other-gw',
    })
  })

  describe('a cleared service id over a custom stored one (matches the backend PATCH)', () => {
    const customUrl = 'https://acme-replay.my-tams.auto.prod.osaas.io'
    const custom = makeConnection({ gatewayUrl: customUrl, authMode: 'osc', oscServiceId: 'my-tams', tokenSet: false })

    it('URL unchanged: sends the default id explicitly, and the form blocks Save as the backend would refuse it', () => {
      const f = { ...formFromTamsConnection(custom), oscServiceId: '' }
      expect(buildTamsPatchInput(f, custom)).toEqual({ oscServiceId: DEFAULT_TAMS_OSC_SERVICE_ID })
      expect(tamsSaveBlocked(f)).toBe(true)
    })

    it('URL changed to a default-service host: sends the default id with it, so the backend validates the same id', () => {
      const f = { ...formFromTamsConnection(custom), gatewayUrl: OSC_URL, oscServiceId: '' }
      expect(tamsSaveBlocked(f)).toBe(false)
      expect(buildTamsPatchInput(f, custom)).toEqual({ gatewayUrl: OSC_URL, oscServiceId: DEFAULT_TAMS_OSC_SERVICE_ID })
    })

    it('sends no id when the field is cleared over a stored default id', () => {
      const c = makeConnection({ gatewayUrl: OSC_URL, authMode: 'osc', oscServiceId: DEFAULT_TAMS_OSC_SERVICE_ID, tokenSet: false })
      expect(buildTamsPatchInput({ ...formFromTamsConnection(c), oscServiceId: '' }, c)).toEqual({})
    })
  })
})

describe('tokenDroppedByUrlChange', () => {
  it('warns when the gateway origin changes and no new token is typed', () => {
    const c = makeConnection()
    const f = { ...formFromTamsConnection(c), gatewayUrl: 'https://other.example.com' }
    expect(tokenDroppedByUrlChange(f, c)).toBe(true)
    expect(tokenDroppedByUrlChange({ ...f, token: 'again' }, c)).toBe(false)
    expect(tokenDroppedByUrlChange({ ...formFromTamsConnection(c), gatewayUrl: `${VENUE_URL}/v2` }, c)).toBe(false)
    expect(tokenDroppedByUrlChange(f, null)).toBe(false)
  })
})

describe('errors', () => {
  it('recognises the TRUSTED_TAMS_HOSTS gate and appends zod issues', () => {
    expect(isUntrustedTamsHostError(new ApiError('host not in TRUSTED_TAMS_HOSTS', 400))).toBe(true)
    const zod = new ApiError('Validation error', 400, { issues: [{ path: ['name'], message: 'Too long' }] })
    expect(tamsErrorMessage(zod, 'fallback')).toBe('Validation error: name: Too long')
    expect(tamsErrorMessage(new Error('boom'), 'fallback')).toBe('fallback')
  })
})

describe('tamsTestSummary / normalizeGatewayUrl', () => {
  it('summarises success and the failing stage', () => {
    expect(tamsTestSummary({ ok: true, stage: 'done', latencyMs: 84, gateway: { eventStreamMechanisms: [] } })).toBe('Connected in 84 ms')
    expect(tamsTestSummary({ ok: false, stage: 'auth', error: 'rejected' })).toBe('Failed at stage: Authentication')
  })

  it('drops trailing slashes', () => {
    expect(normalizeGatewayUrl('https://a.example.com/x//')).toBe('https://a.example.com/x')
  })
})
