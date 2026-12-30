// @vitest-environment jsdom
/**
 * New-look pop-out windows (OL-114, #317), rendered as the real pages: every
 * panel pops out in the new look, fills its window and shows the warnings; the
 * main window hides a popped-out panel, marks its button and brings it back;
 * the transition is the same in every window; the controller pop-out has the
 * same shortcuts as the main window, the others say they have none. Classic's
 * pop-outs are unchanged.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { useLookStore } from '@/store/look.store'
import { useProductionStore } from '@/store/production.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useSourcesStore } from '@/store/sources.store'
import { useGraphicsStore } from '@/store/graphics.store'
import { useOutputsStore } from '@/store/outputs.store'
import { useKeymapStore } from '@/store/keymap.store'
import { DEFAULT_KEYMAP } from '@/lib/keymap'
import { POP_OUT_AUTO_HIDE_KEY, POP_OUT_PANELS, popOutChannelName, type PopOutMessage } from '@/lib/pop-out'
import { NEW_LOOK_LAYOUT_KEY, READY_LAYOUTS, applyReadyLayout, defaultLayout, type PanelKey } from '@/lib/panel-layout'
import { useToastStore } from '@/store/toast.store'
import { Shell } from '@/components/layout/Shell'
import { TRANSITION_CHANNEL } from './transition-sync'
import { ControllerPage } from '../index'
import { PanePage } from '../../PanePage'

const send = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/useWebRTC', () => ({ useWebRTC: vi.fn() }))
vi.mock('@/hooks/useControllerWs', () => ({ useControllerWs: () => send, hasControllerConnection: () => true }))
vi.mock('@/lib/sat', () => ({
  authenticateWithOpenLive: vi.fn(() => Promise.resolve()),
  getApiToken: vi.fn(() => Promise.resolve(undefined)),
  wsAuthProtocols: vi.fn(() => undefined),
}))
// Shell's session hooks talk to OSC and the backend; the message strip does not need them.
vi.mock('@/hooks/useOscAuth', () => ({ useOscAuth: vi.fn() }))
vi.mock('@/hooks/useConnectionCheck', () => ({ useConnectionCheck: vi.fn() }))
vi.mock('@/hooks/useSessionKeepAlive', () => ({ useSessionKeepAlive: vi.fn() }))
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, audioApi: { ...actual.audioApi, discoverElements: vi.fn(() => new Promise<never>(() => {})) } }
})

const initialProduction = useProductionStore.getState()

function production(overrides: Partial<Production> = {}): Production {
  return {
    id: 'p1',
    name: 'Evening news',
    status: 'active',
    sources: [0, 1, 2].map((i) => ({ sourceId: `cam-${i + 1}`, mixerInput: `video_in_${i}` })),
    graphicAssignments: [],
    outputAssignments: [],
    values: { num_pips: 1 },
    ...overrides,
  } as Production
}

const channels: BroadcastChannel[] = []
function channel(name: string): { bc: BroadcastChannel; received: unknown[] } {
  const bc = new BroadcastChannel(name)
  channels.push(bc)
  const received: unknown[] = []
  bc.onmessage = (event: MessageEvent) => { received.push(event.data) }
  return { bc, received }
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  send.mockClear()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: /min-width/.test(query), media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(null, { status: 204 }))))
  const noop = () => Promise.resolve()
  useProductionsStore.setState({ productions: [production()], pendingStatus: {}, fetchAll: noop, refreshOne: noop } as never)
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
  for (const bc of channels.splice(0)) bc.close()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  useLookStore.setState({ look: 'classic', askingWhatWasMissing: false })
  useProductionStore.setState(initialProduction, true)
  useToastStore.setState({ toasts: [] })
  localStorage.clear()
})

function renderMain() {
  useLookStore.setState({ look: 'new' })
  return render(<MemoryRouter initialEntries={['/?production=p1']}><ControllerPage /></MemoryRouter>)
}

function StudioStandIn() {
  const { search } = useLocation()
  return <p>studio page {search}</p>
}

function renderPane(pane: string, look: 'classic' | 'new' = 'new') {
  useLookStore.setState({ look })
  const query = look === 'new' ? '?production=p1&look=new' : '?production=p1'
  return render(
    <MemoryRouter initialEntries={[`/pane/${pane}${query}`]}>
      <Routes>
        <Route path="/pane/:pane" element={<PanePage />} />
        <Route path="/studio" element={<StudioStandIn />} />
        <Route path="/" element={<p>home</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

const panelButton = (name: string) => within(screen.getByRole('group', { name: 'Panels' })).getByRole('button', { name: new RegExp(`^${name}\\b`) })
// A panel is shown when its own Hide button is there.
const HIDE_LABELS: Partial<Record<PanelKey, string>> = { audio: 'Hide the Audio panel', controller: 'Hide the Controller panel', pgm: 'Hide the program' }
const shown = (panel: PanelKey) => screen.queryByRole('button', { name: HIDE_LABELS[panel] }) !== null
const key = (code: string, opts: KeyboardEventInit = {}) => act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true, ...opts })) })
const keyUp = (code: string, opts: KeyboardEventInit = {}) => act(() => { window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true, ...opts })) })

describe('each panel in its own window', () => {
  it.each(POP_OUT_PANELS)('%s opens alone in the new look, with its own bar and no Pop out', (panel) => {
    renderPane(panel)
    const popOut = screen.getByTestId('nl-pop-out')
    expect(popOut.dataset.panel).toBe(panel)
    expect(screen.getByTestId('nl-pop-out-bar').textContent).toContain('Evening news')
    expect(screen.queryByTestId('nl-top-bar')).toBeNull()
    // The panel is there, with its Hide, and no Pop out inside a pop-out.
    expect(within(popOut).getAllByRole('button', { name: /^Hide/ }).length).toBeGreaterThan(0)
    expect(within(popOut).queryByRole('button', { name: /Pop out/ })).toBeNull()
  })

  it('says if keyboard shortcuts are not active', () => {
    renderPane('audio')
    expect(screen.getByTestId('nl-shortcuts-note').textContent).toBe('Keyboard shortcuts are not active in this window')
    cleanup()
    renderPane('controller')
    expect(screen.getByTestId('nl-shortcuts-note').textContent).toBe('Keyboard shortcuts work here')
  })

  it('shows the idle warning and the stopped-on-error banner in a pop-out', () => {
    useProductionStore.getState().setIdleWarning({ deadlineMs: Date.now() + 90_000 })
    renderPane('pgm')
    expect(screen.getByTestId('nl-idle-warning')).toBeTruthy()
    cleanup()
    useProductionStore.getState().setIdleWarning(null)
    useProductionsStore.setState({ productions: [production({ status: 'inactive', endedReason: 'flow-error', endedError: 'pipeline crashed' })] })
    renderPane('clip')
    expect(screen.getByTestId('flow-error-banner').textContent).toContain('pipeline crashed')
  })

  it('Hide in a pop-out closes the window', () => {
    const close = vi.spyOn(window, 'close').mockImplementation(() => {})
    renderPane('fx')
    fireEvent.click(screen.getByRole('button', { name: 'Hide the Looks panel' }))
    expect(close).toHaveBeenCalled()
  })

  it("Classic's pop-outs have no new-look bar, and Looks, Clips and Guests do not pop out", () => {
    renderPane('audio', 'classic')
    expect(screen.queryByTestId('nl-pop-out')).toBeNull()
    expect(screen.getByText('Audio')).toBeTruthy()
    cleanup()
    // No Classic window for Looks: the production's Studio page instead (OL-118b, #372).
    renderPane('fx', 'classic')
    expect(screen.getByText('studio page ?production=p1')).toBeTruthy()
  })
})

describe('switching the look in a pop-out window (OL-118b, #372)', () => {
  it.each(POP_OUT_PANELS)('the %s pop-out bar has Back to Classic', (panel) => {
    renderPane(panel)
    expect(within(screen.getByTestId('nl-pop-out-bar')).getByRole('button', { name: 'Back to Classic' })).toBeTruthy()
  })

  it.each(['multiviewer', 'pgm', 'controller', 'pip', 'audio'] as const)(
    'Back to Classic in the %s pop-out keeps the same panel and production, and sends nothing',
    (panel) => {
      const fetchSpy = vi.mocked(globalThis.fetch)
      fetchSpy.mockClear()
      renderPane(panel)
      fireEvent.click(screen.getByRole('button', { name: 'Back to Classic' }))
      expect(useLookStore.getState().look).toBe('classic')
      expect(screen.queryByTestId('nl-pop-out')).toBeNull()
      expect(screen.queryByText('home')).toBeNull()
      expect(screen.queryByText(/studio page/)).toBeNull()
      // The Classic window of the same panel, with the optional question and the way back.
      expect(screen.getByRole('dialog', { name: 'What was missing in the new look?' })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Try the new look' })).toBeTruthy()
      expect(useProductionStore.getState().activeProductionId).toBe('p1')
      expect(send).not.toHaveBeenCalled()
      expect(fetchSpy.mock.calls.filter(([, init]) => (init?.method ?? 'GET') !== 'GET')).toEqual([])
    },
  )

  it.each(['fx', 'clip', 'guests'] as const)('Back to Classic in the %s pop-out opens the same production in Classic', (panel) => {
    renderPane(panel)
    fireEvent.click(screen.getByRole('button', { name: 'Back to Classic' }))
    expect(screen.getByText('studio page ?production=p1')).toBeTruthy()
    expect(send).not.toHaveBeenCalled()
  })

  it('Try the new look in a Classic pop-out opens the same panel in the new look', () => {
    renderPane('audio', 'classic')
    fireEvent.click(screen.getByRole('button', { name: 'Try the new look' }))
    expect(useLookStore.getState().look).toBe('new')
    expect(screen.getByTestId('nl-pop-out').dataset.panel).toBe('audio')
    expect(screen.getByTestId('nl-pop-out-bar').textContent).toContain('Evening news')
    expect(send).not.toHaveBeenCalled()
  })
})

describe('Pop out in the main window', () => {
  it.each([
    ['Looks', 'Pop out the Looks panel', 'fx'],
    ['Clips', 'Pop out the Clips panel', 'clip'],
    ['Guests', 'Pop out the Guests panel', 'guests'],
    ['Audio', 'Pop out the Audio panel', 'audio'],
  ])('%s opens in the new look', (label, button, pane) => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    renderMain()
    if (panelButton(label).getAttribute('aria-pressed') !== 'true') fireEvent.click(panelButton(label))
    fireEvent.click(screen.getByRole('button', { name: button }))
    expect(open).toHaveBeenCalledWith(`/pane/${pane}?production=p1&look=new`, '_blank', 'noopener')
  })
})

describe('a popped-out panel in the main window', () => {
  const opened = (panel: PanelKey, windowId = 'w1'): PopOutMessage => ({ type: 'opened', windowId, panel })
  const closed = (panel: PanelKey, windowId = 'w1'): PopOutMessage => ({ type: 'closed', windowId, panel })

  it('hides, is marked on its button, and comes back when the pop-out closes', async () => {
    renderMain()
    const { bc } = channel(popOutChannelName('p1'))
    expect(shown('audio')).toBe(true)

    bc.postMessage(opened('audio'))
    await waitFor(() => expect(panelButton('Audio').getAttribute('aria-pressed')).toBe('false'))
    expect(shown('audio')).toBe(false)
    expect(panelButton('Audio').textContent).toContain('open in another window')
    expect(panelButton('Audio').title).toBe('Audio is open in another window')

    bc.postMessage(closed('audio'))
    await waitFor(() => expect(panelButton('Audio').getAttribute('aria-pressed')).toBe('true'))
    expect(shown('audio')).toBe(true)
    expect(panelButton('Audio').textContent).toBe('Audio')
  })

  it('can be turned on again while the pop-out stays open; closing it then changes nothing', async () => {
    renderMain()
    const { bc } = channel(popOutChannelName('p1'))
    bc.postMessage(opened('controller'))
    await waitFor(() => expect(panelButton('Controller').getAttribute('aria-pressed')).toBe('false'))

    fireEvent.click(panelButton('Controller'))
    expect(shown('controller')).toBe(true)
    expect(panelButton('Controller').textContent).toContain('open in another window')

    // Hidden by hand afterwards: closing the pop-out does not bring it back.
    fireEvent.click(panelButton('Controller'))
    bc.postMessage(closed('controller'))
    await waitFor(() => expect(panelButton('Controller').textContent).toBe('Controller'))
    expect(panelButton('Controller').getAttribute('aria-pressed')).toBe('false')
  })

  it('stays in both places with automatic hiding off, and the setting is remembered', async () => {
    renderMain()
    fireEvent.click(screen.getByRole('button', { name: 'Pop-outs hide here' }))
    expect(screen.getByRole('button', { name: 'Pop-outs stay here' }).getAttribute('aria-pressed')).toBe('false')
    expect(localStorage.getItem(POP_OUT_AUTO_HIDE_KEY)).toBe('false')

    const { bc } = channel(popOutChannelName('p1'))
    bc.postMessage(opened('pgm'))
    await waitFor(() => expect(panelButton('PGM').textContent).toContain('open in another window'))
    expect(panelButton('PGM').getAttribute('aria-pressed')).toBe('true')
    expect(shown('pgm')).toBe(true)
  })

  // Hidden by a pop-out at render time only (review W1): the saved layout still says the panel is on.
  const savedPanel = (panel: PanelKey) =>
    (JSON.parse(localStorage.getItem(NEW_LOOK_LAYOUT_KEY) ?? 'null') as { panels?: Partial<Record<PanelKey, boolean>> } | null)?.panels?.[panel]

  it('never changes the saved layout', async () => {
    renderMain()
    const { bc } = channel(popOutChannelName('p1'))
    bc.postMessage(opened('audio'))
    await waitFor(() => expect(panelButton('Audio').getAttribute('aria-pressed')).toBe('false'))
    expect(savedPanel('audio')).not.toBe(false)
    bc.postMessage(closed('audio'))
    await waitFor(() => expect(panelButton('Audio').getAttribute('aria-pressed')).toBe('true'))
    expect(savedPanel('audio')).not.toBe(false)
  })

  it('still comes back after the main window was reloaded while the pop-out was open', async () => {
    renderMain()
    const { bc } = channel(popOutChannelName('p1'))
    bc.postMessage(opened('audio'))
    await waitFor(() => expect(panelButton('Audio').getAttribute('aria-pressed')).toBe('false'))
    cleanup()

    renderMain()
    // The reloaded window asks which pop-outs are open; the answer hides the panel again.
    bc.postMessage({ type: 'heartbeat', windowId: 'w1', panel: 'audio' } satisfies PopOutMessage)
    await waitFor(() => expect(panelButton('Audio').textContent).toContain('open in another window'))
    expect(panelButton('Audio').getAttribute('aria-pressed')).toBe('false')
    bc.postMessage(closed('audio'))
    await waitFor(() => expect(panelButton('Audio').getAttribute('aria-pressed')).toBe('true'))
    expect(shown('audio')).toBe(true)
  })

  it('comes back in a new main tab opened while the pop-out was open', async () => {
    renderMain()
    const { bc } = channel(popOutChannelName('p1'))
    bc.postMessage(opened('audio'))
    await waitFor(() => expect(panelButton('Audio').getAttribute('aria-pressed')).toBe('false'))
    // The first tab closes; a new tab has its own (empty) sessionStorage and only the saved layout.
    cleanup()
    sessionStorage.clear()

    renderMain()
    bc.postMessage({ type: 'heartbeat', windowId: 'w1', panel: 'audio' } satisfies PopOutMessage)
    await waitFor(() => expect(panelButton('Audio').getAttribute('aria-pressed')).toBe('false'))
    bc.postMessage(closed('audio'))
    await waitFor(() => expect(panelButton('Audio').getAttribute('aria-pressed')).toBe('true'))
    expect(shown('audio')).toBe(true)
  })

  it('is shown in a new main tab opened after the pop-out closed with no main window open', async () => {
    renderMain()
    const { bc } = channel(popOutChannelName('p1'))
    bc.postMessage(opened('audio'))
    await waitFor(() => expect(panelButton('Audio').getAttribute('aria-pressed')).toBe('false'))
    cleanup()
    sessionStorage.clear()
    // The pop-out closes while no main window is listening.
    bc.postMessage(closed('audio'))

    renderMain()
    expect(panelButton('Audio').getAttribute('aria-pressed')).toBe('true')
    expect(shown('audio')).toBe(true)
  })

  it('a panel turned on again by hand hides again on the next pop-out', async () => {
    renderMain()
    const { bc } = channel(popOutChannelName('p1'))
    bc.postMessage(opened('controller'))
    await waitFor(() => expect(panelButton('Controller').getAttribute('aria-pressed')).toBe('false'))
    fireEvent.click(panelButton('Controller'))
    expect(shown('controller')).toBe(true)
    bc.postMessage(closed('controller'))
    await waitFor(() => expect(panelButton('Controller').textContent).toBe('Controller'))
    expect(shown('controller')).toBe(true)

    bc.postMessage(opened('controller', 'w2'))
    await waitFor(() => expect(panelButton('Controller').getAttribute('aria-pressed')).toBe('false'))
    expect(shown('controller')).toBe(false)
  })

  it('a pop-out that stops answering counts as closed', async () => {
    renderMain()
    const { bc } = channel(popOutChannelName('p1'))
    bc.postMessage(opened('audio'))
    await waitFor(() => expect(panelButton('Audio').getAttribute('aria-pressed')).toBe('false'))
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + 60_000)
    await waitFor(() => expect(panelButton('Audio').getAttribute('aria-pressed')).toBe('true'), { timeout: 4000 })
  })
})

describe('the pop-out window tells the others', () => {
  it('says opened, answers a query, and says closed when it goes', async () => {
    const { bc, received } = channel(popOutChannelName('p1'))
    renderPane('guests')
    await waitFor(() => expect(received).toContainEqual(expect.objectContaining({ type: 'opened', panel: 'guests' })))
    bc.postMessage({ type: 'query' })
    await waitFor(() => expect(received).toContainEqual(expect.objectContaining({ type: 'heartbeat', panel: 'guests' })))
    cleanup()
    await waitFor(() => expect(received).toContainEqual(expect.objectContaining({ type: 'closed', panel: 'guests' })))
  })
})

describe('the same transition in every window', () => {
  it('a change in another window changes the transition button here', async () => {
    renderMain()
    const { bc } = channel(TRANSITION_CHANNEL)
    expect(screen.getByTestId('nl-transition-button').textContent).toContain('Fade 1 s')
    bc.postMessage({ type: 'transition', transitionType: 'dip_to_black', durationMs: 2000 })
    await waitFor(() => expect(screen.getByTestId('nl-transition-button').textContent).toContain('Dip to black 2 s'))
  })

  it('a change here is sent to the other windows, and a new window gets the current choice', async () => {
    renderMain()
    const { bc, received } = channel(TRANSITION_CHANNEL)
    fireEvent.click(within(screen.getByRole('group', { name: 'Transition type' })).getByRole('button', { name: 'Wipe left' }))
    await waitFor(() => expect(received).toContainEqual({ type: 'transition', transitionType: 'wipe_left', durationMs: 1000 }))
    received.length = 0
    bc.postMessage({ type: 'query' })
    await waitFor(() => expect(received).toContainEqual({ type: 'transition', transitionType: 'wipe_left', durationMs: 1000 }))
  })

  it('what each window shows stays its own', () => {
    renderMain()
    fireEvent.click(screen.getByRole('button', { name: 'Full' }))
    // Simple/Full is a view choice: nothing is sent to the other windows for it.
    expect(screen.getByRole('button', { name: 'Full' }).getAttribute('aria-pressed')).toBe('true')
  })
})

describe('keyboard shortcuts', () => {
  const sequences: Array<[string, () => void]> = [
    ['Space (Take)', () => key('Space')],
    ['Enter (transition)', () => key('Enter')],
    ['3 (next)', () => key('Digit3')],
    ['Shift+3 (cut to air)', () => key('Digit3', { shiftKey: true })],
    ['F held (Fade to black)', () => {
      key('KeyF')
      key('KeyF', { repeat: true })
      act(() => { vi.advanceTimersByTime(600) })
      keyUp('KeyF')
    }],
  ]

  it.each(sequences)('%s does the same in the controller pop-out as in the main window', (_name, press) => {
    vi.useFakeTimers()
    renderMain()
    press()
    const inMain = send.mock.calls.map(([m]) => m)
    expect(inMain.length).toBeGreaterThan(0)

    cleanup()
    send.mockClear()
    useProductionStore.setState({ pgmInput: 'video_in_0', pvwInput: 'video_in_1', isFtb: false, ftbActive: undefined } as never)
    renderPane('controller')
    press()
    expect(send.mock.calls.map(([m]) => m)).toEqual(inMain)
  })

  // OL-123b (#367): a pop-out is a fresh window with an empty store; the server's
  // connect-time FTB_STATE must survive the pane picking its production.
  it.each(['new', 'classic'] as const)('a %s controller pop-out opened while black shows it', (look) => {
    useProductionStore.setState(initialProduction, true)
    renderPane('controller', look)
    expect(useProductionStore.getState().activeProductionId).toBe('p1')
    act(() => { useProductionStore.getState().applyFtbState(true) })
    act(() => { useProductionsStore.setState({ productions: [production()] }) })
    expect(useProductionStore.getState().ftbActive).toBe(true)
    if (look === 'new') expect(screen.getByTestId('nl-ftb').textContent).toContain('Black on air')
    else expect(screen.getByRole('button', { name: 'FTB' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('other pop-outs ignore the shortcuts', () => {
    renderPane('audio')
    key('Space')
    key('Digit3', { shiftKey: true })
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'CUT' }))
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'TAKE' }))
  })
})

/**
 * OL-133 (#398): Studio's messages and the "what was missing?" question never
 * cover a control. jsdom does no layout, so the overlap check is structural: a
 * message or the question is its own row in the page flow (no fixed, absolute
 * or sticky positioning on it or anything above it), it comes before the
 * controls in the same column and so pushes them down, and no control is
 * inside it. That holds whatever the window size, checked at both sizes from
 * the issue.
 */
describe('messages and the question never cover a control (OL-133, #398)', () => {
  const SIZES = [[1495, 776], [800, 600]] as const
  const FLOATING = /(^|\s)(fixed|absolute|sticky)(\s|$)/

  function setWindowSize(width: number, height: number) {
    vi.stubGlobal('innerWidth', width)
    vi.stubGlobal('innerHeight', height)
    vi.stubGlobal('matchMedia', (query: string) => {
      const min = /min-width:\s*(\d+)px/.exec(query)
      const max = /max-width:\s*(\d+)px/.exec(query)
      const matches = (min ? width >= Number(min[1]) : true) && (max ? width <= Number(max[1]) : true)
      return { matches, media: query, addEventListener: () => {}, removeEventListener: () => {} }
    })
  }

  /** Three messages at once, one that goes by itself and two that stay until closed. */
  function threeMessages() {
    act(() => {
      const toasts = useToastStore.getState()
      toasts.upsertToastByTag('audio-stream', 'Audio stream not applied', 'error', {
        persistent: true, issues: ['audio stream 4 is not in the feed, using stream 1'],
      })
      toasts.addToast('Guest dropped')
      toasts.upsertToastByTag('ws', 'Controller connection lost', 'error', { persistent: true, onReconnect: () => Promise.resolve() })
    })
  }

  /** In the flow: neither it nor anything above it floats. */
  function expectInFlow(el: HTMLElement) {
    for (let node: HTMLElement | null = el; node; node = node.parentElement) {
      expect(node.className.toString(), `${node.tagName} above the strip`).not.toMatch(FLOATING)
    }
  }

  /** `first` is a row before `controls` in the same column, and holds none of its buttons. */
  function expectPushesDown(first: HTMLElement, controls: HTMLElement) {
    expect(first.contains(controls)).toBe(false)
    expect(controls.contains(first)).toBe(false)
    expect(first.compareDocumentPosition(controls) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(first).queryAllByRole('button').every((b) => ['Dismiss', 'Reconnect', 'No thanks', 'Open a GitHub issue'].includes(b.getAttribute('aria-label') ?? b.textContent ?? ''))).toBe(true)
    expect(within(controls).getAllByRole('button').length).toBeGreaterThan(0)
  }

  it.each(SIZES)('in the new-look controller pop-out at %ix%i: three messages sit above the controls, and close', (w, h) => {
    setWindowSize(w, h)
    renderPane('controller')
    threeMessages()

    const strips = screen.getAllByRole('region', { name: 'Messages' })
    expect(strips).toHaveLength(1)
    const strip = strips[0]!
    expectInFlow(strip)
    const panel = screen.getByTestId('nl-pop-out')
    expectPushesDown(strip, panel)
    // Under the window's bar, not over it.
    expect(screen.getByTestId('nl-pop-out-bar').compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Take, the transition, Fade to black and the graphics are all in the panel, none in the strip.
    for (const name of [/^AUTO$/, /^FTB$|Fade to black/]) {
      const buttons = within(panel).queryAllByRole('button', { name })
      for (const b of buttons) expect(strip.contains(b)).toBe(false)
    }

    // Readable and closable, each one, the ones that stay too.
    expect(within(strip).getAllByTestId('message')).toHaveLength(3)
    expect(strip.textContent).toContain('audio stream 4 is not in the feed, using stream 1')
    for (let left = 2; left >= 0; left--) {
      fireEvent.click(within(strip).getAllByRole('button', { name: 'Dismiss' })[0]!)
      if (left > 0) expect(within(screen.getByRole('region', { name: 'Messages' })).getAllByTestId('message')).toHaveLength(left)
    }
    expect(screen.queryByRole('region', { name: 'Messages' })).toBeNull()
  })

  it.each(SIZES)('in the new-look audio pop-out at %ix%i: messages sit above the faders and channel buttons', (w, h) => {
    setWindowSize(w, h)
    renderPane('audio')
    threeMessages()
    const strip = screen.getByRole('region', { name: 'Messages' })
    expectInFlow(strip)
    const panel = screen.getByTestId('nl-pop-out')
    expectPushesDown(strip, panel)
    for (const control of [...within(panel).queryAllByRole('slider'), ...within(panel).getAllByRole('button')]) {
      expect(strip.contains(control)).toBe(false)
    }
  })

  it.each(READY_LAYOUTS.map((l) => [l.label, l.id] as const))(
    'on the new-look production screen (%s): one strip, above the page, not over the controller',
    (_label, id) => {
      setWindowSize(1495, 776)
      localStorage.setItem(NEW_LOOK_LAYOUT_KEY, JSON.stringify(applyReadyLayout(defaultLayout(), id)))
      useLookStore.setState({ look: 'new' })
      render(
        <MemoryRouter initialEntries={['/studio?production=p1']}>
          <Routes>
            <Route element={<Shell />}>
              <Route path="/studio" element={<ControllerPage />} />
            </Route>
          </Routes>
        </MemoryRouter>,
      )
      threeMessages()
      // Shell's is the only one: the page inside it does not render a second.
      const strips = screen.getAllByRole('region', { name: 'Messages' })
      expect(strips).toHaveLength(1)
      expectInFlow(strips[0]!)
      const page = screen.getByRole('main')
      expectPushesDown(strips[0]!, page)
      expect(page.contains(screen.getByTestId('nl-top-bar'))).toBe(true)
    },
  )

  it.each(SIZES)('in the Classic controller pop-out at %ix%i: "what was missing?" sits between the bar and AUTO / FTB', (w, h) => {
    setWindowSize(w, h)
    renderPane('controller')
    fireEvent.click(screen.getByRole('button', { name: 'Back to Classic' }))

    const question = screen.getByRole('dialog', { name: 'What was missing in the new look?' })
    expectInFlow(question)
    const auto = screen.getByRole('button', { name: 'AUTO' })
    const ftb = screen.getByRole('button', { name: 'FTB' })
    expect(question.contains(auto)).toBe(false)
    expect(question.contains(ftb)).toBe(false)
    // The bar, then the question, then the controls: the question pushes them down.
    const toggle = screen.getByRole('button', { name: 'Try the new look' })
    expect(toggle.compareDocumentPosition(question) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(question.compareDocumentPosition(auto) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(question.compareDocumentPosition(ftb) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(question.contains(toggle)).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'No thanks' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: 'AUTO' })).toBeTruthy()
  })

  it('on the Classic production screen: "what was missing?" sits under the header, above the controller', () => {
    setWindowSize(1495, 776)
    renderMain()
    fireEvent.click(screen.getByRole('button', { name: 'Back to Classic' }))
    const question = screen.getByRole('dialog', { name: 'What was missing in the new look?' })
    expectInFlow(question)
    for (const name of ['AUTO', 'FTB']) {
      for (const b of screen.queryAllByRole('button', { name })) {
        expect(question.contains(b)).toBe(false)
        expect(question.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      }
    }
  })

  it('the Classic controller pane sizes itself again when the question takes room, not only on a window resize', () => {
    const observed: Element[] = []
    const callbacks: ResizeObserverCallback[] = []
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb: ResizeObserverCallback) { callbacks.push(cb) }
      observe(el: Element) { observed.push(el) }
      unobserve() {}
      disconnect() {}
    })
    renderPane('controller', 'classic')
    const auto = screen.getByRole('button', { name: 'AUTO' })
    // The pane that holds AUTO is watched for its own size.
    expect(observed.some((el) => el.contains(auto))).toBe(true)
    expect(callbacks.length).toBeGreaterThan(0)
  })
})
