// @vitest-environment jsdom
/**
 * Switching the look during a live production (OL-118b, #372): the production
 * screen stays on the same production, and nothing reaches the production —
 * no controller message, no REST write, and the controller connection is not
 * closed or reopened, so program, sound and recording carry on. Switched ten
 * times (five round trips), closing the "what was missing?" question between
 * rounds, so nothing builds up from one switch to the next.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { useLookStore } from '@/store/look.store'
import { useProductionStore } from '@/store/production.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useSourcesStore } from '@/store/sources.store'
import { useGraphicsStore } from '@/store/graphics.store'
import { useOutputsStore } from '@/store/outputs.store'
import { useKeymapStore } from '@/store/keymap.store'
import { DEFAULT_KEYMAP } from '@/lib/keymap'
import { LOOK_STORAGE_KEY, MISSING_QUESTION } from '@/lib/look'
import { ControllerPage } from '../index'

/** Counts how often the controller connection would open and close, per production. */
const ws = vi.hoisted(() => ({ send: (() => {}) as (...args: unknown[]) => void, opened: [] as (string | null)[], closed: [] as (string | null)[] }))
vi.mock('@/hooks/useControllerWs', async () => {
  const { useEffect } = await import('react')
  return {
    useControllerWs: (productionId: string | null) => {
      useEffect(() => {
        ws.opened.push(productionId)
        return () => { ws.closed.push(productionId) }
      }, [productionId])
      return ws.send
    },
  }
})
vi.mock('@/hooks/useWebRTC', () => ({ useWebRTC: vi.fn() }))
vi.mock('@/lib/sat', () => ({
  authenticateWithOpenLive: vi.fn(() => Promise.resolve()),
  getApiToken: vi.fn(() => Promise.resolve(undefined)),
  wsAuthProtocols: vi.fn(() => undefined),
}))
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, audioApi: { ...actual.audioApi, discoverElements: vi.fn(() => new Promise<never>(() => {})) } }
})

const initialProduction = useProductionStore.getState()
const send = vi.fn()

function liveProduction(): Production {
  return {
    id: 'p1',
    name: 'Evening news',
    status: 'active',
    sources: [0, 1, 2].map((i) => ({ sourceId: `cam-${i + 1}`, mixerInput: `video_in_${i}` })),
    graphicAssignments: [],
    outputAssignments: [],
    values: { num_pips: 1 },
  } as Production
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  send.mockClear()
  ws.send = send
  ws.opened.length = 0
  ws.closed.length = 0
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: /min-width/.test(query), media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(null, { status: 204 }))))
  const noop = () => Promise.resolve()
  useProductionsStore.setState({ productions: [liveProduction()], pendingStatus: {}, fetchAll: noop, refreshOne: noop } as never)
  useSourcesStore.setState({
    sources: [0, 1, 2].map((i) => ({ id: `cam-${i + 1}`, name: `Cam ${i + 1}`, address: '', streamType: 'srt', status: 'active' })),
    fetchAll: noop,
  } as never)
  useGraphicsStore.setState({ graphics: [], fetchAll: noop } as never)
  useOutputsStore.setState({ outputs: [], fetchAll: noop })
  useKeymapStore.setState({ keymap: DEFAULT_KEYMAP })
  useProductionStore.getState().setActiveProduction('p1')
  useProductionStore.setState({ pgmInput: 'video_in_0', pvwInput: 'video_in_1' })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  useLookStore.setState({ look: 'classic', askingWhatWasMissing: false })
  useProductionStore.setState(initialProduction, true)
  localStorage.clear()
})

function writes(): unknown[] {
  return vi.mocked(globalThis.fetch).mock.calls.filter(([, init]) => (init?.method ?? 'GET') !== 'GET')
}

describe('switching the look during a live production (OL-118b, #372)', () => {
  it('keeps the production screen on the same production and leaves the production alone over ten switches', () => {
    useLookStore.setState({ look: 'new' })
    render(<MemoryRouter initialEntries={['/studio?production=p1']}><ControllerPage /></MemoryRouter>)
    expect(screen.getByTestId('nl-top-bar').textContent).toContain('Evening news')
    const opened = [...ws.opened]
    expect(opened).toContain('p1')
    vi.mocked(globalThis.fetch).mockClear()

    // Ten switches: five rounds of Back to Classic, then Try the new look.
    for (let round = 1; round <= 5; round++) {
      fireEvent.click(within(screen.getByTestId('nl-top-bar')).getByRole('button', { name: 'Back to Classic' }))

      // Classic's production screen, same production, with the question asked once.
      expect(useLookStore.getState().look).toBe('classic')
      expect(localStorage.getItem(LOOK_STORAGE_KEY)).toBe('classic')
      expect(screen.queryByTestId('nl-top-bar')).toBeNull()
      expect(screen.getByText('Evening news')).toBeTruthy()
      expect(useProductionStore.getState().activeProductionId).toBe('p1')
      expect(screen.getAllByRole('dialog', { name: MISSING_QUESTION })).toHaveLength(1)

      // Close the "what was missing?" question before switching back.
      fireEvent.click(screen.getByRole('button', { name: 'No thanks' }))
      expect(screen.queryByRole('dialog', { name: MISSING_QUESTION })).toBeNull()

      fireEvent.click(screen.getByRole('button', { name: 'Try the new look' }))
      expect(useLookStore.getState().look).toBe('new')
      expect(localStorage.getItem(LOOK_STORAGE_KEY)).toBe('new')
      expect(screen.getAllByTestId('nl-top-bar')).toHaveLength(1)
      expect(screen.getByTestId('nl-top-bar').textContent).toContain('Evening news')
      expect(screen.queryByRole('dialog', { name: MISSING_QUESTION })).toBeNull()
      // Nothing builds up between rounds: the connection is the same one.
      expect(ws.closed).toEqual([])
      expect(ws.opened).toEqual(opened)
    }

    // Nothing reached the production: no controller message, no REST write,
    // and the controller connection was neither closed nor opened again.
    expect(send).not.toHaveBeenCalled()
    expect(writes()).toEqual([])
    expect(ws.closed).toEqual([])
    expect(ws.opened).toEqual(opened)
    // Program and preview as they were.
    expect(useProductionStore.getState().pgmInput).toBe('video_in_0')
    expect(useProductionStore.getState().pvwInput).toBe('video_in_1')
    expect(useProductionsStore.getState().productions[0]?.status).toBe('active')
  })
})
