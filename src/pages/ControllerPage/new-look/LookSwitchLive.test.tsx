// @vitest-environment jsdom
/**
 * Switching the look during a live production (OL-118b, #372): the production
 * screen stays on the same production, and nothing reaches the production —
 * no controller message, no REST write, and the controller connection is not
 * closed or reopened, so program, sound and recording carry on. Switched ten
 * times (five round trips), so nothing builds up from one switch to the next.
 * Back to Classic in the top bar asks nothing afterwards (OL-138, #415).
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
import { LOOK_STORAGE_KEY } from '@/lib/look'
import { CLASSIC_AUDIO_DESKTOP_MIN_CLASS, CLASSIC_CONTROLLER_MIN_WIDTH, CLASSIC_FIXED_COL_DESKTOP_CLASS, ControllerPage } from '../index'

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
  useLookStore.setState({ look: 'classic' })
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

      // Classic's production screen, same production, and no question or dialog (OL-138, #415).
      expect(useLookStore.getState().look).toBe('classic')
      expect(localStorage.getItem(LOOK_STORAGE_KEY)).toBe('classic')
      expect(screen.queryByTestId('nl-top-bar')).toBeNull()
      expect(screen.getByText('Evening news')).toBeTruthy()
      expect(useProductionStore.getState().activeProductionId).toBe('p1')
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(screen.queryByRole('button', { name: 'No thanks' })).toBeNull()

      fireEvent.click(screen.getByRole('button', { name: 'Try the new look' }))
      expect(useLookStore.getState().look).toBe('new')
      expect(localStorage.getItem(LOOK_STORAGE_KEY)).toBe('new')
      expect(screen.getAllByTestId('nl-top-bar')).toHaveLength(1)
      expect(screen.getByTestId('nl-top-bar').textContent).toContain('Evening news')
      expect(screen.queryByRole('dialog')).toBeNull()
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

describe('Classic bottom row with every panel open (OL-139)', () => {
  it('keeps room for at least three source buttons and scrolls sideways instead of squeezing them', () => {
    localStorage.setItem('ol-studio-panels', JSON.stringify({ multiviewer: false, pgm: false, controller: true, audio: true, fx: true, clip: true, pip: true, guests: false }))
    render(<MemoryRouter initialEntries={['/studio?production=p1']}><ControllerPage /></MemoryRouter>)
    const row = document.querySelector<HTMLElement>('.bottom-panel-row')
    if (!row) throw new Error('no bottom row')
    expect(row.className).toContain('overflow-x-auto')
    const controllerColumn = row.firstElementChild as HTMLElement
    expect(within(controllerColumn).getByText('PVW')).toBeTruthy()
    // 40 px label column + three 56 px source buttons + the 224 px transition column, at least.
    expect(CLASSIC_CONTROLLER_MIN_WIDTH).toBeGreaterThanOrEqual(40 + 3 * 56 + 224)
    expect(controllerColumn.style.minWidth).toBe(`${CLASSIC_CONTROLLER_MIN_WIDTH}px`)
    // Looks, Clips, PiP and Audio are all beside it.
    expect(row.children.length).toBe(5)
    // On desktop the fixed columns keep their width (no shrinking) and Audio
    // has a floor, so a too-full row really overflows and scrolls instead of
    // Audio collapsing and Looks/Clips/PiP shrinking. Desktop-only classes, so
    // the <=1024 px `.panel-col-fixed { flex-shrink: 1 }` rule still wins there.
    const fixedCols = Array.from(row.querySelectorAll<HTMLElement>(':scope > .panel-col-fixed'))
    expect(fixedCols).toHaveLength(3)
    for (const col of fixedCols) {
      expect(col.className.split(/\s+/)).toContain(CLASSIC_FIXED_COL_DESKTOP_CLASS)
      expect(col.style.flexShrink).toBe('')
    }
    const audioColumn = row.lastElementChild as HTMLElement
    expect(audioColumn.dataset.testid).toBe('classic-audio-col')
    expect(audioColumn.className.split(/\s+/)).toContain(CLASSIC_AUDIO_DESKTOP_MIN_CLASS)
    expect(CLASSIC_FIXED_COL_DESKTOP_CLASS).toBe('min-[1025px]:shrink-0')
    expect(CLASSIC_AUDIO_DESKTOP_MIN_CLASS).toMatch(/^min-\[1025px\]:min-w-\[(\d+)px\]$/)
    expect(Number(/(\d+)px\]$/.exec(CLASSIC_AUDIO_DESKTOP_MIN_CLASS)![1])).toBeGreaterThanOrEqual(12 + 2 + 20 + 145)
    // The source buttons are there and work.
    send.mockClear()
    fireEvent.click(within(controllerColumn).getAllByRole('button', { name: /CAM 3/ }).find((b) => !b.hasAttribute('disabled'))!)
    expect(send).toHaveBeenCalled()
  })
})
