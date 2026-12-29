// @vitest-environment jsdom
/**
 * New-look controller (OL-109a, #334), rendered as the real ControllerPage:
 * one set of source buttons, Shift+click and the PGM row with the same command
 * as Shift+number, the transition button, the hold for Fade to black, DSK names,
 * the settings, and Classic's controller unchanged.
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
})
