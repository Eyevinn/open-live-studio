// @vitest-environment jsdom
/**
 * New-look controller (OL-109a, #334), rendered as the real ControllerPage:
 * one set of source buttons, Shift+click and the PGM row with the same command
 * as Shift+number, the transition button, the hold for Fade to black, DSK names,
 * the settings, and Classic's controller unchanged. The buttons and the PGM
 * row follow the multiviewer's grid when the production reports one (OL-109b,
 * #335).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { useLookStore } from '@/store/look.store'
import { useProductionStore, type PipConfig } from '@/store/production.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useSourcesStore } from '@/store/sources.store'
import { useGraphicsStore } from '@/store/graphics.store'
import { useOutputsStore } from '@/store/outputs.store'
import { useGuestsStore } from '@/store/guests.store'
import { useKeymapStore } from '@/store/keymap.store'
import { DEFAULT_KEYMAP, type Keymap } from '@/lib/keymap'
import type { MultiviewGrid, MultiviewLayout } from '@/lib/controller-grid'
import { MIN_SIZES } from '@/lib/panel-layout'
import { pairedBottomRowMin } from '@/lib/paired-controller-height'
import { CONTROLLER_SETTINGS_KEY, TRANSITION_NAMES } from './controller-settings'
import { TRANSITION_TYPES } from '../TransitionPanel'
import { ControllerPage } from '../index'

const send = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/useWebRTC', () => ({ useWebRTC: vi.fn() }))
vi.mock('@/hooks/useControllerWs', () => ({ useControllerWs: () => send }))
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, audioApi: { ...actual.audioApi, discoverElements: vi.fn(() => new Promise<never>(() => {})) } }
})

const initialProduction = useProductionStore.getState()
const initialGuests = useGuestsStore.getState()
const noBgPip: PipConfig = { bg: null, zones: [{ rect: { x: 0, y: 0, w: 0.3, h: 0.3 }, capacity: null, sources: [0] }], transforms: {} }

function production(count: number, overrides: Partial<Production> = {}): Production {
  return {
    id: 'p1',
    name: 'Show',
    status: 'active',
    sources: Array.from({ length: count }, (_, i) => ({ sourceId: `cam-${i + 1}`, mixerInput: `video_in_${i}` })),
    graphicAssignments: [{ graphicId: 'g1', dskInput: 'dsk_in_0' }],
    outputAssignments: [],
    ...overrides,
  } as Production
}

function setup(count = 3, overrides: Partial<Production> = {}) {
  useProductionsStore.setState({ productions: [production(count, overrides)] })
  useSourcesStore.setState({
    sources: Array.from({ length: count }, (_, i) => ({ id: `cam-${i + 1}`, name: `Cam ${i + 1}`, address: '', streamType: 'srt', status: 'active' })),
  } as Partial<ReturnType<typeof useSourcesStore.getState>>)
  useProductionStore.getState().setActiveProduction('p1')
  useProductionStore.setState({ pgmInput: 'video_in_0', pvwInput: 'video_in_1' })
}

beforeEach(() => {
  localStorage.clear()
  send.mockClear()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: /min-width/.test(query), media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  // No real network: TimerBar's server-time ping (and anything else that reaches fetch) answers at once, so no request
  // is still pending when the file's jsdom environment is torn down (the CI "window is not defined" errors).
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(null, { status: 204 }))))
  const noop = () => Promise.resolve()
  useProductionsStore.setState({ fetchAll: noop, refreshOne: noop } as never)
  useSourcesStore.setState({ fetchAll: noop })
  useGraphicsStore.setState({ graphics: [{ id: 'g1', name: 'Lower third' }] as never, fetchAll: noop })
  useOutputsStore.setState({ outputs: [], fetchAll: noop })
  useKeymapStore.setState({ keymap: DEFAULT_KEYMAP })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  useLookStore.setState({ look: 'classic' })
  useProductionStore.setState(initialProduction, true)
  useGuestsStore.setState(initialGuests, true)
  localStorage.clear()
})

function renderPage(look: 'classic' | 'new' = 'new') {
  useLookStore.setState({ look })
  return render(<MemoryRouter initialEntries={['/?production=p1']}><ControllerPage /></MemoryRouter>)
}

const sourceRow = () => screen.getByTestId('nl-source-buttons')
const sourceButton = (name: string) => within(sourceRow()).getByRole('button', { name: new RegExp(`^${name}\\b`) })
const sentTypes = () => send.mock.calls.map(([m]) => (m as { type: string }).type)
const lastSent = () => send.mock.calls.at(-1)?.[0] as Record<string, unknown> | undefined
const key = (code: string, opts: KeyboardEventInit = {}) => act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true, ...opts })) })
const keyUp = (code: string, opts: KeyboardEventInit = {}) => act(() => { window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true, ...opts })) })

describe('source buttons', () => {
  it('shows each source once, with On air and Next, and no separate PGM and PVW rows', () => {
    setup()
    renderPage()
    expect(within(sourceRow()).getAllByRole('button')).toHaveLength(3)
    expect(sourceButton('Cam 1').textContent).toContain('On air')
    expect(sourceButton('Cam 2').textContent).toContain('Next')
    expect(screen.queryByTestId('nl-pgm-row')).toBeNull()
    expect(screen.queryByText('OVL')).toBeNull()
  })

  it('puts a clicked source next, and on air after Take', () => {
    setup()
    renderPage()
    fireEvent.click(sourceButton('Cam 3'))
    expect(lastSent()).toEqual({ type: 'SET_PVW', mixerInput: 'video_in_2' })
    expect(sourceButton('Cam 3').getAttribute('data-state')).toBe('next')
    fireEvent.click(screen.getByRole('button', { name: /^Take/ }))
    expect(lastSent()).toMatchObject({ type: 'CUT', mixerInput: 'video_in_2' })
    expect(sourceButton('Cam 3').getAttribute('data-state')).toBe('onAir')
  })

  it('does not let the source on air be put next', () => {
    setup()
    renderPage()
    expect((sourceButton('Cam 1') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(sourceButton('Cam 1'))
    expect(send).not.toHaveBeenCalled()
  })

  it('shows both when the source on air is also in preview', () => {
    setup()
    useProductionStore.setState({ pvwInput: 'video_in_0' })
    renderPage()
    expect(sourceButton('Cam 1').textContent).toContain('On air · Next')
    expect(sourceButton('Cam 1').getAttribute('data-state')).toBe('onAir next')
  })

  it('follows a take or a preview change from another client', () => {
    setup()
    renderPage()
    act(() => { useProductionStore.setState({ pgmInput: 'video_in_2', pvwInput: 'video_in_0' }) })
    expect(sourceButton('Cam 3').getAttribute('data-state')).toBe('onAir')
    expect(sourceButton('Cam 1').getAttribute('data-state')).toBe('next')
  })

  it('places few sources in one row, and more in even rows', () => {
    setup(3)
    const { unmount } = renderPage()
    expect(sourceRow().getAttribute('data-rows')).toBe('1')
    unmount()
    setup(12)
    useProductionStore.setState({ pips: [noBgPip] })
    renderPage()
    expect(within(sourceRow()).getAllByRole('button')).toHaveLength(13)
    expect([sourceRow().getAttribute('data-rows'), sourceRow().getAttribute('data-cols')]).toEqual(['3', '5'])
  })

  it('shows the number key on sources 1 to 9 only', () => {
    setup(10)
    renderPage()
    expect(within(sourceButton('Cam 2')).getByTitle('Key 2')).toBeTruthy()
    expect(within(sourceButton('Cam 10')).queryByTitle(/^Key/)).toBeNull()
  })
})

/** A grid as open-live reports it (OL-121): the inputs in tile order, then `pips` PiP tiles. */
function mvGrid(layout: MultiviewLayout, rows: number, cols: number, count: number, pips = 0): MultiviewGrid {
  return {
    layout,
    rows,
    cols,
    inputs: count,
    pips,
    order: 'inputs-then-pips',
    tiles: [
      ...Array.from({ length: count }, (_, i) => ({ kind: 'input' as const, mixerInput: `video_in_${i}` })),
      ...Array.from({ length: pips }, (_, pip) => ({ kind: 'pip' as const, pip })),
    ],
  }
}

/** Row and column of the button named `name` in a button row, counting empty cells. */
function cellOf(row: HTMLElement, name: string): [number, number] {
  const cols = Number(row.getAttribute('data-cols'))
  // Not \b: a PiP's name runs into its badge ("PiP 1No background").
  const button = within(row).getByRole('button', { name: new RegExp(`^${name}(?!\\d)`) })
  const i = Array.from(row.children).indexOf(button)
  return [Math.floor(i / cols), i % cols]
}
const gridOf = (row: HTMLElement) => [row.getAttribute('data-rows'), row.getAttribute('data-cols')]
const names = (count: number, pips: number) => [
  ...Array.from({ length: count }, (_, i) => `Cam ${i + 1}`),
  ...Array.from({ length: pips }, (_, i) => `PiP ${i + 1}`),
]

describe('the multiviewer\'s grid (OL-109b)', () => {
  const cases: Array<{ name: string; count: number; pips: number; layout: MultiviewLayout; rows: number; cols: number }> = [
    { name: '3 sources, Standard', count: 3, pips: 0, layout: 'standard', rows: 1, cols: 3 },
    { name: '3 sources, Large', count: 3, pips: 0, layout: 'large', rows: 2, cols: 2 },
    { name: '12 sources, Standard', count: 12, pips: 0, layout: 'standard', rows: 2, cols: 8 },
    { name: '12 sources, Large', count: 12, pips: 0, layout: 'large', rows: 3, cols: 4 },
    { name: '12 sources and a PiP, Standard', count: 12, pips: 1, layout: 'standard', rows: 2, cols: 7 },
    { name: '12 sources and a PiP, Large', count: 12, pips: 1, layout: 'large', rows: 4, cols: 4 },
  ]

  it.each(cases)('$name: the buttons and the PGM row have the tiles\' rows, columns and order', ({ count, pips, layout, rows, cols }) => {
    localStorage.setItem(CONTROLLER_SETTINGS_KEY, JSON.stringify({ showPgmRow: true }))
    setup(count, { multiviewGrid: mvGrid(layout, rows, cols, count, pips) })
    if (pips > 0) useProductionStore.setState({ pips: Array.from({ length: pips }, () => noBgPip) })
    renderPage()
    const pgmRow = screen.getByTestId('nl-pgm-row')
    expect(sourceRow().getAttribute('data-placement')).toBe('multiview')
    expect(gridOf(sourceRow())).toEqual([String(rows), String(cols)])
    expect(gridOf(pgmRow)).toEqual([String(rows), String(cols)])
    expect(sourceRow().style.gridTemplateColumns).toBe(`repeat(${cols}, minmax(0, 1fr))`)
    expect(pgmRow.style.gridTemplateColumns).toBe(`repeat(${cols}, minmax(0, 1fr))`)
    // Same rows in both, PGM row on (OL-127, #374).
    expect(sourceRow().style.gridTemplateRows).toBe(`repeat(${rows}, minmax(32px, 1fr))`)
    expect(pgmRow.style.gridTemplateRows).toBe(`repeat(${rows}, minmax(32px, 1fr))`)
    names(count, pips).forEach((name, tile) => {
      const at: [number, number] = [Math.floor(tile / cols), tile % cols]
      expect(cellOf(sourceRow(), name)).toEqual(at)
      expect(cellOf(pgmRow, name)).toEqual(at)
    })
  })

  it('places the buttons in the tiles\' order and leaves an unassigned tile empty', () => {
    const grid: MultiviewGrid = {
      layout: 'large', rows: 2, cols: 2, inputs: 4, pips: 0, order: 'inputs-then-pips',
      tiles: [
        { kind: 'input', mixerInput: 'video_in_2' },
        { kind: 'input', mixerInput: null },
        { kind: 'input', mixerInput: 'video_in_0' },
        { kind: 'input', mixerInput: 'video_in_1' },
      ],
    }
    setup(3, { multiviewGrid: grid })
    renderPage()
    expect(cellOf(sourceRow(), 'Cam 3')).toEqual([0, 0])
    expect(cellOf(sourceRow(), 'Cam 1')).toEqual([1, 0])
    expect(cellOf(sourceRow(), 'Cam 2')).toEqual([1, 1])
    expect(sourceRow().children[1]?.getAttribute('aria-hidden')).toBe('true')
    // The number keys stay in bus order.
    expect(within(sourceButton('Cam 3')).getByTitle('Key 3')).toBeTruthy()
  })

  it('falls back to its own placement when the production reports no grid', () => {
    setup(12, { multiviewGrid: null })
    useProductionStore.setState({ pips: [noBgPip] })
    renderPage()
    expect(sourceRow().getAttribute('data-placement')).toBe('own')
    expect(gridOf(sourceRow())).toEqual(['3', '5'])
    expect(cellOf(sourceRow(), 'PiP 1')).toEqual([2, 2])
  })

  it('falls back when a source has no tile in the grid', () => {
    setup(4, { multiviewGrid: mvGrid('large', 2, 2, 3) })
    renderPage()
    expect(sourceRow().getAttribute('data-placement')).toBe('own')
    expect(gridOf(sourceRow())).toEqual(['1', '4'])
  })

  it('follows a MULTIVIEW_GRID update without a reload, and falls back on grid: null', () => {
    localStorage.setItem(CONTROLLER_SETTINGS_KEY, JSON.stringify({ showPgmRow: true }))
    setup(3)
    renderPage()
    expect(gridOf(sourceRow())).toEqual(['1', '3'])
    act(() => useProductionStore.getState().applyMultiviewGrid(mvGrid('large', 2, 2, 3)))
    expect(gridOf(sourceRow())).toEqual(['2', '2'])
    expect(gridOf(screen.getByTestId('nl-pgm-row'))).toEqual(['2', '2'])
    expect(cellOf(screen.getByTestId('nl-pgm-row'), 'Cam 3')).toEqual([1, 0])
    act(() => useProductionStore.getState().applyMultiviewGrid(mvGrid('standard', 1, 3, 3)))
    expect(gridOf(sourceRow())).toEqual(['1', '3'])
    expect(cellOf(sourceRow(), 'Cam 3')).toEqual([0, 2])
    act(() => useProductionStore.getState().applyMultiviewGrid(null))
    expect(sourceRow().getAttribute('data-placement')).toBe('own')
  })

  it('prefers the live frame to the grid from REST', () => {
    setup(3, { multiviewGrid: mvGrid('large', 2, 2, 3) })
    renderPage()
    expect(gridOf(sourceRow())).toEqual(['2', '2'])
    act(() => useProductionStore.getState().applyMultiviewGrid(null))
    expect(gridOf(sourceRow())).toEqual(['1', '3'])
  })

  it('ignores a grid once the production is no longer active', () => {
    setup(3, { multiviewGrid: mvGrid('large', 2, 2, 3) })
    renderPage()
    act(() => useProductionsStore.setState({ productions: [production(3, { status: 'inactive' })] }))
    expect(sourceRow().getAttribute('data-placement')).toBe('own')
  })
})

describe('room for Take with the PGM row on (OL-122, #364)', () => {
  const scrollArea = () => screen.getByTestId('nl-controller-sources')
  const fixedArea = () => screen.getByTestId('nl-controller-actions')
  const classes = (el: Element) => el.className.split(/\s+/)

  const cases = [
    { name: '4 sources and a PiP', count: 4, pips: 1, showPgmRow: true },
    { name: '4 sources and a PiP', count: 4, pips: 1, showPgmRow: false },
    { name: '12 sources and a PiP', count: 12, pips: 1, showPgmRow: true },
    { name: '12 sources and a PiP', count: 12, pips: 1, showPgmRow: false },
  ]

  it.each(cases)('$name, PGM row $showPgmRow: the buttons scroll, Take, the transition button and FTB stay outside', ({ count, pips, showPgmRow }) => {
    localStorage.setItem(CONTROLLER_SETTINGS_KEY, JSON.stringify({ showPgmRow }))
    setup(count, { multiviewGrid: null })
    useProductionStore.setState({ pips: Array.from({ length: pips }, () => noBgPip) })
    renderPage()

    // The source buttons (and the PGM row) are in the area that scrolls. With the PGM row on, the PGM
    // buttons and the source buttons each scroll in their own part of it (OL-134, #399).
    expect(classes(scrollArea())).toEqual(expect.arrayContaining(['flex-1', 'min-h-0']))
    expect(classes(scrollArea()).includes('overflow-y-auto')).toBe(!showPgmRow)
    expect(scrollArea().contains(sourceRow())).toBe(true)
    if (showPgmRow) {
      expect(scrollArea().contains(screen.getByTestId('nl-pgm-row'))).toBe(true)
      for (const area of [screen.getByTestId('nl-pgm-area'), screen.getByTestId('nl-source-area')]) {
        expect(classes(area)).toEqual(expect.arrayContaining(['flex-1', 'min-h-0', 'overflow-y-auto']))
      }
    } else expect(screen.queryByTestId('nl-pgm-row')).toBeNull()
    expect(within(sourceRow()).getAllByRole('button')).toHaveLength(count + pips)

    // Take, the transition button, the chooser, FTB and DSK are in a fixed area after it, never inside it.
    expect(classes(fixedArea())).toContain('shrink-0')
    expect(classes(fixedArea())).not.toContain('overflow-y-auto')
    expect(scrollArea().contains(fixedArea())).toBe(false)
    expect(fixedArea().contains(scrollArea())).toBe(false)
    expect(scrollArea().compareDocumentPosition(fixedArea()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const controls = [
      screen.getByRole('button', { name: /^Take/ }),
      screen.getByTestId('nl-transition-button'),
      screen.getByTestId('nl-ftb'),
      screen.getByRole('group', { name: 'Transition type' }),
      screen.getByRole('group', { name: 'DSK' }),
    ]
    controls.forEach((el) => {
      expect(fixedArea().contains(el)).toBe(true)
      expect(scrollArea().contains(el)).toBe(false)
    })

    // Rows with a real minimum: with the PGM row off a source row is never lower than a source button (44 px);
    // with it on, both rows are the same and never lower than 32 px (OL-127, #374).
    const rows = sourceRow().getAttribute('data-rows')
    expect(sourceRow().style.gridTemplateRows).toBe(`repeat(${rows}, ${showPgmRow ? 'minmax(32px, 1fr)' : 'minmax(2.75rem, 1fr)'})`)
    if (showPgmRow) {
      const pgmRow = screen.getByTestId('nl-pgm-row')
      expect(pgmRow.style.gridTemplateRows).toBe(sourceRow().style.gridTemplateRows)
      expect(pgmRow.style.gridTemplateColumns).toBe(sourceRow().style.gridTemplateColumns)
      expect(gridOf(pgmRow)).toEqual(gridOf(sourceRow()))
      names(count, pips).forEach((name) => expect(cellOf(pgmRow, name)).toEqual(cellOf(sourceRow(), name)))
    }
  })

  it('keeps the area that scrolls when there are no sources', () => {
    setup(0)
    renderPage()
    expect(within(scrollArea()).getByText('No sources in this production.')).toBeTruthy()
    expect(fixedArea().contains(screen.getByRole('button', { name: /^Take/ }))).toBe(true)
  })

  it('lets both lines of Fade to black and Black on air wrap instead of being cut off', () => {
    vi.useFakeTimers()
    setup()
    renderPage()
    const check = () => {
      for (const id of ['nl-ftb-label', 'nl-ftb-hint']) {
        const line = screen.getByTestId(id)
        expect(classes(line)).toEqual(expect.arrayContaining(['text-center', 'max-w-full']))
        expect(classes(line)).not.toContain('truncate')
        expect(classes(line)).not.toContain('whitespace-nowrap')
        expect(classes(line)).not.toContain('leading-none')
      }
    }
    expect(screen.getByTestId('nl-ftb-label').textContent).toBe('Fade to black')
    check()
    fireEvent.pointerDown(screen.getByTestId('nl-ftb'), { button: 0 })
    act(() => { vi.advanceTimersByTime(500) })
    fireEvent.pointerUp(screen.getByTestId('nl-ftb'))
    expect(screen.getByTestId('nl-ftb-label').textContent).toBe('Black on air')
    expect(screen.getByTestId('nl-ftb-hint').textContent).toBe('Click to bring back')
    check()
  })
})

describe('marks on a source', () => {
  it('shows recording, muted guest, dropped guest, guest health, audio warning and PiP without background', () => {
    setup(3, {
      activationWarnings: [{ type: 'audio-stream-not-applied', mixerInput: 'video_in_2', message: 'Stream 3 missing.' }],
    } as Partial<Production>)
    useProductionStore.getState().applyRecordingState({ program: true, inputs: [{ mixerInput: 'video_in_1', sourceId: 'cam-2', sourceName: 'Cam 2' }] })
    useProductionStore.setState({ pips: [noBgPip], pgmInput: 'video_in_1' })
    useGuestsStore.setState({
      guests: { g1: { guestId: 'g1', mixerInput: 'video_in_0', state: 'joined', muted: true } } as never,
      droppedInputs: { video_in_1: { mixerInput: 'video_in_1', at: 1 } },
      health: { video_in_0: { media: ['audio'], detail: 'No audio' } },
    })
    renderPage()
    expect(within(sourceButton('Cam 2')).getByRole('img', { name: 'Recording this input' })).toBeTruthy()
    expect(within(sourceButton('Cam 2')).getByRole('img', { name: 'Guest dropped' })).toBeTruthy()
    expect(within(sourceButton('Cam 3')).getByRole('img', { name: 'Audio stream not applied' })).toBeTruthy()
    expect(sourceButton('Cam 3').getAttribute('title')).toBe('Stream 3 missing.')
    expect(within(sourceRow()).getByRole('button', { name: /^PiP 1/ }).querySelector('[aria-label="No background"]')).toBeTruthy()
    const guest = within(sourceRow()).getAllByRole('button')[0]!
    expect(guest.querySelector('[title="Guest is muted"]')).toBeTruthy()
    expect(guest.textContent).toMatch(/no audio/i)
  })
})

describe('Shift+click and the PGM row', () => {
  it('cuts a source straight to air with the same command as Shift and its number', () => {
    setup()
    renderPage()
    key('Digit3', { shiftKey: true })
    const viaKey = lastSent()
    send.mockClear()
    act(() => { useProductionStore.setState({ pgmInput: 'video_in_0', pvwInput: 'video_in_1' }) })
    fireEvent.click(sourceButton('Cam 3'), { shiftKey: true })
    expect(lastSent()).toEqual(viaKey)
    expect(viaKey).toMatchObject({ type: 'CUT', mixerInput: 'video_in_2' })
  })

  it('works for a source without a number key and for a PiP', () => {
    setup(10)
    useProductionStore.setState({ pips: [noBgPip] })
    renderPage()
    fireEvent.click(sourceButton('Cam 10'), { shiftKey: true })
    expect(lastSent()).toMatchObject({ type: 'CUT', mixerInput: 'video_in_9' })
    fireEvent.click(within(sourceRow()).getByRole('button', { name: /^PiP 1/ }), { shiftKey: true })
    expect(lastSent()).toMatchObject({ type: 'TAKE', pip: 0 })
  })

  it('does nothing on the source on air', () => {
    setup()
    renderPage()
    fireEvent.click(sourceButton('Cam 1'), { shiftKey: true })
    expect(send).not.toHaveBeenCalled()
  })

  it('outlines the buttons a click would cut to air while Shift is held', () => {
    setup()
    renderPage()
    const outlined = () => within(sourceRow()).getAllByRole('button').filter((b) => b.hasAttribute('data-cut-target')).map((b) => b.textContent?.slice(0, 5))
    expect(outlined()).toEqual([])
    key('ShiftLeft', { shiftKey: true })
    expect(outlined()).toEqual(['Cam 2', 'Cam 3'])
    keyUp('ShiftLeft')
    expect(outlined()).toEqual([])
  })

  it('shows the PGM row only once turned on, remembered after a reload, with labels on both rows', () => {
    setup()
    const first = renderPage()
    expect(screen.queryByTestId('nl-pgm-row')).toBeNull()
    fireEvent.click(within(screen.getByTestId('nl-controller')).getByRole('button', { name: 'Settings' }))
    fireEvent.click(screen.getByLabelText('Show the PGM row'))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByTestId('nl-pgm-row')).toBeTruthy()
    expect(JSON.parse(localStorage.getItem(CONTROLLER_SETTINGS_KEY)!)).toMatchObject({ showPgmRow: true })
    first.unmount()

    renderPage()
    const pgmRow = screen.getByRole('group', { name: 'PGM: a click cuts to air' })
    expect(screen.getByRole('group', { name: /^Sources: a click chooses next/ })).toBe(sourceRow())
    expect(within(pgmRow).getAllByRole('button')).toHaveLength(3)
  })

  it('cuts to air with one click in the PGM row, and does nothing on the source on air', () => {
    localStorage.setItem(CONTROLLER_SETTINGS_KEY, JSON.stringify({ showPgmRow: true }))
    setup()
    renderPage()
    const pgmRow = screen.getByTestId('nl-pgm-row')
    fireEvent.click(within(pgmRow).getByRole('button', { name: /^Cam 1/ }))
    expect(send).not.toHaveBeenCalled()
    fireEvent.click(within(pgmRow).getByRole('button', { name: /^Cam 3/ }))
    expect(lastSent()).toMatchObject({ type: 'CUT', mixerInput: 'video_in_2' })
    // Cam 3 is on air, and the one that was on air is next.
    expect(within(pgmRow).getByRole('button', { name: /^Cam 3/ }).getAttribute('data-state')).toBe('onAir')
    expect(sourceButton('Cam 1').getAttribute('data-state')).toBe('next')
    // A click in the source buttons still only chooses what is next.
    fireEvent.click(sourceButton('Cam 2'))
    expect(lastSent()).toEqual({ type: 'SET_PVW', mixerInput: 'video_in_1' })
  })
})

describe('transitions', () => {
  it('shows Take with its key, and a transition button that says what it does', () => {
    setup()
    renderPage()
    expect(screen.getByRole('button', { name: /^Take/ }).textContent).toContain('Cut · Space')
    const button = screen.getByTestId('nl-transition-button')
    expect(button.textContent).toContain('Fade 1 s')
    fireEvent.click(screen.getByRole('button', { name: 'Dip to black' }))
    fireEvent.click(screen.getByRole('button', { name: '0.5 s' }))
    expect(button.textContent).toContain('Dip to black 0.5 s')
    fireEvent.click(button)
    expect(lastSent()).toMatchObject({ type: 'TRANSITION', mixerInput: 'video_in_1', transitionType: 'dip_to_black', durationMs: 500 })
  })

  it('takes a custom duration from 100 to 10,000 ms', () => {
    setup()
    renderPage()
    const input = screen.getByLabelText(/^Own duration in ms/)
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '1500' } })
    fireEvent.blur(input)
    expect(screen.getByTestId('nl-transition-button').textContent).toContain('Fade 1.5 s')
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '50' } })
    fireEvent.blur(input)
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(useProductionStore.getState().transitionDurationMs).toBe(1500)
  })

  it('offers every Classic type under More, and a type chosen there becomes the current one', () => {
    setup()
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    const more = screen.getByRole('group', { name: 'All transitions' })
    for (const t of TRANSITION_TYPES) expect(within(more).getByRole('button', { name: TRANSITION_NAMES[t] })).toBeTruthy()
    fireEvent.click(within(more).getByRole('button', { name: 'Clock wipe' }))
    expect(screen.queryByRole('group', { name: 'All transitions' })).toBeNull()
    expect(screen.getByTestId('nl-transition-button').textContent).toContain('Clock wipe 1 s')
    expect(screen.getByRole('button', { name: 'More: Clock wipe' }).getAttribute('aria-pressed')).toBe('true')
    key('Enter')
    expect(lastSent()).toMatchObject({ type: 'TRANSITION', transitionType: 'clock_wipe', durationMs: 1000 })
  })

  it('uses the chosen favourites', () => {
    localStorage.setItem(CONTROLLER_SETTINGS_KEY, JSON.stringify({ favourites: ['spin', 'melt', 'push_up'] }))
    setup()
    renderPage()
    const types = screen.getByRole('group', { name: 'Transition type' })
    // The current type (Fade) is not a favourite any more, so More says it.
    expect(within(types).getAllByRole('button').map((b) => b.textContent)).toEqual(['Spin', 'Melt', 'Push up', 'More: Fade'])
  })
})

describe('Fade to black', () => {
  it('does nothing on a click shorter than half a second, fades after a hold, and comes back on one click', () => {
    vi.useFakeTimers()
    setup()
    renderPage()
    const ftb = screen.getByTestId('nl-ftb')
    fireEvent.pointerDown(ftb, { button: 0 })
    expect(ftb.hasAttribute('data-holding')).toBe(true)
    act(() => { vi.advanceTimersByTime(400) })
    fireEvent.pointerUp(ftb)
    act(() => { vi.advanceTimersByTime(500) })
    expect(send).not.toHaveBeenCalled()

    fireEvent.pointerDown(ftb, { button: 0 })
    act(() => { vi.advanceTimersByTime(500) })
    expect(lastSent()).toEqual({ type: 'FTB', active: true, durationMs: 1000 })
    fireEvent.pointerUp(ftb)
    expect(ftb.textContent).toContain('Black on air')
    expect(ftb.getAttribute('aria-pressed')).toBe('true')

    fireEvent.pointerDown(ftb, { button: 0 })
    expect(lastSent()).toEqual({ type: 'FTB', active: false, durationMs: 1000 })
    expect(ftb.textContent).toContain('Fade to black')
  })

  it('works the same way on the F key', () => {
    vi.useFakeTimers()
    setup()
    renderPage()
    key('KeyF')
    act(() => { vi.advanceTimersByTime(300) })
    keyUp('KeyF')
    act(() => { vi.advanceTimersByTime(500) })
    expect(sentTypes()).not.toContain('FTB')

    key('KeyF')
    key('KeyF', { repeat: true })
    act(() => { vi.advanceTimersByTime(500) })
    key('KeyF', { repeat: true })
    keyUp('KeyF')
    expect(send.mock.calls.filter(([m]) => (m as { type: string }).type === 'FTB')).toEqual([[{ type: 'FTB', active: true, durationMs: 1000 }]])

    key('KeyF')
    expect(lastSent()).toEqual({ type: 'FTB', active: false, durationMs: 1000 })
  })

  it('fades on one click with the hold turned off', () => {
    localStorage.setItem(CONTROLLER_SETTINGS_KEY, JSON.stringify({ ftbHold: false }))
    setup()
    renderPage()
    fireEvent.pointerDown(screen.getByTestId('nl-ftb'), { button: 0 })
    expect(lastSent()).toEqual({ type: 'FTB', active: true, durationMs: 1000 })
  })

  it('shows Black on air when another client fades to black', () => {
    setup()
    renderPage()
    act(() => { useProductionStore.getState().applyFtbState(true) })
    expect(screen.getByTestId('nl-ftb').textContent).toContain('Black on air')
    act(() => { useProductionStore.getState().applyFtbState(false) })
    expect(screen.getByTestId('nl-ftb').textContent).toContain('Fade to black')
  })

  // OL-123b (#367): after a reload the store starts empty; the page picks the
  // production, then the server's connect-time FTB_STATE says the program is black.
  function reload(look: 'classic' | 'new') {
    setup()
    useProductionStore.setState(initialProduction, true)
    renderPage(look)
    expect(useProductionStore.getState().activeProductionId).toBe('p1')
  }

  it('shows Black on air after a reload while black, and keeps it when the productions refresh', () => {
    reload('new')
    expect(screen.getByTestId('nl-ftb').textContent).toContain('Fade to black')
    act(() => { useProductionStore.getState().applyFtbState(true) })
    expect(screen.getByTestId('nl-ftb').textContent).toContain('Black on air')
    // The 5 s productions poll must not run setActiveProduction again and wipe it.
    act(() => { useProductionsStore.setState({ productions: [production(3)] }) })
    expect(useProductionStore.getState().ftbActive).toBe(true)
    expect(screen.getByTestId('nl-ftb').textContent).toContain('Black on air')
  })

  it('shows Fade to black after a reload while the picture is on air', () => {
    reload('new')
    act(() => { useProductionStore.getState().applyFtbState(false) })
    expect(screen.getByTestId('nl-ftb').textContent).toContain('Fade to black')
  })

  it('highlights Classic\'s FTB after a reload while black, and still sends FTB without active', () => {
    reload('classic')
    const ftb = screen.getByRole('button', { name: 'FTB' })
    expect(ftb.getAttribute('aria-pressed')).toBe('false')
    act(() => { useProductionStore.getState().applyFtbState(true) })
    expect(ftb.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(ftb)
    expect(lastSent()).toEqual({ type: 'FTB', durationMs: 1000 })
  })
})

describe('keys and DSK', () => {
  it('keeps Space, Enter, 1 to 9 and Shift+1 to 9 as in Classic', () => {
    setup()
    renderPage()
    key('Digit3')
    expect(lastSent()).toEqual({ type: 'SET_PVW', mixerInput: 'video_in_2' })
    key('Space')
    expect(lastSent()).toMatchObject({ type: 'CUT', mixerInput: 'video_in_2' })
    key('Digit1')
    key('Enter')
    expect(lastSent()).toMatchObject({ type: 'TRANSITION', mixerInput: 'video_in_0' })
  })

  it('shows changed keys on the buttons', () => {
    const keymap: Keymap = { ...DEFAULT_KEYMAP, KeyC: 'transition.cut' }
    delete keymap.Space
    useKeymapStore.setState({ keymap })
    setup()
    renderPage()
    expect(screen.getByRole('button', { name: /^Take/ }).textContent).toContain('Cut · C')
  })

  it('names the DSK button after its graphic and toggles it with the same command', () => {
    setup()
    renderPage()
    const dsk = within(screen.getByRole('group', { name: 'DSK' })).getByRole('button', { name: /Lower third/ })
    fireEvent.click(dsk)
    expect(lastSent()).toEqual({ type: 'DSK_TOGGLE', layer: 0, visible: true })
  })
})

describe('settings: delay per source', () => {
  it('sends a changed video and audio delay, and marks a delayed source', () => {
    setup()
    renderPage()
    fireEvent.click(within(screen.getByTestId('nl-controller')).getByRole('button', { name: 'Settings' }))
    const row = screen.getByTestId('delay-video_in_1')
    expect(within(row).queryByText('Delayed')).toBeNull()
    fireEvent.change(screen.getByLabelText('Cam 2 video delay in ms'), { target: { value: '40' } })
    fireEvent.change(screen.getByLabelText('Cam 2 audio delay in ms'), { target: { value: '120' } })
    expect(within(row).getByText('Delayed')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(send.mock.calls.map(([m]) => m)).toEqual([
      { type: 'SOURCE_OFFSET_SET', mixerInput: 'video_in_1', offsetMs: 40 },
      { type: 'SOURCE_AUDIO_OFFSET_SET', mixerInput: 'video_in_1', offsetMs: 120 },
    ])
  })

  it('refuses a delay outside the limits', () => {
    setup()
    renderPage()
    fireEvent.click(within(screen.getByTestId('nl-controller')).getByRole('button', { name: 'Settings' }))
    fireEvent.change(screen.getByLabelText('Cam 1 video delay in ms'), { target: { value: '-5' } })
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByRole('alert').textContent).toMatch(/0 to 60,000/)
  })

  it('does not cut on Space while the settings are open', () => {
    setup()
    renderPage()
    fireEvent.click(within(screen.getByTestId('nl-controller')).getByRole('button', { name: 'Settings' }))
    key('Space')
    expect(send).not.toHaveBeenCalled()
  })
})

describe('Classic', () => {
  it('keeps its PGM and PVW rows, AUTO, FTB toggle and OVL', () => {
    setup()
    renderPage('classic')
    expect(screen.queryByTestId('nl-controller')).toBeNull()
    expect(screen.getByText('PVW')).toBeTruthy()
    expect(screen.getByText('OVL')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'AUTO' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'FTB' }))
    expect(lastSent()).toEqual({ type: 'FTB', durationMs: 1000 })
  })

  it('does not change with a reported multiviewer grid', () => {
    // Both renders include TimerBar's wall clock (to the second); pin Date so the two snapshots
    // cannot straddle a second boundary. Only Date is faked: timers and promises stay real.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-01-01T12:00:00Z'))
    setup(3)
    const before = renderPage('classic').container.innerHTML
    cleanup()
    setup(3, { multiviewGrid: mvGrid('large', 2, 2, 3) })
    useProductionStore.getState().applyMultiviewGrid(mvGrid('large', 2, 2, 3))
    const after = renderPage('classic').container.innerHTML
    expect(after).toBe(before)
    expect(screen.queryByTestId('nl-source-buttons')).toBeNull()
  })
})

describe('PGM buttons as high as the source buttons (OL-127, #374)', () => {
  const classes = (el: Element) => el.className.split(/\s+/)
  const pgmArea = () => screen.getByTestId('nl-pgm-area')
  const sourceArea = () => screen.getByTestId('nl-source-area')

  it.each([
    { name: '4 sources and a PiP', count: 4, pips: 1 },
    { name: '12 sources and a PiP', count: 12, pips: 1 },
  ])('$name, PGM row on: both rows have the same rows and columns and share the free height', ({ count, pips }) => {
    localStorage.setItem(CONTROLLER_SETTINGS_KEY, JSON.stringify({ showPgmRow: true }))
    setup(count, { multiviewGrid: null })
    useProductionStore.setState({ pips: Array.from({ length: pips }, () => noBgPip) })
    renderPage()
    const pgmRow = screen.getByTestId('nl-pgm-row')
    const rows = sourceRow().getAttribute('data-rows')
    expect(gridOf(pgmRow)).toEqual(gridOf(sourceRow()))
    expect(pgmRow.style.gridTemplateColumns).toBe(sourceRow().style.gridTemplateColumns)
    expect(pgmRow.style.gridTemplateRows).toBe(`repeat(${rows}, minmax(32px, 1fr))`)
    expect(sourceRow().style.gridTemplateRows).toBe(pgmRow.style.gridTemplateRows)

    // Each row's area grows by the same share of the free height; neither is held at its own height.
    for (const area of [pgmArea(), sourceArea()]) {
      expect(classes(area)).toContain('flex-1')
      expect(classes(area)).not.toContain('shrink-0')
    }
    expect(pgmArea().contains(pgmRow)).toBe(true)
    expect(sourceArea().contains(sourceRow())).toBe(true)
    expect(classes(pgmRow)).toContain('flex-1')
    expect(classes(sourceRow())).toContain('flex-1')

    // A PGM button fills its cell (no fixed height) and a source button may get as low as it: 32 px, not 44.
    const pgmButtons = within(pgmRow).getAllByRole('button')
    const sourceButtons = within(sourceRow()).getAllByRole('button')
    expect(pgmButtons).toHaveLength(count + pips)
    expect(sourceButtons).toHaveLength(count + pips)
    pgmButtons.forEach((b) => {
      expect(classes(b)).toContain('min-h-8')
      expect(classes(b)).not.toContain('h-8')
    })
    sourceButtons.forEach((b) => {
      expect(classes(b)).toContain('min-h-8')
      expect(classes(b)).not.toContain('min-h-11')
    })
  })

  it('PGM row on: the PGM buttons keep their red outline and label, and a click still cuts to air', () => {
    localStorage.setItem(CONTROLLER_SETTINGS_KEY, JSON.stringify({ showPgmRow: true }))
    setup(3)
    renderPage()
    const pgmRow = screen.getByTestId('nl-pgm-row')
    expect(pgmRow.getAttribute('aria-labelledby')).toBe('nl-pgm-row-label')
    expect(screen.getByText('PGM: a click cuts to air')).toBeTruthy()
    const cam3 = within(pgmRow).getByRole('button', { name: /^Cam 3/ })
    expect(cam3.className).toContain('shadow-[inset_0_0_0_1px_var(--nl-on-air)]')
    fireEvent.click(cam3)
    expect(lastSent()).toMatchObject({ type: 'CUT', mixerInput: 'video_in_2' })
  })

  it('PGM row off: the source buttons look as today', () => {
    setup(12, { multiviewGrid: null })
    renderPage()
    expect(screen.queryByTestId('nl-pgm-row')).toBeNull()
    const rows = sourceRow().getAttribute('data-rows')
    expect(sourceRow().style.gridTemplateRows).toBe(`repeat(${rows}, minmax(2.75rem, 1fr))`)
    within(sourceRow()).getAllByRole('button').forEach((b) => {
      expect(classes(b)).toContain('min-h-11')
      expect(classes(b)).not.toContain('min-h-8')
    })
  })
})

describe('source buttons not hidden by the PGM row (OL-134, #399)', () => {
  const classes = (el: Element) => el.className.split(/\s+/)
  const bottomRow = () => document.querySelector<HTMLElement>('[data-area="bottomRow"]')!
  const pgmArea = () => screen.getByTestId('nl-pgm-area')
  const sourceArea = () => screen.getByTestId('nl-source-area')

  // A laptop window (1440 px wide): the desktop layout with resizable rows, not the tablet one.
  beforeEach(() => {
    const matches = (query: string) => {
      const max = /max-width:\s*([\d.]+)px/.exec(query)
      const min = /min-width:\s*([\d.]+)px/.exec(query)
      return (!max || 1440 <= Number(max[1])) && (!min || 1440 >= Number(min[1]))
    }
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: matches(query), media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  })

  const cases = [
    { name: '4 sources and a PiP, Large tiles', count: 4, pips: 1, layout: 'large' as const, rows: 2, cols: 3 },
    { name: '12 sources and a PiP, Large tiles', count: 12, pips: 1, layout: 'large' as const, rows: 4, cols: 4 },
    { name: '12 sources and a PiP, no grid reported', count: 12, pips: 1, layout: null, rows: 3, cols: 5 },
  ]

  it.each(cases)('$name, PGM row on: the PGM and source buttons each scroll in an equal area, with one grid template', ({ count, pips, layout, rows, cols }) => {
    localStorage.setItem(CONTROLLER_SETTINGS_KEY, JSON.stringify({ showPgmRow: true }))
    setup(count, { multiviewGrid: layout ? mvGrid(layout, rows, cols, count, pips) : null })
    useProductionStore.setState({ pips: Array.from({ length: pips }, () => noBgPip) })
    renderPage()
    const pgmRow = screen.getByTestId('nl-pgm-row')

    // Two areas that scroll on their own, growing by the same share from 0; the outer area does not scroll.
    const outer = screen.getByTestId('nl-controller-sources')
    expect(classes(outer)).not.toContain('overflow-y-auto')
    for (const area of [pgmArea(), sourceArea()]) {
      expect(area.parentElement).toBe(outer)
      expect(classes(area)).toEqual(expect.arrayContaining(['flex-1', 'min-h-0', 'overflow-y-auto']))
      expect(classes(area)).not.toContain('shrink-0')
    }
    expect(pgmArea().className).toBe(sourceArea().className)
    expect(pgmArea().contains(pgmRow)).toBe(true)
    expect(sourceArea().contains(sourceRow())).toBe(true)
    expect(pgmArea().contains(sourceRow())).toBe(false)
    expect(sourceArea().contains(pgmRow)).toBe(false)

    // Same template, same gap and same label width in both, so a source keeps its size and cell (#374).
    expect(pgmRow.getAttribute('style')).toBe(sourceRow().getAttribute('style'))
    expect(sourceRow().style.gridTemplateRows).toBe(`repeat(${rows}, minmax(32px, 1fr))`)
    expect(classes(pgmRow)).toContain('gap-1')
    expect(classes(sourceRow())).toContain('gap-1')
    const pgmLabel = document.getElementById('nl-pgm-row-label')!
    const sourceLabel = document.getElementById('nl-source-row-label')!
    expect(pgmLabel.className).toBe(sourceLabel.className)
    expect(classes(pgmLabel)).toContain('w-9')
    names(count, pips).forEach((name) => expect(cellOf(pgmRow, name)).toEqual(cellOf(sourceRow(), name)))

    // Compact labels: a short word beside the row, the full text as the group's name and tooltip.
    expect(pgmLabel.parentElement).toBe(pgmRow.parentElement)
    expect(screen.getByRole('group', { name: 'PGM: a click cuts to air' })).toBe(pgmRow)
    expect(screen.getByRole('group', { name: /^Sources: a click chooses next/ })).toBe(sourceRow())
    expect(pgmLabel.getAttribute('title')).toBe('PGM: a click cuts to air')

    // Take, the transition button and Fade to black stay outside both areas (#364).
    const actions = screen.getByTestId('nl-controller-actions')
    expect(outer.contains(actions)).toBe(false)
    for (const el of [screen.getByRole('button', { name: /^Take/ }), screen.getByTestId('nl-transition-button'), screen.getByTestId('nl-ftb')]) {
      expect(actions.contains(el)).toBe(true)
    }

    // The bottom row keeps room for two full rows of each (fewer if the grid has fewer).
    expect(bottomRow().style.minHeight).toBe(`${pairedBottomRowMin(rows)}px`)
    expect(pairedBottomRowMin(rows)).toBeGreaterThan(MIN_SIZES.bottomRow)
  })

  it('PGM row off: one area that scrolls and the static bottom-row minimum, as before', () => {
    setup(4, { multiviewGrid: mvGrid('large', 2, 3, 4, 1) })
    useProductionStore.setState({ pips: [noBgPip] })
    renderPage()
    const outer = screen.getByTestId('nl-controller-sources')
    expect(classes(outer)).toEqual(expect.arrayContaining(['flex-1', 'min-h-0', 'overflow-y-auto', 'gap-2']))
    expect(screen.queryByTestId('nl-pgm-area')).toBeNull()
    expect(sourceArea().className).toBe('flex flex-col gap-1 flex-1')
    expect(sourceRow().parentElement).toBe(sourceArea())
    expect(classes(sourceRow())).toContain('gap-1.5')
    expect(sourceRow().getAttribute('aria-label')).toBe('Sources')
    expect(bottomRow().style.minHeight).toBe(`${MIN_SIZES.bottomRow}px`)
  })

  it('turning the PGM row on and off raises and restores the bottom-row minimum', () => {
    setup(4, { multiviewGrid: null })
    useProductionStore.setState({ pips: [noBgPip] })
    renderPage()
    expect(bottomRow().style.minHeight).toBe(`${MIN_SIZES.bottomRow}px`)
    const togglePgmRow = () => {
      fireEvent.click(within(screen.getByTestId('nl-controller')).getByRole('button', { name: 'Settings' }))
      fireEvent.click(screen.getByLabelText('Show the PGM row'))
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    }
    togglePgmRow()
    // 5 buttons in Studio's own placement: one row of each.
    expect(bottomRow().style.minHeight).toBe(`${pairedBottomRowMin(1)}px`)
    togglePgmRow()
    expect(bottomRow().style.minHeight).toBe(`${MIN_SIZES.bottomRow}px`)
  })

  it('the controller hidden: the static bottom-row minimum, even with the PGM row on', () => {
    localStorage.setItem(CONTROLLER_SETTINGS_KEY, JSON.stringify({ showPgmRow: true }))
    setup(4, { multiviewGrid: mvGrid('large', 2, 3, 4, 1) })
    useProductionStore.setState({ pips: [noBgPip] })
    renderPage()
    fireEvent.click(within(screen.getByTestId('nl-controller')).getByRole('button', { name: /Hide/ }))
    expect(screen.queryByTestId('nl-controller')).toBeNull()
    expect(bottomRow().style.minHeight).toBe(`${MIN_SIZES.bottomRow}px`)
  })
})
