// @vitest-environment jsdom
/**
 * Component tests for the Setup TAMS tab (studio#271, OL-81 ticket 5).
 *
 * `fetch` is stubbed with a small router that mimics open-live's
 * `/api/v1/tams-connections` routes (PR #650, spec `tams-capture.md` §3.1):
 * the SAT exchange answers 503 (no token, as in local dev), and list / create /
 * patch / delete / test answer with whatever the test configures. The real API
 * client, store and panel run unchanged.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ApiTamsConnection, TamsConnectionTestResult } from '@/lib/api'
import { useTamsConnectionsStore } from '@/store/tamsConnections.store'
import { useProductionsStore } from '@/store/productions.store'
import { TamsPanel } from './TamsPanel'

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

interface Reply {
  status: number
  body?: unknown
}

interface Call {
  method: string
  path: string
  body: unknown
}

let listed: ApiTamsConnection[] = []
let deleteReply: Reply = { status: 204 }
let testReply: Reply = { status: 200, body: {} }
let patchReply: Reply | null = null
let listFails = false
let createReply: Reply | null = null
const calls: Call[] = []

function json(status: number, body: unknown): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(String(input))
  const method = (init?.method ?? 'GET').toUpperCase()
  const path = url.pathname
  if (path === '/api/v1/auth/token') return json(503, { error: 'No PAT configured' })
  const body: unknown = init?.body ? JSON.parse(String(init.body)) : undefined
  calls.push({ method, path, body })
  if (path === '/api/v1/tams-connections' && method === 'GET') {
    return listFails ? json(503, { error: 'Database unavailable', statusCode: 503 }) : json(200, { connections: listed })
  }
  if (path === '/api/v1/tams-connections' && method === 'POST') {
    if (createReply) return json(createReply.status, createReply.body)
    const b = body as { name: string; gatewayUrl: string; authMode?: 'osc' | 'static'; token?: string }
    const created = makeConnection({
      id: 'tamsconn-new',
      name: b.name,
      gatewayUrl: b.gatewayUrl,
      authMode: b.authMode ?? (b.gatewayUrl.includes('osaas.io') ? 'osc' : 'static'),
      modeOverridden: b.authMode !== undefined,
      tokenSet: b.token !== undefined,
    })
    listed = [...listed, created]
    return json(201, created)
  }
  const test = path.match(/^\/api\/v1\/tams-connections\/([^/]+)\/test$/)
  if (test && method === 'POST') return json(testReply.status, testReply.body)
  const one = path.match(/^\/api\/v1\/tams-connections\/([^/]+)$/)
  if (one && method === 'PATCH') {
    if (patchReply) return json(patchReply.status, patchReply.body)
    const id = decodeURIComponent(one[1]!)
    const patch = body as { token?: string | null; name?: string }
    listed = listed.map((c) => (c.id === id
      ? { ...c, ...(patch.name ? { name: patch.name } : {}), ...(patch.token !== undefined ? { tokenSet: patch.token !== null } : {}) }
      : c))
    return json(200, listed.find((c) => c.id === id))
  }
  if (one && method === 'DELETE') return json(deleteReply.status, deleteReply.body)
  return json(404, { error: `Unhandled ${method} ${path}` })
})

beforeEach(() => {
  listed = [makeConnection()]
  deleteReply = { status: 204 }
  testReply = { status: 200, body: {} }
  patchReply = null
  listFails = false
  createReply = null
  calls.length = 0
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  useTamsConnectionsStore.setState({ connections: [], isLoading: false, loadError: null, loaded: false })
  useProductionsStore.setState({ productions: [] })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function rowOf(name: string): HTMLElement {
  const row = screen.getAllByTestId('tams-connection-row').find((r) => within(r).queryByText(name))
  if (!row) throw new Error(`no row for ${name}`)
  return row
}

function callsTo(method: string, path: string): Call[] {
  return calls.filter((c) => c.method === method && c.path === path)
}

describe('TamsPanel list', () => {
  it('lists connections with mode and token state, never a token', async () => {
    listed = [
      makeConnection(),
      makeConnection({ id: 'tamsconn-2', name: 'OSC store', gatewayUrl: OSC_URL, authMode: 'osc', oscServiceId: 'eyevinn-tams-gateway', tokenSet: false }),
    ]
    render(<TamsPanel />)
    await screen.findByText('Venue store')
    const venue = rowOf('Venue store')
    expect(venue.textContent).toContain('Static token · detected')
    expect(venue.textContent).toContain('Token set')
    const osc = rowOf('OSC store')
    expect(osc.textContent).toContain('OSC service token')
    expect(osc.textContent).toContain('service eyevinn-tams-gateway')
  })

  it('shows a list failure with Retry', async () => {
    listFails = true
    render(<TamsPanel />)
    expect(await screen.findByText(/Could not load TAMS connections: Database unavailable/)).toBeTruthy()
  })
})

describe('TamsPanel create', () => {
  it('notes the mode detected from the URL and sends no authMode on auto', async () => {
    listed = []
    render(<TamsPanel />)
    await screen.findByText(/No TAMS gateways/)
    fireEvent.click(screen.getByText('+ New Connection'))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'OSC store' } })
    fireEvent.change(screen.getByLabelText('Gateway URL'), { target: { value: OSC_URL } })
    expect(screen.getByTestId('tams-mode-note').textContent).toBe('Detected from URL: OSC service token (OSC host)')
    // osc: no token field; the service id sits under Advanced.
    expect(screen.queryByLabelText('Token')).toBeNull()
    const serviceId = screen.getByLabelText('OSC service id')
    expect(serviceId.closest('details')?.querySelector('summary')?.textContent).toBe('Advanced')

    fireEvent.click(screen.getByText('Save'))
    await waitFor(() => expect(callsTo('POST', '/api/v1/tams-connections')).toHaveLength(1))
    expect(callsTo('POST', '/api/v1/tams-connections')[0]!.body).toEqual({ name: 'OSC store', gatewayUrl: OSC_URL })
    await waitFor(() => expect(screen.queryByText('New TAMS Gateway')).toBeNull())
    expect(rowOf('OSC store')).toBeTruthy()
  })

  it('sends a typed token for a static gateway', async () => {
    listed = []
    render(<TamsPanel />)
    await screen.findByText(/No TAMS gateways/)
    fireEvent.click(screen.getByText('+ New Connection'))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Venue' } })
    fireEvent.change(screen.getByLabelText('Gateway URL'), { target: { value: VENUE_URL } })
    expect(screen.getByTestId('tams-mode-note').textContent).toBe('Detected from URL: Static token')
    fireEvent.change(screen.getByLabelText('Token'), { target: { value: 's3cret' } })
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() => expect(callsTo('POST', '/api/v1/tams-connections')).toHaveLength(1))
    expect(callsTo('POST', '/api/v1/tams-connections')[0]!.body).toEqual({ name: 'Venue', gatewayUrl: VENUE_URL, token: 's3cret' })
  })

  it('keeps the dialog open and explains a TRUSTED_TAMS_HOSTS refusal', async () => {
    listed = []
    createReply = { status: 400, body: { error: 'gatewayUrl host is not in TRUSTED_TAMS_HOSTS', statusCode: 400 } }
    render(<TamsPanel />)
    await screen.findByText(/No TAMS gateways/)
    fireEvent.click(screen.getByText('+ New Connection'))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Lab' } })
    fireEvent.change(screen.getByLabelText('Gateway URL'), { target: { value: 'http://10.0.0.5:8000' } })
    fireEvent.click(screen.getByText('Save'))
    expect(await screen.findByText('gatewayUrl host is not in TRUSTED_TAMS_HOSTS')).toBeTruthy()
    expect(screen.getByText(/must add the gateway host to TRUSTED_TAMS_HOSTS/)).toBeTruthy()
    expect(screen.getByText('New TAMS Gateway')).toBeTruthy()
  })
})

describe('TamsPanel edit', () => {
  it('shows the token-set state and leaves the token out of an untouched save', async () => {
    render(<TamsPanel />)
    await screen.findByText('Venue store')
    fireEvent.click(within(rowOf('Venue store')).getByText('Edit'))
    const token = screen.getByLabelText('Token') as HTMLInputElement
    expect(token.value).toBe('')
    expect(token.placeholder).toBe('Token set (leave empty to keep it)')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Venue store 2' } })
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() => expect(callsTo('PATCH', '/api/v1/tams-connections/tamsconn-1')).toHaveLength(1))
    expect(callsTo('PATCH', '/api/v1/tams-connections/tamsconn-1')[0]!.body).toEqual({ name: 'Venue store 2' })
  })

  it('clears the stored token with token: null', async () => {
    render(<TamsPanel />)
    await screen.findByText('Venue store')
    fireEvent.click(within(rowOf('Venue store')).getByText('Edit'))
    fireEvent.click(screen.getByLabelText('Remove the stored token'))
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() => expect(callsTo('PATCH', '/api/v1/tams-connections/tamsconn-1')).toHaveLength(1))
    expect(callsTo('PATCH', '/api/v1/tams-connections/tamsconn-1')[0]!.body).toEqual({ token: null })
    await waitFor(() => expect(rowOf('Venue store').textContent).toContain('No token'))
  })

  it('warns that changing the host drops the stored token', async () => {
    render(<TamsPanel />)
    await screen.findByText('Venue store')
    fireEvent.click(within(rowOf('Venue store')).getByText('Edit'))
    fireEvent.change(screen.getByLabelText('Gateway URL'), { target: { value: 'https://other.example.com' } })
    expect(screen.getByText(/stored token is not sent to a new host/)).toBeTruthy()
  })

  it('says when the change applies from the next activation', async () => {
    patchReply = { status: 200, body: { ...makeConnection({ name: 'Renamed' }), appliesFrom: 'next-activation' } }
    render(<TamsPanel />)
    await screen.findByText('Venue store')
    fireEvent.click(within(rowOf('Venue store')).getByText('Edit'))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Renamed' } })
    fireEvent.click(screen.getByText('Save'))
    expect(await screen.findByText(/applies from its next activation/)).toBeTruthy()
  })
})

describe('TamsPanel delete', () => {
  it('lists the productions using the connection on a 409', async () => {
    useProductionsStore.setState({
      productions: [{ id: 'prod-a', name: 'Evening news', status: 'inactive', sources: [], graphicAssignments: [], outputAssignments: [] }],
    })
    deleteReply = {
      status: 409,
      body: { error: 'TAMS connection is used by 2 production(s) and cannot be deleted', statusCode: 409, productionIds: ['prod-a', 'prod-b'] },
    }
    render(<TamsPanel />)
    await screen.findByText('Venue store')
    fireEvent.click(within(rowOf('Venue store')).getByText('Delete'))
    fireEvent.click(within(screen.getByText(/This cannot be undone/).closest('div')!.parentElement!).getAllByText('Delete').at(-1)!)
    expect(await screen.findByText('TAMS connection is used by 2 production(s) and cannot be deleted')).toBeTruthy()
    const list = screen.getByTestId('tams-in-use')
    expect(Array.from(list.querySelectorAll('li')).map((li) => li.textContent)).toEqual(['Evening news', 'prod-b'])
    expect(rowOf('Venue store')).toBeTruthy()
  })

  it('removes the row on 204', async () => {
    render(<TamsPanel />)
    await screen.findByText('Venue store')
    fireEvent.click(within(rowOf('Venue store')).getByText('Delete'))
    fireEvent.click(within(screen.getByText(/This cannot be undone/).closest('div')!.parentElement!).getAllByText('Delete').at(-1)!)
    await waitFor(() => expect(screen.queryAllByTestId('tams-connection-row')).toHaveLength(0))
  })
})

describe('TamsPanel test', () => {
  it('shows the failing stage and error', async () => {
    const result: TamsConnectionTestResult = { ok: false, stage: 'auth', error: 'The TAMS gateway rejected the token (HTTP 401)' }
    testReply = { status: 200, body: result }
    render(<TamsPanel />)
    await screen.findByText('Venue store')
    fireEvent.click(within(rowOf('Venue store')).getByText('Test'))
    const box = await screen.findByTestId('tams-test-result')
    expect(box.textContent).toContain('Failed at stage: Authentication')
    expect(box.textContent).toContain('The TAMS gateway rejected the token (HTTP 401)')
  })

  it('shows latency and event-stream mechanisms on success', async () => {
    testReply = { status: 200, body: { ok: true, stage: 'done', latencyMs: 84, gateway: { eventStreamMechanisms: ['webhooks'] } } }
    render(<TamsPanel />)
    await screen.findByText('Venue store')
    fireEvent.click(within(rowOf('Venue store')).getByText('Test'))
    const box = await screen.findByTestId('tams-test-result')
    expect(box.textContent).toContain('Connected in 84 ms')
    expect(box.textContent).toContain('webhooks')
  })
})
