// @vitest-environment jsdom
/**
 * `/setup?tab=outputs&edit=<id>` opens that output's edit dialog: the link the
 * restore summary and the production warning give (studio#266, OL-79b AC3).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { outputsApi, serverInfoApi, storageConnectionsApi, type ApiOutput } from '@/lib/api'
import { useOutputsStore } from '@/store/outputs.store'
import { useProductionsStore } from '@/store/productions.store'
import { SetupPage } from './index'

const TS = '2026-11-29T00:00:00.000Z'
const YT: ApiOutput = {
  id: 'out-9', name: 'YouTube', outputType: 'rtmp',
  rtmp: { platform: 'youtube', ingestUrl: 'rtmp://a.rtmp.youtube.com/live2', streamKeySet: false },
  createdAt: TS, updatedAt: TS,
}

let search = ''
function Location() {
  search = useLocation().search
  return null
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {},
  }))
  vi.spyOn(storageConnectionsApi, 'list').mockResolvedValue([])
  vi.spyOn(serverInfoApi, 'get').mockResolvedValue(null as never)
  vi.spyOn(outputsApi, 'list').mockResolvedValue([YT])
  useOutputsStore.setState({ outputs: [], isLoading: false, lastFetchedAt: Date.now() })
  useProductionsStore.setState({ productions: [] })
})

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('Setup edit link', () => {
  it('opens the Outputs tab with the output\'s edit dialog, then drops the edit parameter', async () => {
    render(
      <MemoryRouter initialEntries={['/setup?tab=outputs&edit=out-9']}>
        <Routes><Route path="/setup/*" element={<><SetupPage /><Location /></>} /></Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Edit Output')).toBeTruthy()
    expect(screen.getByDisplayValue('YouTube')).toBeTruthy()
    await waitFor(() => expect(search).toBe('?tab=outputs'))
  })

  it('does not open a dialog for an unknown id', async () => {
    render(
      <MemoryRouter initialEntries={['/setup?tab=outputs&edit=gone']}>
        <Routes><Route path="/setup/*" element={<SetupPage />} /></Routes>
      </MemoryRouter>,
    )
    await screen.findByText('YouTube')
    expect(screen.queryByText('Edit Output')).toBeNull()
  })
})
