// @vitest-environment jsdom
/**
 * The new-look Graphics, Storage, Recordings, Gateways and Intercom tabs
 * (OL-117c, open-live-studio#348): every Classic field and action, "Used in"
 * for graphics, side panels that keep the list visible and work with the
 * keyboard, Test connection on unsaved intercom values with a clear result
 * for a working address, a wrong address and a wrong key, secrets shown and
 * sent no more than in Classic, and read-only below 768 px (ADR-001).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import {
  ApiError,
  intercomConnectionApi,
  storageConnectionsApi,
  type ApiGateway,
  type ApiGraphic,
  type ApiIntercomConnectionStatus,
  type ApiRecording,
  type ApiS3StorageConnection,
  type ApiStorageConnection,
  type ApiTamsStorageConnection,
  type IntercomConnectionTestInput,
  type IntercomConnectionTestResult,
} from '@/lib/api'
import {
  INTERCOM_KEY_UNKNOWN_TEXT,
  INTERCOM_NO_KEY_TEXT,
  INTERCOM_TEST_SCOPE_TEXT,
  WHIP_KEY_HELP_TEXT,
  WHIP_KEY_NOT_VERIFIABLE_TEXT,
} from '@/lib/intercomConnection'
import { DELETE_WARNING } from '@/lib/recordings'
import { useGatewaysStore } from '@/store/gateways.store'
import { useGraphicsStore } from '@/store/graphics.store'
import { useIntercomConnectionStore } from '@/store/intercomConnection.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useRecordingsStore } from '@/store/recordings.store'
import { useSourcesStore, type Source } from '@/store/sources.store'
import { useStorageStore } from '@/store/storage.store'
import { NlGatewaysTab } from './NlGatewaysTab'
import { GRAPHIC_URL_ERROR, NlGraphicsTab } from './NlGraphicsTab'
import { NlIntercomTab } from './NlIntercomTab'
import { NlRecordingsTab } from './NlRecordingsTab'
import { NlStorageTab } from './NlStorageTab'

const TS = '2026-12-29T10:00:00.000Z'

function production(id: string, name: string, parts: Partial<Production> = {}): Production {
  return { id, name, status: 'inactive', sources: [], graphicAssignments: [], outputAssignments: [], ...parts } as Production
}

function withGraphics(id: string, name: string, graphicIds: string[], status: Production['status'] = 'inactive'): Production {
  return production(id, name, { status, graphicAssignments: graphicIds.map((graphicId, i) => ({ graphicId, dskInput: `dsk_in_${i}` })) as Production['graphicAssignments'] })
}

function rowOf(name: string): HTMLElement {
  return screen.getByText(name, { selector: 'td span' }).closest('tr') as HTMLElement
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

// ─── Graphics ────────────────────────────────────────────────────────────────

describe('Graphics tab (OL-117c)', () => {
  const graphic = (id: string, name: string, url = `https://gfx.example.com/${id}`): ApiGraphic => ({ id, name, url, createdAt: TS, updatedAt: TS })
  const GRAPHICS = [graphic('g-lower', 'Lower third'), graphic('g-logo', 'Logo'), graphic('g-spare', 'Spare')]
  const addGraphic = vi.fn<(body: { name: string; url: string }) => Promise<void>>()
  const updateGraphic = vi.fn<(id: string, body: { name?: string; url?: string }) => Promise<void>>()
  const removeGraphic = vi.fn<(id: string) => Promise<void>>()

  function setup({ productions = [] as Production[], phone = false } = {}) {
    useGraphicsStore.setState({ graphics: GRAPHICS, isLoading: false, lastFetchedAt: Date.now(), fetchAll: vi.fn(async () => {}), addGraphic, updateGraphic, removeGraphic })
    useProductionsStore.setState({ productions, fetchAll: vi.fn(async () => {}) })
    return render(<NlGraphicsTab isPhone={phone} />)
  }

  beforeEach(() => {
    addGraphic.mockReset().mockResolvedValue(undefined)
    updateGraphic.mockReset().mockResolvedValue(undefined)
    removeGraphic.mockReset().mockResolvedValue(undefined)
  })

  it('shows "Used in" for a graphic in no, one and two productions', () => {
    setup({ productions: [withGraphics('p1', 'Morning Show', ['g-lower', 'g-logo']), withGraphics('p2', 'Evening News', ['g-lower'])] })
    expect(within(rowOf('Lower third')).getByTestId('used-in').textContent).toBe('Evening News and Morning Show')
    expect(within(rowOf('Logo')).getByTestId('used-in').textContent).toBe('Morning Show')
    expect(within(rowOf('Spare')).getByTestId('used-in').textContent).toBe('Not used')
  })

  it('creates a graphic in the side panel, with Classic\'s address check, and the list stays visible', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'New graphic' }))
    const panel = screen.getByRole('dialog', { name: 'New graphic' })
    expect(screen.getByRole('table', { name: 'Graphics' })).toBeTruthy()
    expect(document.activeElement).toBe(within(panel).getByLabelText('Name'))
    fireEvent.change(within(panel).getByLabelText('Name'), { target: { value: ' Score bug ' } })
    fireEvent.change(within(panel).getByLabelText('URL'), { target: { value: 'data:image/svg+xml,<svg/>' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }))
    expect(within(panel).getByRole('alert').textContent).toBe(GRAPHIC_URL_ERROR)
    expect(addGraphic).not.toHaveBeenCalled()
    fireEvent.change(within(panel).getByLabelText('URL'), { target: { value: 'https://gfx.example.com/score' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(addGraphic).toHaveBeenCalledWith({ name: 'Score bug', url: 'https://gfx.example.com/score' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('edits a graphic, and Escape closes the panel and gives focus back to Edit', async () => {
    setup()
    const edit = within(rowOf('Logo')).getByRole('button', { name: 'Edit Logo' })
    edit.focus()
    fireEvent.click(edit)
    const panel = screen.getByRole('dialog', { name: 'Edit Logo' })
    expect((within(panel).getByLabelText('URL') as HTMLInputElement).value).toBe('https://gfx.example.com/g-logo')
    fireEvent.change(within(panel).getByLabelText('Name'), { target: { value: 'Big logo' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(updateGraphic).toHaveBeenCalledWith('g-logo', { name: 'Big logo', url: 'https://gfx.example.com/g-logo' }))

    fireEvent.click(within(rowOf('Spare')).getByRole('button', { name: 'Edit Spare' }))
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Edit Spare' }), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(within(rowOf('Spare')).getByRole('button', { name: 'Edit Spare' }))
  })

  it('locks Edit and Delete for a graphic in a live production, as Classic does', () => {
    setup({ productions: [withGraphics('p1', 'Evening News', ['g-lower'], 'active')] })
    const row = rowOf('Lower third')
    expect((within(row).getByRole('button', { name: 'Edit Lower third' }) as HTMLButtonElement).disabled).toBe(true)
    expect((within(row).getByRole('button', { name: 'Delete Lower third' }) as HTMLButtonElement).disabled).toBe(true)
    expect(within(row).getByTestId('graphic-status').textContent).toBe('Live')
    expect(within(rowOf('Logo')).getByTestId('graphic-status').textContent).toBe('Not live')
  })

  it('names the productions that use a graphic before deleting it', async () => {
    setup({ productions: [withGraphics('p1', 'Morning Show', ['g-logo'])] })
    fireEvent.click(within(rowOf('Logo')).getByRole('button', { name: 'Delete Logo' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete Logo?' })
    expect(dialog.textContent).toContain('It is used in Morning Show. That production will lose this graphic.')
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(removeGraphic).toHaveBeenCalledWith('g-logo'))
  })

  it('is read-only below 768 px', () => {
    setup({ phone: true })
    expect(screen.queryByRole('button', { name: 'New graphic' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Edit / })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Delete / })).toBeNull()
    expect(screen.getByText('Lower third')).toBeTruthy()
  })
})

// ─── Storage ─────────────────────────────────────────────────────────────────

describe('Storage tab (OL-117c)', () => {
  const S3: ApiS3StorageConnection = {
    id: 'st-s3', name: 'Venue MinIO', endpoint: 'minio.example.com', region: 'us-east-1', useSsl: true,
    defaultBucket: 'recordings', role: 'both', accessKey: 'AK', secretKeySet: true, createdAt: null, updatedAt: null,
  }
  const DEFAULT: ApiS3StorageConnection = { ...S3, id: 'default', name: 'Instance storage', isDefault: true }
  const TAMS: ApiTamsStorageConnection = {
    id: 'st-tams', kind: 'tams', name: 'Replay store', gatewayUrl: 'https://tams.example.com', authMode: 'static', tokenSet: true,
    createdAt: null, updatedAt: null,
  } as ApiTamsStorageConnection
  const updateConnection = vi.fn<(id: string, body: object) => Promise<ApiStorageConnection>>()
  const addConnection = vi.fn<(body: object) => Promise<ApiStorageConnection>>()
  const removeConnection = vi.fn<(id: string) => Promise<void>>()

  function setup({ phone = false } = {}) {
    useStorageStore.setState({
      connections: [DEFAULT, S3, TAMS], isLoading: false, loadError: null, loaded: true, lastFetchedAt: Date.now(),
      fetchAll: vi.fn(async () => {}), updateConnection, addConnection, removeConnection,
    })
    return render(<NlStorageTab isPhone={phone} />)
  }

  beforeEach(() => {
    vi.spyOn(storageConnectionsApi, 'capacity').mockResolvedValue({
      status: 'available', totalBytes: 1e12, freeBytes: 678e9, scope: 'server', referenceBitrateKbps: 10000, estimatedMinutes: 9040, checkedAt: TS,
    })
    updateConnection.mockReset().mockResolvedValue(S3)
    addConnection.mockReset().mockResolvedValue({ ...S3, id: 'st-new' })
    removeConnection.mockReset().mockResolvedValue(undefined)
  })

  it('lists S3 and TAMS storage with their free space; the instance default is read-only', async () => {
    setup()
    await waitFor(() => expect(within(rowOf('Venue MinIO')).getByTestId('storage-capacity').textContent).toMatch(/^Free: 678 GB of 1 TB/))
    expect(within(rowOf('Replay store')).getByTestId('storage-kind').textContent).toBe('TAMS gateway')
    expect(within(rowOf('Replay store')).queryByTestId('storage-capacity')).toBeNull()
    const def = rowOf('Instance storage')
    expect(within(def).getByRole('button', { name: 'Test Instance storage' })).toBeTruthy()
    expect(within(def).queryByRole('button', { name: 'Edit Instance storage' })).toBeNull()
    expect(within(def).queryByRole('button', { name: 'Delete Instance storage' })).toBeNull()
  })

  it('tests a bucket in the side panel and shows the result', async () => {
    const test = vi.spyOn(storageConnectionsApi, 'test').mockResolvedValue({
      checkedFrom: 'open-live', reachable: true, auth: 'ok', bucket: 'found', canList: true, message: 'Connected; bucket found',
    })
    setup()
    fireEvent.click(within(rowOf('Venue MinIO')).getByRole('button', { name: 'Test Venue MinIO' }))
    const panel = screen.getByRole('dialog', { name: 'Test Venue MinIO' })
    fireEvent.change(within(panel).getByLabelText('Bucket'), { target: { value: 'clips' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Test connection' }))
    await waitFor(() => expect(within(panel).getByTestId('storage-test-result').textContent).toContain('Connected; bucket found'))
    expect(test).toHaveBeenCalledWith('st-s3', 'clips')
  })

  it('never shows the stored secret key, and leaves it out of the save when not typed', async () => {
    setup()
    fireEvent.click(within(rowOf('Venue MinIO')).getByRole('button', { name: 'Edit Venue MinIO' }))
    const panel = screen.getByRole('dialog', { name: 'Edit Venue MinIO' })
    const secret = within(panel).getByLabelText('Secret key') as HTMLInputElement
    expect(secret.type).toBe('password')
    expect(secret.value).toBe('')
    expect(within(panel).getByText('Secret key set. Type a new one only to replace it.')).toBeTruthy()
    fireEvent.change(within(panel).getByLabelText('Default bucket'), { target: { value: 'clips' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Clips' }))
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(updateConnection).toHaveBeenCalledTimes(1))
    const body = updateConnection.mock.calls[0]![1] as Record<string, unknown>
    expect(body).toMatchObject({ defaultBucket: 'clips', role: 'clip' })
    expect(body).not.toHaveProperty('secretKey')
  })

  it('New storage asks for the kind first, then opens its form', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'New storage' }))
    const panel = screen.getByRole('dialog', { name: 'New storage' })
    fireEvent.click(within(panel).getByRole('button', { name: /^TAMS gateway/ }))
    const form = screen.getByRole('dialog', { name: 'New TAMS gateway' })
    expect(within(form).getByLabelText('Gateway URL')).toBeTruthy()
  })

  it('deletes a connection after the question', async () => {
    setup()
    fireEvent.click(within(rowOf('Replay store')).getByRole('button', { name: 'Delete Replay store' }))
    fireEvent.click(within(screen.getByRole('alertdialog', { name: 'Delete Replay store?' })).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(removeConnection).toHaveBeenCalledWith('st-tams'))
  })

  it('is read-only below 768 px', () => {
    setup({ phone: true })
    expect(screen.queryByRole('button', { name: 'New storage' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^(Edit|Delete|Test) / })).toBeNull()
  })
})

// ─── Gateways ────────────────────────────────────────────────────────────────

describe('Gateways tab (OL-117c)', () => {
  const GATEWAY: ApiGateway = {
    id: 'gw-1', name: 'Arena box', health: 'healthy', lastSeenAt: new Date().toISOString(), host: 'arena.local', stromVersion: '0.9.1',
    deviceCount: 4, streamingCount: 2, createdAt: TS, updatedAt: TS,
    inputs: [
      { inputId: 'sdi-1', name: 'Cam A', flowState: 'playing', sourceId: 'src-a', uplink: { bitrateKbps: 8000, rtt_ms: 40, dropped: 0 } } as NonNullable<ApiGateway['inputs']>[number],
      { inputId: 'sdi-2', name: 'Cam B', flowState: 'idle', sourceId: null, uplink: null },
    ],
  }
  const DOWN: ApiGateway = { id: 'gw-2', name: 'Studio box', health: 'down', lastSeenAt: null, createdAt: TS, updatedAt: TS }

  it('shows each gateway\'s state and devices, and its inputs in the side panel', () => {
    useGatewaysStore.setState({ gateways: [GATEWAY, DOWN], isLoading: false, lastFetchedAt: Date.now(), fetchAll: vi.fn(async () => {}) })
    useSourcesStore.setState({ sources: [{ id: 'src-a', name: 'Cam A', status: 'active' } as Source], fetchAll: vi.fn(async () => {}) })
    useProductionsStore.setState({ productions: [production('p1', 'Final', { sources: [{ sourceId: 'src-a', mixerInput: 'video_in_0' }] as Production['sources'] })], fetchAll: vi.fn(async () => {}) })
    render(<NlGatewaysTab />)
    expect(within(rowOf('Arena box')).getByTestId('gateway-state').textContent).toBe('Online')
    expect(within(rowOf('Arena box')).getByTestId('gateway-devices').textContent).toBe('4 devices · 2 streaming')
    expect(within(rowOf('Studio box')).getByTestId('gateway-state').textContent).toBe('Offline')

    fireEvent.click(within(rowOf('Arena box')).getByRole('button', { name: 'Inputs of Arena box' }))
    const panel = screen.getByRole('dialog', { name: 'Arena box' })
    expect(document.activeElement).toBe(within(panel).getAllByRole('button', { name: 'Close' })[0])
    const camA = within(panel).getByTestId('gateway-input-sdi-1')
    expect(camA.textContent).toContain('Running')
    expect(camA.textContent).toContain('8.0 Mbps · 40 ms RTT')
    expect(camA.textContent).toContain('Active')
    expect(camA.textContent).toContain('Final')
    const camB = within(panel).getByTestId('gateway-input-sdi-2')
    expect(camB.textContent).toContain('no receiver')
    expect(camB.textContent).toContain('Not registered')
    fireEvent.keyDown(panel, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

// ─── Intercom ────────────────────────────────────────────────────────────────

describe('Intercom tab (OL-117c)', () => {
  const DIRECT_URL = 'https://intercom.example.com'
  const OSC_URL = 'https://acme.eyevinn-intercom-manager.auto.prod.osaas.io'
  const KEY = 'fixture-manager-key'
  const NONE: ApiIntercomConnectionStatus = {
    source: 'none', configured: false, url: null, mode: null, modeOverridden: false, tokenSet: false, whipKeySet: false,
    patSource: null, oscPatSet: true, problem: null, updatedAt: null,
  }
  const STORED_DIRECT: ApiIntercomConnectionStatus = { ...NONE, source: 'stored', configured: true, url: `${DIRECT_URL}/api/v1`, mode: 'direct', tokenSet: true, updatedAt: TS }

  let testBodies: IntercomConnectionTestInput[]
  function result(r: Partial<IntercomConnectionTestResult>): IntercomConnectionTestResult {
    return { ok: false, status: 'ok', message: 'msg', source: 'unsaved', ...r }
  }

  function setup(status: ApiIntercomConnectionStatus, reply: (body: IntercomConnectionTestInput) => IntercomConnectionTestResult, phone = false) {
    testBodies = []
    useIntercomConnectionStore.setState({ status: null, isLoading: false, loadError: null })
    vi.spyOn(intercomConnectionApi, 'get').mockResolvedValue(status)
    vi.spyOn(intercomConnectionApi, 'test').mockImplementation(async (body) => { testBodies.push(body); return reply(body) })
    return render(<NlIntercomTab isPhone={phone} />)
  }

  async function typeUrlAndTest(url: string) {
    fireEvent.change(screen.getByLabelText('Manager URL'), { target: { value: url } })
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
    return waitFor(() => screen.getByTestId('intercom-test-result'))
  }

  it('tests unsaved values and says clearly whether the address works, is wrong, or the key is wrong', async () => {
    setup(NONE, (body) => {
      if (body.url?.includes('wrong')) return result({ status: 'unreachable', message: 'getaddrinfo ENOTFOUND', url: body.url })
      if (body.apiKey === 'bad') return result({ status: 'auth-failed', httpStatus: 401, mode: 'direct', message: 'Unauthorized', url: body.url })
      if (body.apiKey === KEY) return result({ ok: true, status: 'ok', mode: 'direct', message: 'Manager reachable', url: body.url })
      return result({ status: 'missing-credential', mode: 'direct', message: 'API key required', url: body.url })
    })
    await waitFor(() => expect(screen.getByTestId('intercom-status-headline').textContent).toBe('Not configured'))
    expect(screen.getByTestId('intercom-test-scope').textContent).toBe(INTERCOM_TEST_SCOPE_TEXT)
    expect(screen.getByTestId('intercom-key-note').textContent).toBe(INTERCOM_KEY_UNKNOWN_TEXT)

    // A wrong address.
    let shown = await typeUrlAndTest('https://wrong.example.com')
    expect(within(shown).getByTestId('intercom-test-status').textContent).toBe('Cannot reach the manager. Check the address.')
    expect(testBodies.at(-1)).toEqual({ url: 'https://wrong.example.com' })

    // The right address: the manager needs a key, so the key field appears.
    shown = await typeUrlAndTest(DIRECT_URL)
    expect(within(shown).getByTestId('intercom-test-status').textContent).toMatch(/needs a key/)
    const keyField = screen.getByLabelText('Manager API key') as HTMLInputElement
    expect(keyField.type).toBe('password')

    // A wrong key.
    fireEvent.change(keyField, { target: { value: 'bad' } })
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
    await waitFor(() => expect(screen.getByTestId('intercom-test-status').textContent).toBe('The manager refused the key. Check the API key. (HTTP 401)'))
    expect(testBodies.at(-1)).toEqual({ url: DIRECT_URL, apiKey: 'bad' })

    // A working address and key.
    fireEvent.change(keyField, { target: { value: KEY } })
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
    await waitFor(() => expect(screen.getByTestId('intercom-test-status').textContent).toBe('The connection works'))
    expect(screen.getByTestId('intercom-test-result').getAttribute('data-tone')).toBe('ok')
  })

  it('says that no API key is needed instead of only hiding the field, and offers an optional WHIP key', async () => {
    setup(NONE, (body) => result({ ok: true, status: 'ok', mode: 'osc', patSource: 'OscAccessToken', message: 'Manager reachable', url: body.url }))
    await waitFor(() => expect(screen.getByTestId('intercom-status-headline').textContent).toBe('Not configured'))
    await typeUrlAndTest(OSC_URL)
    expect(screen.getByTestId('intercom-key-note').textContent).toBe(INTERCOM_NO_KEY_TEXT)
    expect(INTERCOM_NO_KEY_TEXT).not.toMatch(/^No key needed/)
    expect(screen.queryByLabelText('Manager API key')).toBeNull()
    // studio#419: the WHIP key is shown directly, with its help text.
    const whip = screen.getByLabelText('WHIP key') as HTMLInputElement
    expect(whip.type).toBe('password')
    expect(whip.closest('details')).toBeNull()
    expect(screen.queryByText('Advanced')).toBeNull()
    expect(document.getElementById(whip.getAttribute('aria-describedby') ?? '')?.textContent).toBe(WHIP_KEY_HELP_TEXT)
  })

  describe('WHIP key for a hosted (osc) intercom (studio#419)', () => {
    const WHIP = 'fixture-whip-key'
    const STORED_OSC: ApiIntercomConnectionStatus = {
      ...NONE, source: 'stored', configured: true, url: `${OSC_URL}/api/v1`, mode: 'osc', patSource: 'OscAccessToken', updatedAt: TS,
    }
    const oscReply = (body: IntercomConnectionTestInput) =>
      result({ ok: true, status: 'ok', mode: 'osc', patSource: 'OscAccessToken', message: 'Manager reachable', url: body.url, whipKey: body.whipKey ? 'not-verifiable' : 'not-set' })

    it('shows in the status whether a WHIP key is set, without the API key', async () => {
      setup({ ...STORED_OSC, whipKeySet: true }, oscReply)
      await waitFor(() => expect(screen.getByTestId('intercom-status-whip-key').textContent).toBe('set'))
      expect(screen.queryByTestId('intercom-status-api-key')).toBeNull()
      const whip = screen.getByLabelText('WHIP key') as HTMLInputElement
      expect(whip.value).toBe('')
      expect(whip.placeholder).toBe('WHIP key set (leave empty to keep it)')
    })

    it('tests and saves a typed WHIP key, then shows it only as set', async () => {
      const set = vi.spyOn(intercomConnectionApi, 'set').mockResolvedValue({ ...STORED_OSC, whipKeySet: true })
      setup(NONE, oscReply)
      await waitFor(() => expect(screen.getByTestId('intercom-status-headline').textContent).toBe('Not configured'))
      await typeUrlAndTest(OSC_URL)
      fireEvent.change(screen.getByLabelText('WHIP key'), { target: { value: WHIP } })
      fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
      await waitFor(() => expect(screen.getByTestId('intercom-test-whip').textContent).toBe(WHIP_KEY_NOT_VERIFIABLE_TEXT))
      expect(testBodies.at(-1)).toEqual({ url: OSC_URL, whipKey: WHIP })

      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(set).toHaveBeenCalledWith({ url: OSC_URL, whipKey: WHIP }))
      await waitFor(() => expect(screen.getByTestId('intercom-status-whip-key').textContent).toBe('set'))
      expect((screen.getByLabelText('WHIP key') as HTMLInputElement).value).toBe('')
      expect(document.body.innerHTML).not.toContain(WHIP)
    })

    it('replaces and removes a stored WHIP key', async () => {
      const set = vi.spyOn(intercomConnectionApi, 'set')
        .mockResolvedValueOnce({ ...STORED_OSC, whipKeySet: true })
        .mockResolvedValueOnce({ ...STORED_OSC, whipKeySet: false })
      setup({ ...STORED_OSC, whipKeySet: true }, oscReply)
      await waitFor(() => expect(screen.getByTestId('intercom-status-whip-key').textContent).toBe('set'))
      fireEvent.change(screen.getByLabelText('WHIP key'), { target: { value: 'replacement' } })
      expect((screen.getByLabelText('Remove the stored WHIP key on save') as HTMLInputElement).disabled).toBe(true)
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(set).toHaveBeenNthCalledWith(1, { url: `${OSC_URL}/api/v1`, whipKey: 'replacement' }))
      await waitFor(() => expect((screen.getByLabelText('WHIP key') as HTMLInputElement).value).toBe(''))

      fireEvent.click(screen.getByLabelText('Remove the stored WHIP key on save'))
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(set).toHaveBeenNthCalledWith(2, { url: `${OSC_URL}/api/v1`, whipKey: null }))
      await waitFor(() => expect(screen.getByTestId('intercom-status-whip-key').textContent).toBe('not set'))
      expect(screen.queryByLabelText('Remove the stored WHIP key on save')).toBeNull()
    })

    it('never sends a WHIP key typed for one address to another', async () => {
      setup(NONE, oscReply)
      await waitFor(() => expect(screen.getByTestId('intercom-status-headline').textContent).toBe('Not configured'))
      await typeUrlAndTest(OSC_URL)
      fireEvent.change(screen.getByLabelText('WHIP key'), { target: { value: WHIP } })
      fireEvent.change(screen.getByLabelText('Manager URL'), { target: { value: 'https://other.osaas.io' } })
      expect(screen.queryByLabelText('WHIP key')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
      await waitFor(() => expect(testBodies).toHaveLength(2))
      expect(testBodies[1]).toEqual({ url: 'https://other.osaas.io' })
    })

    it('with a backend without open-live#766: works without a key and shows the error with one, saving nothing', async () => {
      const REFUSED = 'osc mode uses this instance’s OSC access token; do not send apiKey or whipKey'
      const set = vi.spyOn(intercomConnectionApi, 'set').mockImplementation(async (body) => {
        if (body.whipKey !== undefined) throw new ApiError(REFUSED, 400)
        return STORED_OSC
      })
      setup(NONE, (body) => {
        if (body.whipKey !== undefined) throw new ApiError(REFUSED, 400)
        return result({ ok: true, status: 'ok', mode: 'osc', patSource: 'OscAccessToken', message: 'Manager reachable', url: body.url, whipKey: 'not-used' })
      })
      await waitFor(() => expect(screen.getByTestId('intercom-status-headline').textContent).toBe('Not configured'))
      await typeUrlAndTest(OSC_URL)
      expect(screen.queryByTestId('intercom-test-whip')).toBeNull()

      fireEvent.change(screen.getByLabelText('WHIP key'), { target: { value: WHIP } })
      fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
      await waitFor(() => expect(screen.getByTestId('intercom-test-error').textContent).toBe(REFUSED))
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(screen.getByTestId('intercom-save-error').textContent).toBe(REFUSED))
      expect(screen.getByTestId('intercom-status-headline').textContent).toBe('Not configured')

      // Without a key, the save works as before.
      fireEvent.change(screen.getByLabelText('WHIP key'), { target: { value: '' } })
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(screen.getByTestId('intercom-status-headline').textContent).toBe('Configured'))
      expect(set).toHaveBeenLastCalledWith({ url: OSC_URL })
    })
  })

  it('never shows a stored key and sends none when not typed', async () => {
    const set = vi.spyOn(intercomConnectionApi, 'set').mockResolvedValue(STORED_DIRECT)
    setup(STORED_DIRECT, () => result({ ok: true, status: 'ok', mode: 'direct', source: 'stored' }))
    await waitFor(() => expect(screen.getByTestId('intercom-status-api-key').textContent).toBe('set'))
    const keyField = screen.getByLabelText('Manager API key') as HTMLInputElement
    expect(keyField.value).toBe('')
    expect(keyField.placeholder).toBe('API key set (leave empty to keep it)')
    // An untouched form tests the connection in use, as in Classic.
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
    await waitFor(() => expect(testBodies).toEqual([{}]))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(set).toHaveBeenCalledWith({ url: `${DIRECT_URL}/api/v1` }))
  })

  it('shows the status only below 768 px', async () => {
    setup(STORED_DIRECT, () => result({}), true)
    await waitFor(() => expect(screen.getByTestId('intercom-status-headline').textContent).toBe('Configured'))
    expect(screen.queryByLabelText('Manager URL')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  })
})

// ─── Recordings ──────────────────────────────────────────────────────────────

describe('Recordings tab (OL-117c)', () => {
  const recording = (id: string, key: string, extra: Partial<ApiRecording> = {}): ApiRecording => ({
    id, productionId: 'p1', bucket: 'recordings', key, sizeBytes: 2 * 1024 * 1024, durationMs: 60_000,
    startedAt: TS, createdAt: TS, updatedAt: TS,
    playbackUrl: `https://s3.example.com/${key}?sig=a`, downloadUrl: `https://s3.example.com/${key}?sig=a&dl=1`, ...extra,
  })
  const FIRST = recording('r1', 'p1/first.mp4')
  const SECOND = recording('r2', 'p1/second.mp4')
  const deleteRecording = vi.fn<(id: string) => Promise<void>>()
  const setProductionFilter = vi.fn<(id: string | null) => Promise<void>>()

  function setup(phone = false) {
    useProductionsStore.setState({ productions: [production('p1', 'Evening News')], pendingStatus: {}, fetchAll: vi.fn(async () => {}) })
    useStorageStore.setState({ connections: [], fetchAll: vi.fn(async () => {}) })
    useRecordingsStore.setState({
      recordings: [FIRST, SECOND], productionFilter: null, isLoading: false, loadError: null, loaded: true, kindFilter: null, inputFilter: null,
      setProductionFilter, fetchList: vi.fn(async () => {}), deleteRecording, fetchFresh: vi.fn(async (id: string) => (id === 'r1' ? FIRST : SECOND)),
    })
    return render(<NlRecordingsTab isPhone={phone} />)
  }

  beforeEach(() => {
    deleteRecording.mockReset().mockResolvedValue(undefined)
    setProductionFilter.mockReset().mockResolvedValue(undefined)
  })

  it('lists recordings with play, download and delete, and filters by production', () => {
    setup()
    const table = screen.getByRole('table', { name: 'Recordings' })
    expect(within(table).getAllByRole('button', { name: /^Play / })).toHaveLength(2)
    expect(within(table).getAllByRole('button', { name: /^Download / })).toHaveLength(2)
    expect(within(table).getAllByRole('button', { name: /^Delete / })).toHaveLength(2)
    fireEvent.change(screen.getByLabelText('Production'), { target: { value: 'p1' } })
    expect(setProductionFilter).toHaveBeenLastCalledWith('p1')
  })

  it('says what is deleted before deleting a recording', async () => {
    setup()
    fireEvent.click(screen.getAllByRole('button', { name: /^Delete / })[0]!)
    const dialog = screen.getByRole('alertdialog', { name: 'Delete this recording?' })
    expect(dialog.textContent).toContain('Evening News')
    expect(dialog.textContent).toContain(DELETE_WARNING)
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(deleteRecording).toHaveBeenCalledWith('r1'))
  })

  it('opens the player', () => {
    setup()
    fireEvent.click(screen.getAllByRole('button', { name: /^Play / })[0]!)
    expect(screen.getByText(/^Evening News — /)).toBeTruthy()
  })

  it('has no Delete below 768 px, but still plays and downloads', () => {
    setup(true)
    expect(screen.queryByRole('button', { name: /^Delete / })).toBeNull()
    expect(screen.getAllByRole('button', { name: /^Play / })).toHaveLength(2)
  })
})
