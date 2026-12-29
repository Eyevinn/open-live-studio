// @vitest-environment jsdom
/**
 * The new-look production screen's ready-made layouts, named panel buttons,
 * top bar and warnings (OL-108b, #326), rendered as the real ControllerPage.
 * Classic keeps its header, icons and banners.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { NEW_LOOK_LAYOUT_KEY, readyLayout, type AreaKey } from '@/lib/panel-layout'
import { useLookStore } from '@/store/look.store'
import { useProductionStore } from '@/store/production.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useSourcesStore } from '@/store/sources.store'
import { useGraphicsStore } from '@/store/graphics.store'
import { useOutputsStore } from '@/store/outputs.store'
import { ControllerPage } from '../index'
import { NEW_LOOK_PANEL_HELP, type PanelHelpKey } from '../panelHelp'

const send = vi.fn()
vi.mock('@/hooks/useWebRTC', () => ({ useWebRTC: vi.fn() }))
vi.mock('@/hooks/useControllerWs', () => ({ useControllerWs: () => send }))
vi.mock('@/lib/sat', () => ({
  authenticateWithOpenLive: vi.fn(() => Promise.resolve()),
  getApiToken: vi.fn(() => Promise.resolve(undefined)),
  wsAuthProtocols: vi.fn(() => undefined),
}))
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, audioApi: { ...actual.audioApi, discoverElements: vi.fn(() => new Promise<never>(() => {})) } }
})

let viewportWidth = 1920

function matches(query: string): boolean {
  const max = /max-width:\s*([\d.]+)px/.exec(query)
  const min = /min-width:\s*([\d.]+)px/.exec(query)
  return (!max || viewportWidth <= Number(max[1])) && (!min || viewportWidth >= Number(min[1]))
}

function production(overrides: Partial<Production> = {}): Production {
  return {
    id: 'p1',
    name: 'Evening news',
    status: 'inactive',
    sources: [],
    graphicAssignments: [],
    outputAssignments: [],
    values: { num_pips: 2 },
    ...overrides,
  }
}

const updateAirTime = vi.fn(() => Promise.resolve())
const updateStatus = vi.fn(() => Promise.resolve())

beforeEach(() => {
  localStorage.clear()
  viewportWidth = 1920
  send.mockClear()
  updateAirTime.mockClear()
  updateStatus.mockClear()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: matches(query), media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(null, { status: 204 }))))
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const size = this.dataset.area ? 600 : 0
    return { x: 0, y: 0, top: 0, left: 0, bottom: size, right: size, width: size, height: size, toJSON: () => ({}) }
  })
  const noop = () => Promise.resolve()
  useProductionsStore.setState({ productions: [production()], pendingStatus: {}, fetchAll: noop, updateAirTime, updateStatus })
  useProductionStore.getState().setActiveProduction('p1')
  useProductionStore.getState().setIdleWarning(null)
  useSourcesStore.setState({ sources: [], fetchAll: noop })
  useGraphicsStore.setState({ fetchAll: noop })
  useOutputsStore.setState({ outputs: [], fetchAll: noop })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  useLookStore.setState({ look: 'classic' })
  useProductionStore.getState().setIdleWarning(null)
  localStorage.clear()
})

function renderPage(look: 'classic' | 'new') {
  useLookStore.setState({ look })
  return render(<MemoryRouter initialEntries={['/?production=p1']}><ControllerPage /></MemoryRouter>)
}

const shownAreas = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>('[data-area]')].map((el) => el.dataset.area as AreaKey)
    .filter((a) => a !== 'videoRow' && a !== 'bottomRow').sort()

const panelButtons = () => within(screen.getByRole('group', { name: 'Panels' }))

function chooseLayout(label: string) {
  const select = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Layout' })
  const option = within(select).getByRole<HTMLOptionElement>('option', { name: label })
  fireEvent.change(select, { target: { value: option.value } })
}

describe('new-look top bar', () => {
  it('shows the production name, named panel buttons, layout, timer, clock and Live mark', () => {
    renderPage('new')
    const bar = screen.getByTestId('nl-top-bar')
    expect(within(bar).getByRole('heading', { name: 'Evening news' })).toBeTruthy()
    expect(panelButtons().getAllByRole('button').map((b) => b.textContent)).toEqual(
      ['Multiviewer', 'PGM', 'Controller', 'PiP', 'Clips', 'Guests', 'Audio', 'Looks'],
    )
    expect(within(bar).getByRole('combobox', { name: 'Layout' })).toBeTruthy()
    expect(within(bar).getByTitle('Local time (server-synced)')).toBeTruthy()
    expect(within(bar).getByRole('button', { name: /Program/ })).toBeTruthy()
    expect(within(bar).getByTestId('nl-live-mark').textContent).toBe('Not live')
  })

  it('keeps one row by letting the production name give way, not by wrapping the buttons (#368 AC3)', () => {
    // Measured in Chromium at 1440 px with the 76 px menu: one 39 px row. This pins the structure
    // that guarantees it: the name has flex-basis 0 with a 6rem minimum (it counts as 6rem when the
    // bar decides whether to wrap, and grows to at most 16rem), truncates, and nothing else shrinks.
    useProductionsStore.setState({ productions: [production({ name: 'Allsvenskan 2026: Malmö FF – AIK, Eleda Stadion' })] })
    renderPage('new')
    const bar = screen.getByTestId('nl-top-bar')
    const name = within(bar).getByRole('heading', { name: 'Allsvenskan 2026: Malmö FF – AIK, Eleda Stadion' })
    expect(name.getAttribute('title')).toBe('Allsvenskan 2026: Malmö FF – AIK, Eleda Stadion')
    for (const cls of ['flex-1', 'min-w-[6rem]', 'max-w-[16rem]', 'truncate']) expect(name.classList).toContain(cls)
    expect(bar.firstElementChild).toBe(name)
    expect(screen.getByRole('group', { name: 'Panels' }).classList).toContain('shrink-0')
    expect(bar.lastElementChild?.classList).toContain('shrink-0')
    expect(bar.lastElementChild?.classList).toContain('ml-auto')
  })

  it('a panel button shows and hides its panel, and says so in aria-pressed', () => {
    const { container } = renderPage('new')
    const pgm = panelButtons().getByRole('button', { name: 'PGM' })
    expect(pgm.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(pgm)
    expect(pgm.getAttribute('aria-pressed')).toBe('false')
    expect(shownAreas(container)).not.toContain('pgm')
    fireEvent.click(pgm)
    expect(shownAreas(container)).toContain('pgm')
  })

  it('a panel can be hidden from its own header', () => {
    const { container } = renderPage('new')
    fireEvent.click(screen.getByRole('button', { name: 'Hide the Controller panel' }))
    expect(shownAreas(container)).not.toContain('controller')
    expect(panelButtons().getByRole('button', { name: 'Controller' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('offers PiP only when the production has PiPs', () => {
    useProductionsStore.setState({ productions: [production({ values: {} })] })
    renderPage('new')
    expect(panelButtons().queryByRole('button', { name: 'PiP' })).toBeNull()
  })

  it('sets the program start time from the timer, as in Classic', () => {
    renderPage('new')
    fireEvent.click(screen.getByRole('button', { name: /^Program/ }))
    const input = screen.getByLabelText<HTMLInputElement>('Program start time')
    fireEvent.change(input, { target: { value: '2027-01-02T20:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Set' }))
    expect(updateAirTime).toHaveBeenCalledWith('p1', new Date('2027-01-02T20:00').toISOString())
  })

  it('on a phone shows no panel buttons and no layout', () => {
    viewportWidth = 375
    renderPage('new')
    expect(screen.queryByRole('group', { name: 'Panels' })).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Layout' })).toBeNull()
  })

  it('Classic keeps its header: no named panel buttons, no layout picker, no new-look timer', () => {
    renderPage('classic')
    expect(screen.queryByTestId('nl-top-bar')).toBeNull()
    expect(screen.queryByRole('group', { name: 'Panels' })).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Layout' })).toBeNull()
    expect(screen.queryByTestId('nl-timer')).toBeNull()
    expect(screen.getByText('LIVE')).toBeTruthy()
  })
})

describe('ready-made layouts', () => {
  it.each([
    ['Solo operator', 'solo', ['audio', 'clip', 'controller', 'guests', 'multiviewer']],
    ['Vision', 'vision', ['clip', 'controller', 'multiviewer', 'pgm']],
    ['Audio', 'audio', ['audio', 'controller', 'multiviewer', 'pgm']],
    ['All panels', 'all', ['audio', 'clip', 'controller', 'fx', 'guests', 'multiviewer', 'pgm']],
  ] as const)('%s shows its panels and is saved', (label, id, areas) => {
    const { container } = renderPage('new')
    chooseLayout(label)
    // PiP is listed in Vision and All panels, but only shown on an active production with PiPs.
    expect(shownAreas(container)).toEqual([...areas])
    const saved = JSON.parse(localStorage.getItem(NEW_LOOK_LAYOUT_KEY) ?? '{}') as { layoutId: string; sizes: unknown }
    expect(saved.layoutId).toBe(id)
    expect(saved.sizes).toEqual(readyLayout(id).sizes)
  })

  it('shows PiP in Vision on an active production with PiPs', () => {
    useProductionsStore.setState({ productions: [production({ status: 'active' })] })
    const { container } = renderPage('new')
    chooseLayout('Vision')
    expect(shownAreas(container)).toContain('pip')
  })

  it('Reset goes back to the chosen layout\'s sizes', () => {
    const { container } = renderPage('new')
    chooseLayout('Audio')
    fireEvent.keyDown(screen.getByRole('separator', { name: 'Resize Controller and Audio' }), { key: 'ArrowRight' })
    expect(container.querySelector<HTMLElement>('[data-area="controller"]')?.style.flex).toBe('610 1 0px')
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
    expect(container.querySelector<HTMLElement>('[data-area="controller"]')?.style.flex).toBe(`${readyLayout('audio').sizes.controller} 1 0px`)
  })

  it('the chosen layout is the same after a reload', () => {
    const first = renderPage('new')
    chooseLayout('Solo operator')
    first.unmount()
    renderPage('new')
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Layout' }).value).toBe('solo')
  })

  it('every panel has its new-look help text (#382)', () => {
    useProductionsStore.setState({ productions: [production({ status: 'active' })] })
    const { container } = renderPage('new')
    chooseLayout('All panels')
    expect(shownAreas(container)).toContain('pip')
    const panels: Array<[string, PanelHelpKey]> = [
      ['Multiviewer', 'multiviewer'], ['Program', 'pgm'], ['Controller', 'controller'], ['Looks', 'looks'],
      ['Clips', 'clips'], ['Guests', 'guests'], ['PiP editor', 'pip'], ['Audio', 'audio'],
    ]
    for (const [name, key] of panels) {
      const button = screen.getByRole('button', { name: `About the ${name} panel` })
      fireEvent.focus(button)
      expect(screen.getByRole('tooltip').textContent).toBe(NEW_LOOK_PANEL_HELP[key])
      fireEvent.blur(button)
      expect(screen.queryByRole('tooltip')).toBeNull()
    }
  })

  it('the Audio layout opens the audio panel in Full; other layouts in Simple (OL-111c)', () => {
    renderPage('new')
    const view = (name: string) => within(screen.getByRole('group', { name: 'Audio view' })).getByRole('button', { name }).getAttribute('aria-pressed')
    chooseLayout('Audio')
    expect(view('Full')).toBe('true')
    chooseLayout('Solo operator')
    expect(view('Simple')).toBe('true')
  })
})

describe('new-look warnings', () => {
  it('shows the idle warning, and Keep active sends KEEP_ALIVE', () => {
    useProductionStore.getState().setIdleWarning({ deadlineMs: Date.now() + 90_000 })
    renderPage('new')
    const banner = screen.getByTestId('nl-idle-warning')
    expect(banner.textContent).toMatch(/goes idle in 1:30/)
    fireEvent.click(within(banner).getByRole('button', { name: 'Keep active' }))
    expect(send).toHaveBeenCalledWith({ type: 'KEEP_ALIVE' })
    expect(screen.queryByTestId('nl-idle-warning')).toBeNull()
  })

  it('shows the stopped-on-error banner, and Restart activates the production', () => {
    useProductionsStore.setState({ productions: [production({ endedReason: 'flow-error', endedError: 'pipeline crashed' })] })
    renderPage('new')
    const banner = screen.getByTestId('flow-error-banner')
    expect(banner.textContent).toContain('pipeline crashed')
    fireEvent.click(within(banner).getByRole('button', { name: 'Restart' }))
    expect(updateStatus).toHaveBeenCalledWith('p1', 'active')
  })

  it('Classic keeps its own idle banner', () => {
    useProductionStore.getState().setIdleWarning({ deadlineMs: Date.now() + 90_000 })
    renderPage('classic')
    expect(screen.queryByTestId('nl-idle-warning')).toBeNull()
    expect(screen.getByText(/will go IDLE in/)).toBeTruthy()
  })
})
