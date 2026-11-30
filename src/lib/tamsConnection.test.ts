import { describe, expect, it, vi } from 'vitest'

// api.ts reads `window._env_` and the SAT auth on import; stub both so the real
// ApiError class can be loaded in the node test environment.
vi.mock('./base.js', () => ({ BASE: 'http://test' }))
vi.mock('./sat.js', () => ({ authenticateWithOpenLive: vi.fn(), getApiToken: vi.fn() }))

import { ApiError, type ApiTamsConnection } from './api'
import {
  buildTamsCreateInput,
  buildTamsPatchInput,
  detectTamsAuthMode,
  effectiveTamsAuthMode,
  emptyTamsConnectionForm,
  formFromTamsConnection,
  isUntrustedTamsHostError,
  normalizeGatewayUrl,
  productionIdsInUse,
  tamsErrorMessage,
  tamsTestSummary,
  tokenDroppedByUrlChange,
  validateTamsConnectionForm,
  type TamsConnectionForm,
} from './tamsConnection'

const OSC_URL = 'https://acme-replay.eyevinn-tams-gateway.auto.prod.osaas.io'
const VENUE_URL = 'https://tams.venue.example.com'

function makeConnection(overrides: Partial<ApiTamsConnection> = {}): ApiTamsConnection {
  return {
    id: 'tamsconn-1',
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

describe('detectTamsAuthMode', () => {
  it('detects osc for osaas.io hosts and static otherwise, like the backend', () => {
    expect(detectTamsAuthMode(OSC_URL)).toBe('osc')
    expect(detectTamsAuthMode('https://osaas.io')).toBe('osc')
    expect(detectTamsAuthMode(VENUE_URL)).toBe('static')
    expect(detectTamsAuthMode('https://notosaas.io')).toBe('static')
  })

  it('is null until the URL parses as http(s)', () => {
    expect(detectTamsAuthMode('')).toBeNull()
    expect(detectTamsAuthMode('tams.example')).toBeNull()
    expect(detectTamsAuthMode('ftp://tams.example')).toBeNull()
  })

  it('an explicit choice wins over detection', () => {
    expect(effectiveTamsAuthMode(form({ gatewayUrl: OSC_URL }))).toBe('osc')
    expect(effectiveTamsAuthMode(form({ gatewayUrl: OSC_URL, authMode: 'static' }))).toBe('static')
  })
})

describe('formFromTamsConnection', () => {
  it('never prefills the token and keeps a detected mode on auto', () => {
    const f = formFromTamsConnection(makeConnection())
    expect(f.token).toBe('')
    expect(f.authMode).toBe('auto')
  })

  it('shows an explicitly set mode as such', () => {
    expect(formFromTamsConnection(makeConnection({ modeOverridden: true })).authMode).toBe('static')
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

  it('checks the OSC service id format in osc mode only', () => {
    expect(validateTamsConnectionForm(form({ gatewayUrl: OSC_URL, oscServiceId: 'Bad_Id' }))).toMatch(/OSC service id/)
    expect(validateTamsConnectionForm(form({ gatewayUrl: OSC_URL, oscServiceId: 'my-gateway' }))).toBeNull()
  })
})

describe('buildTamsCreateInput', () => {
  it('omits authMode on auto so the backend detects it', () => {
    expect(buildTamsCreateInput(form({ gatewayUrl: OSC_URL }))).toEqual({ name: 'Store', gatewayUrl: OSC_URL })
  })

  it('sends the token only in static mode', () => {
    expect(buildTamsCreateInput(form({ token: 'secret' }))).toEqual({ name: 'Store', gatewayUrl: VENUE_URL, token: 'secret' })
    expect(buildTamsCreateInput(form({ gatewayUrl: OSC_URL, token: 'secret' }))).not.toHaveProperty('token')
  })

  it('sends the OSC service id only in osc mode and when set', () => {
    expect(buildTamsCreateInput(form({ gatewayUrl: OSC_URL, authMode: 'osc', oscServiceId: ' my-gw ' }))).toEqual({
      name: 'Store',
      gatewayUrl: OSC_URL,
      authMode: 'osc',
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

  it('sends an explicit mode when it pins a detected one or changes it', () => {
    const detected = makeConnection()
    expect(buildTamsPatchInput({ ...formFromTamsConnection(detected), authMode: 'static' }, detected)).toEqual({ authMode: 'static' })
    const pinned = makeConnection({ modeOverridden: true })
    expect(buildTamsPatchInput(formFromTamsConnection(pinned), pinned)).toEqual({})
  })

  it('sends a changed OSC service id', () => {
    const c = makeConnection({ gatewayUrl: OSC_URL, authMode: 'osc', oscServiceId: 'eyevinn-tams-gateway', tokenSet: false })
    expect(buildTamsPatchInput({ ...formFromTamsConnection(c), oscServiceId: 'other-gw' }, c)).toEqual({ oscServiceId: 'other-gw' })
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
  it('reads the production ids of a delete 409', () => {
    const err = new ApiError('TAMS connection is used by 2 production(s) and cannot be deleted', 409, {
      error: 'TAMS connection is used by 2 production(s) and cannot be deleted',
      statusCode: 409,
      productionIds: ['prod-a', 'prod-b'],
    })
    expect(productionIdsInUse(err)).toEqual(['prod-a', 'prod-b'])
    expect(productionIdsInUse(new ApiError('Database unavailable', 503, {}))).toBeNull()
    expect(productionIdsInUse(new Error('x'))).toBeNull()
  })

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
