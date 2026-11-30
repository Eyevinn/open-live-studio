// @vitest-environment jsdom
/**
 * "Run without passphrase" for a restored SRT source (studio#269, OL-80). A
 * config file never carries the passphrase, so a restore remembers it as still
 * to set (`pendingSecrets`). A blank field cannot clear that: the operator
 * decides explicitly, and the reminder goes, also after a reload.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { gatewaysApi, serverInfoApi, sourcesApi, type ApiSource } from '@/lib/api'
import { productionMissingSecrets } from '@/lib/configImport'
import { useProductionsStore } from '@/store/productions.store'
import { useSourcesStore } from '@/store/sources.store'
import { PENDING_SECRETS_KEY, loadPendingSecrets, usePendingSecretsStore } from '@/store/pendingSecrets.store'
import { SourcesPanel } from './SourcesPanel'

// As restored: the passphrase was stripped from the file.
const RESTORED: ApiSource = {
  id: 'cam-1',
  name: 'Cam 1',
  address: 'srt://:9000?mode=listener',
  streamType: 'srt',
  status: 'inactive',
  audioStreamIndex: 0,
}

const CHOICE = 'Run without passphrase (no SRT encryption)'

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  vi.spyOn(sourcesApi, 'list').mockResolvedValue([RESTORED])
  vi.spyOn(sourcesApi, 'audioStreams').mockResolvedValue({ discovery: 'unavailable', reason: 'no-live-flow', streams: [] } as never)
  vi.spyOn(gatewaysApi, 'list').mockResolvedValue([])
  vi.spyOn(serverInfoApi, 'get').mockResolvedValue(null as never)
  useSourcesStore.setState({ sources: [], isLoading: false, lastFetchedAt: Date.now() })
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
  usePendingSecretsStore.getState().add([{ kind: 'source', id: 'cam-1', name: 'Cam 1', fields: ['passphrase'] }])
}

async function openEdit() {
  render(<SourcesPanel />)
  fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
  await screen.findByText('Edit Source')
}

function save() {
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
}

const PRODUCTION = { sources: [{ sourceId: 'cam-1' }] }
const LIVE = { sources: [RESTORED], outputs: [], storage: [] }

describe('Edit Source: run a restored SRT source without passphrase', () => {
  it('clears the reminder on save, sends no passphrase, and no production warns after a reload (AC1)', async () => {
    remember()
    expect(productionMissingSecrets(PRODUCTION, loadPendingSecrets(), LIVE)).toHaveLength(1)
    const update = vi.spyOn(sourcesApi, 'update').mockResolvedValue(RESTORED)
    await openEdit()
    fireEvent.click(screen.getByLabelText(CHOICE))
    save()
    await waitFor(() => expect(screen.queryByText('Edit Source')).toBeNull())
    expect(update).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(update.mock.calls[0]?.[1])).not.toContain('passphrase')
    expect(usePendingSecretsStore.getState().items).toEqual([])
    expect(localStorage.getItem(PENDING_SECRETS_KEY)).toBeNull()
    // A reload reads the store again from localStorage.
    expect(productionMissingSecrets(PRODUCTION, loadPendingSecrets(), LIVE)).toEqual([])
  })

  it('ignores a passphrase typed before choosing to run without one', async () => {
    remember()
    const update = vi.spyOn(sourcesApi, 'update').mockResolvedValue(RESTORED)
    await openEdit()
    fireEvent.change(screen.getByPlaceholderText('None'), { target: { value: 'secret-passphrase' } })
    fireEvent.click(screen.getByLabelText(CHOICE))
    save()
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
    expect(JSON.stringify(update.mock.calls[0]?.[1])).not.toContain('secret-passphrase')
    expect(usePendingSecretsStore.getState().items).toEqual([])
  })

  it('keeps the reminder when the operator saves without deciding (AC4)', async () => {
    remember()
    const update = vi.spyOn(sourcesApi, 'update').mockResolvedValue(RESTORED)
    await openEdit()
    save()
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
    expect(usePendingSecretsStore.getState().items).toEqual([{ kind: 'source', id: 'cam-1', name: 'Cam 1', fields: ['passphrase'] }])
    expect(loadPendingSecrets()).toHaveLength(1)
  })

  it('keeps the reminder when Cancel discards the choice', async () => {
    remember()
    await openEdit()
    fireEvent.click(screen.getByLabelText(CHOICE))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(usePendingSecretsStore.getState().items).toHaveLength(1)
  })

  it('keeps the reminder when the save fails', async () => {
    remember()
    vi.spyOn(sourcesApi, 'update').mockRejectedValue(new Error('boom'))
    await openEdit()
    fireEvent.click(screen.getByLabelText(CHOICE))
    save()
    await waitFor(() => expect(screen.getByText('Edit Source')).toBeTruthy())
    await waitFor(() => expect(sourcesApi.update).toHaveBeenCalled())
    expect(usePendingSecretsStore.getState().items).toHaveLength(1)
  })

  it('still sends a typed passphrase (AC3)', async () => {
    remember()
    const update = vi.spyOn(sourcesApi, 'update').mockResolvedValue(RESTORED)
    await openEdit()
    fireEvent.change(screen.getByPlaceholderText('None'), { target: { value: 'new-secret-123' } })
    save()
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
    expect(update.mock.calls[0]?.[1]).toMatchObject({ address: 'srt://:9000?mode=listener&passphrase=new-secret-123' })
  })

  it('is not offered when no restore left a passphrase to set', async () => {
    await openEdit()
    expect(screen.queryByLabelText(CHOICE)).toBeNull()
  })
})
