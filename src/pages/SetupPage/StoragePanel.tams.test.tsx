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
    const created: ApiTamsStorageConnection = { ...TAMS, id: 'stconn-new', name: 'OSC store', tokenSet: false, gatewayUrl: 'https://acme.eyevinn-tams-gateway.auto.prod.osaas.io', authMode: 'osc', oscServiceId: 'eyevinn-tams-gateway' }
    api.create.mockResolvedValue(created)
    render(<StoragePanel />)
    await screen.findByText('Venue replay')
    fireEvent.click(screen.getByRole('button', { name: '+ New Connection' }))
    expect(screen.getByText('What kind of storage?')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'TAMS gateway' }))
    expect(screen.getByText('New TAMS Gateway')).toBeTruthy()
    expect(screen.getByTestId('storage-form-kind').textContent).toBe('TAMS gateway')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'OSC store' } })
    fireEvent.change(screen.getByLabelText('Gateway URL'), { target: { value: 'https://acme.eyevinn-tams-gateway.auto.prod.osaas.io' } })
    expect(screen.getByTestId('tams-mode-note').textContent).toBe('Detected from URL: OSC service token (OSC host)')
    // No token field in osc mode; the service id is under Advanced.
    expect(screen.queryByLabelText('Token')).toBeNull()
    expect(screen.getByText('Advanced')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.create).toHaveBeenCalledWith({
      kind: 'tams', name: 'OSC store', gatewayUrl: 'https://acme.eyevinn-tams-gateway.auto.prod.osaas.io',
    }))
    await waitFor(() => expect(screen.queryByText('New TAMS Gateway')).toBeNull())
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
