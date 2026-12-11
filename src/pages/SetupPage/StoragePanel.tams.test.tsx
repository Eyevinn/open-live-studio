// @vitest-environment jsdom
/**
 * Storage tab with TAMS gateways (OL-83 §8.1, AC1): New first asks for the
 * kind, the list has a Type column, the TAMS form creates `kind: 'tams'`,
 * edit keeps the kind, the token is write-only with Clear, Test calls the
 * storage `/test` route, and Capacity is not requested for a TAMS row.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import {
  ApiError,
  storageConnectionsApi,
  type ApiS3StorageConnection,
  type ApiStorageConnection,
  type ApiTamsStorageConnection,
} from '@/lib/api'
import { useStorageStore } from '@/store/storage.store'
import { StoragePanel } from './StoragePanel'

const TS = '2026-12-02T00:00:00.000Z'
const S3: ApiS3StorageConnection = {
  id: 'stconn-s3', kind: 's3', name: 'Archive', endpoint: 's3.example.com', region: 'eu-north-1', useSsl: true,
  defaultBucket: 'vod', role: 'both', accessKey: 'AK', secretKeySet: true, createdAt: TS, updatedAt: TS,
}
const TAMS: ApiTamsStorageConnection = {
  id: 'stconn-tams', kind: 'tams', name: 'Venue replay', gatewayUrl: 'https://tams.venue.example.com',
  authMode: 'static', modeOverridden: false, tokenSet: true, createdAt: TS, updatedAt: TS,
}

let api: {
  list: ReturnType<typeof vi.spyOn>
  create: ReturnType<typeof vi.spyOn>
  update: ReturnType<typeof vi.spyOn>
  remove: ReturnType<typeof vi.spyOn>
  capacity: ReturnType<typeof vi.spyOn>
  test: ReturnType<typeof vi.spyOn>
  testTams: ReturnType<typeof vi.spyOn>
}

beforeEach(() => {
  api = {
    list: vi.spyOn(storageConnectionsApi, 'list').mockResolvedValue([S3, TAMS] as ApiStorageConnection[]),
    create: vi.spyOn(storageConnectionsApi, 'create'),
    update: vi.spyOn(storageConnectionsApi, 'update'),
    remove: vi.spyOn(storageConnectionsApi, 'remove'),
    capacity: vi.spyOn(storageConnectionsApi, 'capacity').mockResolvedValue({ status: 'unavailable', reason: 'not-supported', checkedAt: TS }),
    test: vi.spyOn(storageConnectionsApi, 'test'),
    testTams: vi.spyOn(storageConnectionsApi, 'testTams'),
  }
  useStorageStore.setState({ connections: [], isLoading: false, loadError: null, loaded: false })
})

afterEach(() => { cleanup(); vi.restoreAllMocks() })

function row(name: string): HTMLElement {
  const el = screen.getAllByTestId('storage-connection-row').find((r) => within(r).queryByText(name))
  if (!el) throw new Error(`no row ${name}`)
  return el
}

async function openNewTams() {
  await screen.findByText('Venue replay')
  fireEvent.click(screen.getByRole('button', { name: '+ New Connection' }))
  fireEvent.click(screen.getByRole('button', { name: 'TAMS gateway' }))
}

describe('Storage tab — TAMS gateways', () => {
  it('shows a Type column and hides Capacity on TAMS rows (no capacity request)', async () => {
    render(<StoragePanel />)
    await screen.findByText('Venue replay')
    expect(within(row('Archive')).getByTestId('storage-kind').textContent).toBe('S3')
    expect(within(row('Venue replay')).getByTestId('storage-kind').textContent).toBe('TAMS gateway')
    expect(within(row('Venue replay')).getByText(/tams\.venue\.example\.com .* Token set/)).toBeTruthy()
    await waitFor(() => expect(api.capacity).toHaveBeenCalledWith('stconn-s3'))
    expect(api.capacity).not.toHaveBeenCalledWith('stconn-tams')
    expect(within(row('Archive')).queryByTestId('storage-capacity')).toBeTruthy()
    expect(within(row('Venue replay')).queryByTestId('storage-capacity')).toBeNull()
  })

  it('New storage asks for the kind first, then creates a kind tams connection', async () => {
    const created: ApiTamsStorageConnection = { ...TAMS, id: 'stconn-new', name: 'OSC store', tokenSet: false, gatewayUrl: 'https://acme-replay.eyevinn-tams-gateway.auto.prod.osaas.io', authMode: 'osc', oscServiceId: 'eyevinn-tams-gateway' }
    api.create.mockResolvedValue(created)
    render(<StoragePanel />)
    await screen.findByText('Venue replay')
    fireEvent.click(screen.getByRole('button', { name: '+ New Connection' }))
    expect(screen.getByText('What kind of storage?')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'TAMS gateway' }))
    expect(screen.getByText('New TAMS Gateway')).toBeTruthy()
    expect(screen.getByTestId('storage-form-kind').textContent).toBe('TAMS gateway')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'OSC store' } })
    fireEvent.change(screen.getByLabelText('Gateway URL'), { target: { value: 'https://acme-replay.eyevinn-tams-gateway.auto.prod.osaas.io' } })
    expect(screen.getByTestId('tams-url-line').textContent).toBe(
      "Liivo gateway: Open Live uses this instance's Liivo access token. No token is stored here.",
    )
    // No authentication buttons, no token field; the service id is under Advanced (collapsed).
    expect(screen.queryByText('Authentication')).toBeNull()
    expect(screen.queryByRole('button', { name: /Detect from URL|OSC service token|Static token/ })).toBeNull()
    expect(screen.queryByLabelText('Token')).toBeNull()
    expect((screen.getByTestId('tams-advanced') as HTMLDetailsElement).open).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.create).toHaveBeenCalledWith({
      kind: 'tams', name: 'OSC store', gatewayUrl: 'https://acme-replay.eyevinn-tams-gateway.auto.prod.osaas.io',
    }))
    await waitFor(() => expect(screen.queryByText('New TAMS Gateway')).toBeNull())
  })

  it('a non-Liivo https URL shows the self-hosted line and the token field; no URL shows neither (AC1)', async () => {
    render(<StoragePanel />)
    await openNewTams()
    expect(screen.queryByTestId('tams-url-line')).toBeNull()
    expect(screen.queryByLabelText('Token')).toBeNull()
    fireEvent.change(screen.getByLabelText('Gateway URL'), { target: { value: 'https://tams.venue.example.com' } })
    expect(screen.getByTestId('tams-url-line').textContent).toBe('Self-hosted gateway: add a bearer token if it needs one.')
    expect(screen.getByLabelText('Token')).toBeTruthy()
    expect(screen.queryByTestId('tams-advanced')).toBeNull()
  })

  it.each([
    ['https://foo.osaas.io'],
    ['https://foo.eyevinn-tams-gateway.auto.prod.osaas.io'],
  ])('%s shows the error line, opens Advanced and disables Save (AC2)', async (url) => {
    render(<StoragePanel />)
    await openNewTams()
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Bad' } })
    fireEvent.change(screen.getByLabelText('Gateway URL'), { target: { value: url } })
    expect(screen.getByTestId('tams-url-line').textContent).toBe(
      'This Liivo address is not a eyevinn-tams-gateway instance. Check the URL, or the service id under Advanced.',
    )
    expect((screen.getByTestId('tams-advanced') as HTMLDetailsElement).open).toBe(true)
    expect(screen.queryByLabelText('Token')).toBeNull()
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('a Liivo host of another service is an error until the service id matches it (AC2, AC3)', async () => {
    const url = 'https://acme-replay.my-tams.auto.prod.osaas.io'
    api.create.mockResolvedValue({ ...TAMS, id: 'stconn-new', gatewayUrl: url, authMode: 'osc', oscServiceId: 'my-tams', tokenSet: false })
    render(<StoragePanel />)
    await openNewTams()
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Mine' } })
    fireEvent.change(screen.getByLabelText('Gateway URL'), { target: { value: url } })
    expect(screen.getByTestId('tams-url-line').textContent).toMatch(/not a eyevinn-tams-gateway instance/)
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Service id'), { target: { value: 'my-tams' } })
    expect(screen.getByTestId('tams-url-line').textContent).toMatch(/^Liivo gateway:/)
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement
    expect(save.disabled).toBe(false)
    fireEvent.click(save)
    await waitFor(() => expect(api.create).toHaveBeenCalledWith({ kind: 'tams', name: 'Mine', gatewayUrl: url, oscServiceId: 'my-tams' }))
    expect(api.create.mock.calls[0]![0]).not.toHaveProperty('authMode')
  })

  it('saving a self-hosted gateway sends no authMode (AC3)', async () => {
    api.create.mockResolvedValue({ ...TAMS, id: 'stconn-new' })
    render(<StoragePanel />)
    await openNewTams()
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Venue' } })
    fireEvent.change(screen.getByLabelText('Gateway URL'), { target: { value: 'https://tams.other.example.com' } })
    fireEvent.change(screen.getByLabelText('Token'), { target: { value: 'secret' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.create).toHaveBeenCalledWith({
      kind: 'tams', name: 'Venue', gatewayUrl: 'https://tams.other.example.com', token: 'secret',
    }))
  })

  it('editing a connection saved with an explicit mode has no disabled control and saves a switch of kind (AC4)', async () => {
    const pinned: ApiTamsStorageConnection = { ...TAMS, modeOverridden: true }
    api.list.mockResolvedValue([S3, pinned] as ApiStorageConnection[])
    api.update.mockResolvedValue({ ...pinned, gatewayUrl: 'https://acme-replay.eyevinn-tams-gateway.auto.prod.osaas.io', authMode: 'osc', tokenSet: false })
    render(<StoragePanel />)
    await screen.findByText('Venue replay')
    fireEvent.click(within(row('Venue replay')).getByRole('button', { name: 'Edit' }))
    expect(screen.getByText('Edit TAMS Gateway')).toBeTruthy()
    // Whole document: no disabled control anywhere (the old "Detect from URL" button was).
    const dialog = document.body
    expect(dialog.querySelectorAll('button:disabled, input:disabled')).toHaveLength(0)
    expect(screen.getByTestId('tams-url-line').textContent).toBe('Self-hosted gateway: add a bearer token if it needs one.')
    fireEvent.change(screen.getByLabelText('Gateway URL'), { target: { value: 'https://acme-replay.eyevinn-tams-gateway.auto.prod.osaas.io' } })
    expect(screen.getByTestId('tams-url-line').textContent).toMatch(/^Liivo gateway:/)
    expect(dialog.querySelectorAll('button:disabled, input:disabled')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith('stconn-tams', {
      gatewayUrl: 'https://acme-replay.eyevinn-tams-gateway.auto.prod.osaas.io',
    }))
  })

  it('the list subtitle shows the service id or the token state, never "(detected)" (OL-85)', async () => {
    const liivo: ApiTamsStorageConnection = {
      ...TAMS, id: 'stconn-liivo', name: 'Liivo store', gatewayUrl: 'https://acme-replay.eyevinn-tams-gateway.auto.prod.osaas.io',
      authMode: 'osc', oscServiceId: 'eyevinn-tams-gateway', tokenSet: false,
    }
    api.list.mockResolvedValue([S3, TAMS, liivo] as ApiStorageConnection[])
    render(<StoragePanel />)
    await screen.findByText('Liivo store')
    expect(within(row('Venue replay')).getByText('https://tams.venue.example.com · Token set')).toBeTruthy()
    expect(within(row('Liivo store')).getByText('https://acme-replay.eyevinn-tams-gateway.auto.prod.osaas.io · service eyevinn-tams-gateway')).toBeTruthy()
    expect(screen.queryByText(/\(detected\)/)).toBeNull()
  })

  it('S3 stays the existing form', async () => {
    render(<StoragePanel />)
    await screen.findByText('Venue replay')
    fireEvent.click(screen.getByRole('button', { name: '+ New Connection' }))
    fireEvent.click(screen.getByRole('button', { name: 'S3' }))
    expect(screen.getByText('New Storage Connection')).toBeTruthy()
    expect(screen.getByText('Secret Key')).toBeTruthy()
  })

  it('edit opens the TAMS form; the kind is shown and cannot change; Clear token sends token: null', async () => {
    api.update.mockResolvedValue({ ...TAMS, tokenSet: false })
    render(<StoragePanel />)
    await screen.findByText('Venue replay')
    fireEvent.click(within(row('Venue replay')).getByRole('button', { name: 'Edit' }))
    expect(screen.getByText('Edit TAMS Gateway')).toBeTruthy()
    expect(screen.getByTestId('storage-form-kind').textContent).toBe('TAMS gateway (cannot be changed)')
    // Write-only: the field is empty, with "Token set".
    expect((screen.getByLabelText('Token') as HTMLInputElement).value).toBe('')
    expect(screen.getByText('Token set. Type a new one only to replace it.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clear token' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith('stconn-tams', { token: null }))
  })

  it('Test calls the storage test route and shows stage and latency, or the error', async () => {
    api.testTams.mockResolvedValueOnce({ ok: true, stage: 'done', latencyMs: 42, gateway: { eventStreamMechanisms: ['webhooks'] } })
    render(<StoragePanel />)
    await screen.findByText('Venue replay')
    fireEvent.click(within(row('Venue replay')).getByRole('button', { name: 'Test' }))
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
    const result = await screen.findByTestId('tams-test-result')
    expect(api.testTams).toHaveBeenCalledWith('stconn-tams')
    expect(api.test).not.toHaveBeenCalled()
    expect(within(result).getByText('Connected in 42 ms')).toBeTruthy()
    expect(within(result).getByText('Done')).toBeTruthy()

    api.testTams.mockResolvedValueOnce({ ok: false, stage: 'auth', error: 'The TAMS gateway rejected the token (HTTP 401)' })
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
    expect(await screen.findByText('The TAMS gateway rejected the token (HTTP 401)')).toBeTruthy()
    expect(screen.getByText('Authentication')).toBeTruthy()
  })

  it("Delete shows the 409 message as for S3", async () => {
    api.remove.mockRejectedValue(new ApiError('Storage connection is referenced by 0 source(s), 1 output(s), 0 recording(s) and cannot be deleted', 409))
    render(<StoragePanel />)
    await screen.findByText('Venue replay')
    fireEvent.click(within(row('Venue replay')).getByRole('button', { name: 'Delete' }))
    const buttons = screen.getAllByRole('button', { name: 'Delete' })
    fireEvent.click(buttons[buttons.length - 1]!)
    expect(await screen.findByText(/1 output\(s\).*cannot be deleted/)).toBeTruthy()
  })
})
