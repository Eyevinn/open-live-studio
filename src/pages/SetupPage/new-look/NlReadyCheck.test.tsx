// @vitest-environment jsdom
/**
 * The ready check on the new-look Production options page (OL-116b,
 * open-live-studio#328): grouped lines, a button to the right section, and
 * lines that go away as soon as they are fixed, without a reload. The check
 * logic itself is tested in src/lib/ready-check.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { graphicsApi, outputsApi, productionConfigsApi, serverInfoApi, sourcesApi, type ApiOutput } from '@/lib/api'
import { NOTHING_RECORDED, PROGRAM_NOT_SENT } from '@/lib/ready-check'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useSourcesStore, type Source } from '@/store/sources.store'
import { useGraphicsStore } from '@/store/graphics.store'
import { useOutputsStore } from '@/store/outputs.store'
import { NlProductionOptionsPage } from './NlProductionOptionsPage'

vi.mock('@/hooks/useServerInfo', () => ({ refreshServerInfo: async () => {}, useServerInfo: () => ({ info: null, loaded: true }) }))

const TS = '2026-12-28T00:00:00.000Z'
const CAM1: Source = { id: 'cam-1', name: 'Cam 1', address: 'srt://cam1', streamType: 'srt', status: 'active', color: '#fff' }
const CAM2: Source = { id: 'cam-2', name: 'Cam 2', address: 'srt://cam2', streamType: 'srt', status: 'active', color: '#fff' }
const STREAM: ApiOutput = { id: 'out-srt', name: 'Main stream', outputType: 'mpegtssrt', url: 'srt://dest:9000', createdAt: TS, updatedAt: TS }

function production(overrides: Partial<Production> = {}): Production {
  return {
    id: 'p1', name: 'Evening News', status: 'inactive',
    sources: [{ sourceId: 'cam-1', mixerInput: 'video_in_0' }, { sourceId: 'cam-2', mixerInput: 'video_in_1' }],
    graphicAssignments: [], outputAssignments: [], ...overrides,
  }
}

beforeEach(() => {
  vi.spyOn(productionConfigsApi, 'list').mockResolvedValue([])
  vi.spyOn(sourcesApi, 'list').mockResolvedValue([])
  vi.spyOn(graphicsApi, 'list').mockResolvedValue([])
  vi.spyOn(outputsApi, 'list').mockResolvedValue([STREAM])
  vi.spyOn(serverInfoApi, 'get').mockResolvedValue({ stromHost: 'strom.example' })
  useSourcesStore.setState({ sources: [CAM1, CAM2] })
  useGraphicsStore.setState({ graphics: [] })
  useOutputsStore.setState({ outputs: [STREAM], isLoading: false, lastFetchedAt: Date.now() })
  useProductionsStore.setState({ productions: [], pendingStatus: {}, fetchAll: async () => {} })
})

afterEach(() => { cleanup(); vi.restoreAllMocks() })

function renderPage(p: Production) {
  useProductionsStore.setState({ productions: [p] })
  const router = createMemoryRouter([
    { path: '/', element: <NlProductionOptionsPage production={p} onClose={() => {}} /> },
  ])
  render(<RouterProvider router={router} />)
}

const check = () => screen.getByRole('region', { name: 'Ready check' })
const openSectionHeading = () => screen.getByRole('heading', { level: 3, name: /^(General|Sources|Outputs)$/ })

describe('ready check on Production options', () => {
  it('lists the groups, and each button opens the section that fixes it', () => {
    renderPage(production({ sources: [{ sourceId: 'cam-1', mixerInput: 'video_in_0' }] }))
    expect(within(check()).getByRole('heading', { level: 2 }).textContent).toBe('!2 things to check')
    expect(within(check()).getByRole('heading', { name: 'Things to check' })).toBeTruthy()
    expect(within(check()).getByRole('heading', { name: 'Note' })).toBeTruthy()
    expect(within(check()).getByText(PROGRAM_NOT_SENT)).toBeTruthy()
    expect(within(check()).getByText(NOTHING_RECORDED)).toBeTruthy()
    expect(openSectionHeading().textContent).toBe('General')

    fireEvent.click(within(check()).getByRole('button', { name: 'Add output' }))
    expect(openSectionHeading().textContent).toBe('Outputs')
    fireEvent.click(within(check()).getByRole('button', { name: 'Add source' }))
    expect(openSectionHeading().textContent).toBe('Sources')
  })

  it('a line goes away when it is fixed, without a reload', () => {
    renderPage(production())
    expect(within(check()).getByText(PROGRAM_NOT_SENT)).toBeTruthy()
    act(() => {
      useProductionsStore.setState((s) => ({ productions: s.productions.map((p) => ({ ...p, outputAssignments: [{ outputId: 'out-srt' }] })) }))
    })
    expect(within(check()).queryByText(PROGRAM_NOT_SENT)).toBeNull()
    expect(within(check()).getByRole('heading', { level: 2 }).textContent).toBe('✓Ready to start')

    // A change in the catalogue counts too: the output loses its address.
    act(() => { useOutputsStore.setState({ outputs: [{ ...STREAM, url: '' }] }) })
    expect(within(check()).getByText('Main stream has no address')).toBeTruthy()
  })

  it('shows Cannot start when another running production uses the same output', () => {
    renderPage(production({ outputAssignments: [{ outputId: 'out-srt' }] }))
    act(() => {
      useProductionsStore.setState((s) => ({ productions: [...s.productions, production({ id: 'p2', name: 'Morning Show', status: 'active', outputAssignments: [{ outputId: 'out-srt' }] })] }))
    })
    expect(within(check()).getByRole('heading', { name: 'Cannot start' })).toBeTruthy()
    expect(within(check()).getByText('Main stream is already used by Morning Show, which is running')).toBeTruthy()
    expect(within(check()).getByRole('heading', { level: 2 }).textContent).toBe('✕Cannot start yet')
  })

  it('is not shown while the production runs', () => {
    renderPage(production({ status: 'active' }))
    expect(screen.queryByRole('region', { name: 'Ready check' })).toBeNull()
  })

  it('a source checked from the Sources section that is not sending goes under Things to check at once (OL-120)', async () => {
    const checkApi = vi.spyOn(sourcesApi, 'check').mockResolvedValue({
      sourceId: 'cam-2', checkedAt: TS, durationMs: 6000, result: 'unreachable', mode: 'caller', reason: 'no-connection', cleanup: 'done',
    })
    renderPage(production({ outputAssignments: [{ outputId: 'out-srt' }] }))
    expect(within(check()).getByRole('heading', { level: 2 }).textContent).toBe('✓Ready to start')
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Production options sections' })).getByRole('button', { name: 'Sources' }))
    fireEvent.click(screen.getByRole('button', { name: 'Check Cam 2' }))
    const status = screen.getByRole('status', { name: 'Check of Cam 2' })
    await waitFor(() => expect(status.textContent).toContain('Cannot be reached'))
    expect(checkApi).toHaveBeenCalledWith('cam-2')
    expect(status.textContent).toContain('Nothing came back from the camera')
    expect(within(check()).getByText('Cam 2 was checked and is not sending: cannot be reached')).toBeTruthy()
    expect(within(check()).getByRole('heading', { level: 2 }).textContent).toBe('!1 thing to check')
  })

  it("shows a source's last check in the Sources section", () => {
    useSourcesStore.setState({ sources: [CAM1, { ...CAM2, lastCheck: { result: 'waiting-for-connection', checkedAt: TS } }] })
    renderPage(production({ outputAssignments: [{ outputId: 'out-srt' }] }))
    expect(within(check()).getByText('Cam 2 was checked and is not sending: waiting for the camera')).toBeTruthy()
    fireEvent.click(within(check()).getByRole('button', { name: 'Check sources' }))
    expect(screen.getByRole('status', { name: 'Check of Cam 2' }).textContent).toContain('Waiting for the camera')
    expect(screen.getByRole('status', { name: 'Check of Cam 1' }).textContent).toBe('')
  })
})
