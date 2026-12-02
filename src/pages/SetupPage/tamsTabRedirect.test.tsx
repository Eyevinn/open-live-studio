// @vitest-environment jsdom
/**
 * `/setup?tab=tams[&edit=<id>]` (the removed OL-81 TAMS tab) opens Storage
 * with `replace`, keeping `edit`, so the TAMS gateway's edit dialog opens
 * (OL-83 §8.2).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from 'react-router'
import { serverInfoApi, storageConnectionsApi, type ApiTamsStorageConnection } from '@/lib/api'
import { useStorageStore } from '@/store/storage.store'
import { SetupPage } from './index'

const TS = '2026-12-02T00:00:00.000Z'
const GATEWAY: ApiTamsStorageConnection = {
  id: 'stconn-tams', kind: 'tams', name: 'Replay store', gatewayUrl: 'https://tams.venue.example.com',
  authMode: 'static', modeOverridden: false, tokenSet: true, createdAt: TS, updatedAt: TS,
}

let search = ''
let navType = ''
function Location() {
  search = useLocation().search
  navType = useNavigationType()
  return null
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {},
  }))
  vi.spyOn(storageConnectionsApi, 'list').mockResolvedValue([GATEWAY])
  vi.spyOn(serverInfoApi, 'get').mockResolvedValue(null as never)
  useStorageStore.setState({ connections: [], isLoading: false, loadError: null, loaded: false })
  search = ''
  navType = ''
})

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

function renderAt(url: string) {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes><Route path="/setup/*" element={<><SetupPage /><Location /></>} /></Routes>
    </MemoryRouter>,
  )
}

describe('Setup ?tab=tams redirect', () => {
  it('has no TAMS tab any more', async () => {
    renderAt('/setup?tab=storage')
    await screen.findByText('Replay store')
    expect(screen.queryByRole('button', { name: 'TAMS' })).toBeNull()
  })

  it('opens Storage and rewrites the query with replace', async () => {
    renderAt('/setup?tab=tams')
    expect(await screen.findByText('Replay store')).toBeTruthy()
    await waitFor(() => expect(search).toBe('?tab=storage'))
    expect(navType).toBe('REPLACE')
  })

  it("keeps edit: the TAMS gateway's edit dialog opens", async () => {
    renderAt('/setup?tab=tams&edit=stconn-tams')
    expect(await screen.findByText('Edit TAMS Gateway')).toBeTruthy()
    expect(screen.getByDisplayValue('https://tams.venue.example.com')).toBeTruthy()
    // The edit link is consumed once the dialog opened.
    await waitFor(() => expect(search).toBe('?tab=storage'))
  })
})
