// @vitest-environment jsdom
/**
 * Pre-activation warning for a production that uses an item a config restore
 * left without its secret (studio#266, OL-79b AC3).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { graphicsApi, outputsApi, productionsApi, serverInfoApi, sourcesApi, type ApiOutput, type ApiProduction } from '@/lib/api'
import { useProductionsStore } from '@/store/productions.store'
import { useOutputsStore } from '@/store/outputs.store'
import { usePendingSecretsStore } from '@/store/pendingSecrets.store'
import { ProductionsPanel } from './ProductionsPanel'

const TS = '2026-11-29T00:00:00.000Z'
const YT_NO_KEY: ApiOutput = {
  id: 'out-9', name: 'YouTube', outputType: 'rtmp',
  rtmp: { platform: 'youtube', ingestUrl: 'rtmp://a.rtmp.youtube.com/live2', streamKeySet: false },
  createdAt: TS, updatedAt: TS,
}
const SRT_OUT: ApiOutput = { id: 'out-srt', name: 'Distribution', outputType: 'mpegtssrt', url: 'srt://:9000?mode=listener', createdAt: TS, updatedAt: TS }

function production(overrides: Partial<ApiProduction> = {}): ApiProduction {
  return {
    id: 'prod-9', name: 'Friday Match', status: 'inactive',
    sources: [], graphicAssignments: [], outputAssignments: [{ outputId: 'out-9' }],
    ...overrides,
  }
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  }))
  vi.spyOn(sourcesApi, 'list').mockResolvedValue([])
  vi.spyOn(graphicsApi, 'list').mockResolvedValue([])
  vi.spyOn(serverInfoApi, 'get').mockResolvedValue({ stromHost: 'strom.example' })
  useProductionsStore.setState({ productions: [], pendingStatus: {} })
  useOutputsStore.setState({ outputs: [] })
  usePendingSecretsStore.setState({ items: [] })
})

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear() })

function renderPanel() {
  render(<MemoryRouter><ProductionsPanel /></MemoryRouter>)
}

describe('ProductionsPanel missing-secret warning', () => {
  it('warns on an inactive production whose RTMP output has no stream key, linking to its edit dialog', async () => {
    vi.spyOn(outputsApi, 'list').mockResolvedValue([YT_NO_KEY])
    vi.spyOn(productionsApi, 'list').mockResolvedValue([production()])
    renderPanel()
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('Set before going live: YouTube (stream key)')
    expect(screen.getByRole('link', { name: 'YouTube' }).getAttribute('href')).toBe('/setup?tab=outputs&edit=out-9')
  })

  it('stops warning once the key is set, and forgets the restored item', async () => {
    usePendingSecretsStore.setState({ items: [{ kind: 'output', id: 'out-9', name: 'YouTube', fields: ['rtmp.streamKey'] }] })
    vi.spyOn(outputsApi, 'list').mockResolvedValue([{ ...YT_NO_KEY, rtmp: { ...YT_NO_KEY.rtmp!, streamKeySet: true } }])
    vi.spyOn(productionsApi, 'list').mockResolvedValue([production()])
    renderPanel()
    await screen.findByText('Friday Match')
    await waitFor(() => expect(usePendingSecretsStore.getState().items).toEqual([]))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('warns for a restored SRT output still missing its passphrase', async () => {
    usePendingSecretsStore.setState({ items: [{ kind: 'output', id: 'out-srt', name: 'Distribution', fields: ['passphrase'] }] })
    vi.spyOn(outputsApi, 'list').mockResolvedValue([SRT_OUT])
    vi.spyOn(productionsApi, 'list').mockResolvedValue([production({ outputAssignments: [{ outputId: 'out-srt' }] })])
    renderPanel()
    expect((await screen.findByRole('alert')).textContent).toBe('Set before going live: Distribution (SRT passphrase)')
  })

  it('does not warn on an active production (the warning is for before activation)', async () => {
    vi.spyOn(outputsApi, 'list').mockResolvedValue([YT_NO_KEY])
    vi.spyOn(productionsApi, 'list').mockResolvedValue([production({ status: 'active' })])
    renderPanel()
    await screen.findByText('Friday Match')
    await waitFor(() => expect(useOutputsStore.getState().outputs).toHaveLength(1))
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
