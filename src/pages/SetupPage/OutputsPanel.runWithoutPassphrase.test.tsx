// @vitest-environment jsdom
/**
 * "Run without passphrase" for a restored SRT output (studio#269, OL-80). A
 * config file never carries the passphrase, so a restore remembers it as still
 * to set (`pendingSecrets`). A blank field cannot clear that: the operator
 * decides explicitly, and the reminder goes, also after a reload.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { outputsApi, serverInfoApi, storageConnectionsApi, type ApiOutput } from '@/lib/api'
import { productionMissingSecrets } from '@/lib/configImport'
import { useOutputsStore } from '@/store/outputs.store'
import { useProductionsStore } from '@/store/productions.store'
import { PENDING_SECRETS_KEY, loadPendingSecrets, usePendingSecretsStore } from '@/store/pendingSecrets.store'
import { OutputsPanel } from './OutputsPanel'

// As restored: the passphrase was stripped from the file.
const RESTORED: ApiOutput = {
  id: 'out-1',
  name: 'Distribution',
  outputType: 'mpegtssrt',
  url: 'srt://cdn.example.com:9000?mode=caller',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
}

const CHOICE = 'Run without passphrase (no SRT encryption)'

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  vi.spyOn(outputsApi, 'list').mockResolvedValue([RESTORED])
  vi.spyOn(storageConnectionsApi, 'list').mockResolvedValue([])
  vi.spyOn(serverInfoApi, 'get').mockResolvedValue(null as never)
  useOutputsStore.setState({ outputs: [], isLoading: false, lastFetchedAt: Date.now() })
  useProductionsStore.setState({ productions: [] })
  usePendingSecretsStore.setState({ items: [] })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

function remember() {
  usePendingSecretsStore.getState().add([{ kind: 'output', id: 'out-1', name: 'Distribution', fields: ['passphrase'] }])
}

async function openEdit() {
  render(<OutputsPanel />)
  fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
  await screen.findByText('Edit Output')
}

function save() {
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
}

const PRODUCTION = { sources: [], outputAssignments: [{ outputId: 'out-1' }] }
const LIVE = { sources: [], outputs: [RESTORED], storage: [] }

describe('Edit Output: run a restored SRT output without passphrase', () => {
  it('clears the reminder on save, sends no passphrase, and no production warns after a reload (AC2)', async () => {
    remember()
    expect(productionMissingSecrets(PRODUCTION, loadPendingSecrets(), LIVE)).toHaveLength(1)
    const update = vi.spyOn(outputsApi, 'update').mockResolvedValue(RESTORED)
    await openEdit()
    fireEvent.click(screen.getByLabelText(CHOICE))
    save()
    await waitFor(() => expect(screen.queryByText('Edit Output')).toBeNull())
    expect(update).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(update.mock.calls[0]?.[1])).not.toContain('passphrase')
    expect(usePendingSecretsStore.getState().items).toEqual([])
    expect(localStorage.getItem(PENDING_SECRETS_KEY)).toBeNull()
    expect(productionMissingSecrets(PRODUCTION, loadPendingSecrets(), LIVE)).toEqual([])
  })

  it('strips a passphrase typed into the address when running without one', async () => {
    remember()
    const update = vi.spyOn(outputsApi, 'update').mockResolvedValue(RESTORED)
    await openEdit()
    fireEvent.change(screen.getByDisplayValue(RESTORED.url!), {
      target: { value: 'srt://cdn.example.com:9000?mode=caller&passphrase=secret-passphrase' },
    })
    fireEvent.click(screen.getByLabelText(CHOICE))
    save()
    await waitFor(() => expect(screen.queryByText('Edit Output')).toBeNull())
    expect(JSON.stringify(update.mock.calls)).not.toContain('secret-passphrase')
    expect(usePendingSecretsStore.getState().items).toEqual([])
  })

  it('keeps the reminder when the operator saves without deciding (AC4)', async () => {
    remember()
    vi.spyOn(outputsApi, 'update').mockResolvedValue(RESTORED)
    await openEdit()
    save()
    await waitFor(() => expect(screen.queryByText('Edit Output')).toBeNull())
    expect(usePendingSecretsStore.getState().items).toEqual([{ kind: 'output', id: 'out-1', name: 'Distribution', fields: ['passphrase'] }])
    expect(loadPendingSecrets()).toHaveLength(1)
  })

  it('still sends a passphrase typed into the address (AC3)', async () => {
    remember()
    const update = vi.spyOn(outputsApi, 'update').mockResolvedValue(RESTORED)
    await openEdit()
    fireEvent.change(screen.getByDisplayValue(RESTORED.url!), {
      target: { value: 'srt://cdn.example.com:9000?mode=caller&passphrase=new-secret-123' },
    })
    save()
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
    expect(update.mock.calls[0]?.[1]).toMatchObject({ url: 'srt://cdn.example.com:9000?mode=caller&passphrase=new-secret-123' })
  })

  it('is not offered when no restore left a passphrase to set', async () => {
    await openEdit()
    expect(screen.queryByLabelText(CHOICE)).toBeNull()
  })
})
