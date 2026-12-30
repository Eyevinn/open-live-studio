// @vitest-environment jsdom
/**
 * New-look control room (OL-115, open-live-studio#318; spec open-live
 * docs/specs/ol-115-control-room.md §4, §7): running productions first with
 * one live picture, no controller WebSocket or KEEP_ALIVE from the card, Show
 * picture closes the current stream before the next, a hidden tab closes the
 * stream after 30 s, no duration without `startedAt`, outputs in plain words,
 * Activate asks when there are things to check, Deactivate shows who is
 * connected, and nothing changes a production below 768 px.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { graphicsApi, outputsApi, productionsApi, serverInfoApi, sourcesApi, type ApiOutput, type ApiProduction, type ApiSource } from '@/lib/api'
import { useLookStore } from '@/store/look.store'
import { useProductionsStore } from '@/store/productions.store'
import { useProductionStore } from '@/store/production.store'
import { useOutputsStore } from '@/store/outputs.store'
import { useSourcesStore } from '@/store/sources.store'
import { ProductionsPanel } from '@/pages/SetupPage/ProductionsPanel'

// One fake WHEP client per session; the log keeps POST and DELETE in order.
const whep = vi.hoisted(() => ({ instances: [] as { endpoint: string; connect: () => Promise<boolean>; disconnect: () => Promise<void> }[], log: [] as string[] }))
vi.mock('@/lib/webrtc', () => ({
  WhepClient: class {
    constructor(public endpoint: string) { whep.instances.push(this) }
    async connect() { whep.log.push(`POST ${this.endpoint}`); return true }
    async disconnect() { whep.log.push(`DELETE ${this.endpoint}`) }
    close() {}
  },
}))
vi.mock('@/lib/sat', async (orig) => ({ ...(await orig<typeof import('@/lib/sat')>()), getApiToken: async () => undefined }))
let phone = false
vi.mock('@/hooks/usePhoneLayout', () => ({ useIsPhone: () => phone }))

const TS = '2026-12-29T00:00:00.000Z'
const OUTPUTS: ApiOutput[] = [
  { id: 'o-web', name: 'Website', outputType: 'rtmp', rtmp: { platform: 'youtube', ingestUrl: 'rtmp://a', streamKeySet: true }, createdAt: TS, updatedAt: TS } as ApiOutput,
  { id: 'o-partner', name: 'Partner feed', outputType: 'mpegtssrt', url: 'srt://partner.example.com:7001?mode=caller', createdAt: TS, updatedAt: TS },
]
const SOURCES: ApiSource[] = [
  { id: 'cam-1', name: 'Camera 1', address: 'srt://a:1', streamType: 'srt', status: 'active' },
  { id: 'cam-2', name: 'Camera 2', address: 'srt://a:2', streamType: 'srt', status: 'active' },
]

function production(overrides: Partial<ApiProduction>): ApiProduction {
  return {
    id: 'p', name: 'P', status: 'inactive',
    sources: [{ sourceId: 'cam-1', mixerInput: 'video_in_0' }, { sourceId: 'cam-2', mixerInput: 'video_in_1' }],
    graphicAssignments: [], outputAssignments: [{ outputId: 'o-web' }],
    ...overrides,
  }
}

const evening = production({
  id: 'p-evening', name: 'Evening News', status: 'active', pgmWhepEndpoint: 'https://strom/whep/evening',
  startedAt: new Date(Date.now() - (42 * 60 + 18) * 1000).toISOString(), subscriberCount: 2,
  outputAssignments: [{ outputId: 'o-web' }, { outputId: 'o-partner' }],
  outputErrors: [{
    outputId: 'o-partner', outputType: 'mpegtssrt', outputName: 'Partner feed', mixerInput: null, sourceId: null, sourceName: null,
    state: 'error', firstAt: TS, lastAt: TS, count: 1, error: 'Cannot connect to the receiver',
  }],
})
const sport = production({ id: 'p-sport', name: 'Sport', status: 'active', pgmWhepEndpoint: 'https://strom/whep/sport', subscriberCount: 0 })
const morning = production({ id: 'p-morning', name: 'Morning Show', airTime: '2027-01-05T06:00:00.000Z' })

const WebSocketSpy = vi.fn()

beforeEach(() => {
  phone = false
  whep.instances.length = 0
  whep.log.length = 0
  WebSocketSpy.mockClear()
  vi.stubGlobal('WebSocket', WebSocketSpy)
  vi.spyOn(sourcesApi, 'list').mockResolvedValue(SOURCES)
  vi.spyOn(graphicsApi, 'list').mockResolvedValue([])
  vi.spyOn(outputsApi, 'list').mockResolvedValue(OUTPUTS)
  vi.spyOn(serverInfoApi, 'get').mockResolvedValue({ stromHost: 'strom.example' })
  useLookStore.setState({ look: 'new' })
  useProductionsStore.setState({ productions: [], pendingStatus: {} })
  useProductionStore.setState({ activeProductionId: null })
  useOutputsStore.setState({ outputs: [] })
  useSourcesStore.setState({ sources: [] })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  useLookStore.setState({ look: 'classic' })
})

function renderRoom(list: ApiProduction[]) {
  vi.spyOn(productionsApi, 'list').mockResolvedValue(list)
  // A data router, as in app.tsx: the options page guards unsaved changes with useBlocker.
  const router = createMemoryRouter([{ path: '*', element: <ProductionsPanel /> }])
  return render(<RouterProvider router={router} />)
}

const card = (name: string) => screen.getByRole('article', { name })

describe('Control room', () => {
  it('shows a running production first with its duration, outputs in plain words and Open production', async () => {
    renderRoom([morning, evening])
    await waitFor(() => expect(card('Evening News')).toBeTruthy())
    const c = within(card('Evening News'))
    expect(c.getByTestId('running-for').textContent).toMatch(/^0:42:1[89]$/)
    expect(c.getByText('2 people connected')).toBeTruthy()
    await waitFor(() => expect(c.getByText('1 of 2 has a problem')).toBeTruthy())
    const link = c.getByRole('link', { name: 'Partner feed' })
    expect(link.getAttribute('href')).toBe('/setup?tab=outputs&focus=o-partner')
    expect(link.getAttribute('title')).toBe('Cannot connect to the receiver')
    expect(c.getByRole('link', { name: 'Open production' }).getAttribute('href')).toBe('/studio?production=p-evening')

    // Running first, then the calm list.
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(headings).toEqual(['Running now', 'Not running'])
    expect(screen.getByText('Morning Show')).toBeTruthy()
  })

  it('shows no duration without startedAt (an older open-live)', async () => {
    renderRoom([sport])
    await waitFor(() => expect(card('Sport')).toBeTruthy())
    expect(within(card('Sport')).queryByTestId('running-for')).toBeNull()
    expect(within(card('Sport')).queryByText('Running for')).toBeNull()
  })

  it('plays one picture with two running productions, and opens no controller WebSocket', async () => {
    renderRoom([evening, sport])
    await waitFor(() => expect(whep.instances).toHaveLength(1))
    // The first running card in page order plays; the other offers Show picture.
    expect(whep.instances[0]!.endpoint).toBe('https://strom/whep/evening')
    expect(within(card('Sport')).getByRole('button', { name: 'Show picture' })).toBeTruthy()
    expect(within(card('Evening News')).queryByRole('button', { name: 'Show picture' })).toBeNull()

    expect(WebSocketSpy).not.toHaveBeenCalled()
    // The card does not change the selected production (spec §4.1).
    expect(useProductionStore.getState().activeProductionId).toBeNull()
  })

  it('plays the selected production first when it runs', async () => {
    useProductionStore.setState({ activeProductionId: 'p-sport' })
    renderRoom([evening, sport])
    await waitFor(() => expect(whep.instances).toHaveLength(1))
    expect(whep.instances[0]!.endpoint).toBe('https://strom/whep/sport')
  })

  it('Show picture closes the current stream with DELETE before the next POST', async () => {
    renderRoom([evening, sport])
    await waitFor(() => expect(whep.log).toEqual(['POST https://strom/whep/evening']))
    fireEvent.click(within(card('Sport')).getByRole('button', { name: 'Show picture' }))
    await waitFor(() => expect(whep.log).toEqual([
      'POST https://strom/whep/evening',
      'DELETE https://strom/whep/evening',
      'POST https://strom/whep/sport',
    ]))
    expect(within(card('Evening News')).getByRole('button', { name: 'Show picture' })).toBeTruthy()
  })

  it('closes the stream 30 s after the tab goes to the background, not before', async () => {
    renderRoom([evening])
    await waitFor(() => expect(whep.log).toEqual(['POST https://strom/whep/evening']))
    vi.useFakeTimers()
    const hide = (state: 'hidden' | 'visible') => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
      act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    }
    hide('hidden')
    act(() => { vi.advanceTimersByTime(29_000) })
    hide('visible')
    act(() => { vi.advanceTimersByTime(60_000) })
    expect(whep.log).toEqual(['POST https://strom/whep/evening'])

    hide('hidden')
    await act(async () => { vi.advanceTimersByTime(30_000) })
    expect(whep.log).toEqual(['POST https://strom/whep/evening', 'DELETE https://strom/whep/evening'])
    expect(whep.instances).toHaveLength(1)
    hide('visible')
    vi.useRealTimers()
  })

  it('closes the stream with DELETE when the page is left', async () => {
    const { unmount } = renderRoom([evening])
    await waitFor(() => expect(whep.log).toEqual(['POST https://strom/whep/evening']))
    unmount()
    await waitFor(() => expect(whep.log).toContain('DELETE https://strom/whep/evening'))
  })

  it('is quiet about things to check, and Activate asks first; Start anyway starts it', async () => {
    const oneSource = production({ id: 'p-one', name: 'One camera', sources: [{ sourceId: 'cam-1', mixerInput: 'video_in_0' }] })
    const activateSpy = vi.spyOn(productionsApi, 'activate').mockResolvedValue({ ...oneSource, status: 'active' })
    renderRoom([morning, oneSource])
    await waitFor(() => expect(screen.getByText('One camera')).toBeTruthy())
    await waitFor(() => expect(screen.getAllByTestId('ready-hint').map((h) => h.textContent)).toEqual(['1 thing to check']))

    const row = screen.getByText('One camera').closest('li')!
    fireEvent.click(within(row).getByRole('button', { name: 'Activate' }))
    expect(screen.getByText('Only 1 source. At least two are needed.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Open options' })).toBeTruthy()
    expect(activateSpy).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Start anyway' }))
    await waitFor(() => expect(activateSpy).toHaveBeenCalledWith('p-one'))
  })

  it('starts a ready production without asking', async () => {
    const activateSpy = vi.spyOn(productionsApi, 'activate').mockResolvedValue({ ...morning, status: 'active' })
    renderRoom([morning])
    await waitFor(() => expect(screen.getByText('Morning Show')).toBeTruthy())
    await waitFor(() => expect(useSourcesStore.getState().sources).toHaveLength(2))
    await waitFor(() => expect(useOutputsStore.getState().outputs).toHaveLength(2))
    expect(screen.queryByTestId('ready-hint')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Activate' }))
    await waitFor(() => expect(activateSpy).toHaveBeenCalledWith('p-morning'))
  })

  it('opens the options of a production that cannot start', async () => {
    const blocked = production({ id: 'p-blocked', name: 'Blocked', outputAssignments: [{ outputId: 'o-partner' }] })
    const activateSpy = vi.spyOn(productionsApi, 'activate')
    renderRoom([evening, blocked])
    await waitFor(() => expect(screen.getAllByTestId('ready-hint').map((h) => h.textContent)).toEqual(['Cannot start yet']))
    fireEvent.click(within(screen.getByText('Blocked').closest('li')!).getByRole('button', { name: 'Activate' }))
    await waitFor(() => expect(screen.getByText('Production options')).toBeTruthy())
    expect(activateSpy).not.toHaveBeenCalled()
  })

  it('Deactivate asks first and shows how many are connected', async () => {
    const deactivateSpy = vi.spyOn(productionsApi, 'deactivate')
    renderRoom([evening])
    await waitFor(() => expect(card('Evening News')).toBeTruthy())
    fireEvent.click(within(card('Evening News')).getByRole('button', { name: 'Deactivate' }))
    expect(screen.getByText('Active users:')).toBeTruthy()
    expect(screen.getByText('Active users:').textContent).toContain('2')
    expect(deactivateSpy).not.toHaveBeenCalled()
  })

  it('has Recordings, Save to file and Delete in a menu', async () => {
    renderRoom([morning])
    await waitFor(() => expect(screen.getByText('Morning Show')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'More for Morning Show' }))
    const menu = screen.getByRole('menu')
    expect(within(menu).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Recordings', 'Save to file', 'Delete'])
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Delete' }))
    expect(screen.getByRole('alertdialog', { name: 'Delete production' })).toBeTruthy()
  })

  it('changes nothing below 768 px', async () => {
    phone = true
    renderRoom([evening, morning])
    await waitFor(() => expect(card('Evening News')).toBeTruthy())
    for (const name of ['Activate', 'Deactivate', 'Options', 'New production', 'Restore from file']) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
    fireEvent.click(screen.getByRole('button', { name: 'More for Morning Show' }))
    expect(within(screen.getByRole('menu')).queryByRole('menuitem', { name: 'Delete' })).toBeNull()
    expect(within(card('Evening News')).getByRole('link', { name: 'Open production' })).toBeTruthy()
  })

  it('leaves Classic as it was', async () => {
    useLookStore.setState({ look: 'classic' })
    renderRoom([evening, sport])
    await waitFor(() => expect(screen.getByText('Evening News')).toBeTruthy())
    expect(screen.queryByRole('article')).toBeNull()
    expect(whep.instances).toHaveLength(0)
  })
})

// OL-124c (open-live-studio#370): the control room's questions in the new style.
describe('Control room dialogs in the new look (OL-124c)', () => {
  /** No orange, no frame lines, no uppercase anywhere in the dialog. */
  function expectNewStyle(dialog: HTMLElement) {
    for (const el of [dialog, ...Array.from(dialog.querySelectorAll('*'))]) {
      for (const token of (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)) {
        expect(token).not.toMatch(/orange|^uppercase$/)
        if (token !== 'border-0') expect(token).not.toMatch(/^border(-|$)/)
      }
    }
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.className).toContain('bg-[var(--nl-popover)]')
  }

  it('Deactivate asks with the name and the count, Cancel has focus and Escape cancels', async () => {
    const deactivateSpy = vi.spyOn(productionsApi, 'deactivate')
    renderRoom([evening])
    await waitFor(() => expect(card('Evening News')).toBeTruthy())
    fireEvent.click(within(card('Evening News')).getByRole('button', { name: 'Deactivate' }))

    const dialog = screen.getByRole('alertdialog', { name: 'Deactivate production' })
    expect(dialog.textContent).toContain('Deactivate Evening News? This will stop the live production.')
    const count = within(dialog).getByText('2')
    expect(count.parentElement!.textContent).toBe('Active users: 2')
    expect(count.className).toContain('text-[var(--nl-warning)]')
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual(['Cancel', 'Deactivate'])
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }))
    expectNewStyle(dialog)

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(deactivateSpy).not.toHaveBeenCalled()
  })

  it('Deactivate shows no warning colour when nobody is connected, and Cancel cancels', async () => {
    const deactivateSpy = vi.spyOn(productionsApi, 'deactivate')
    renderRoom([sport])
    await waitFor(() => expect(card('Sport')).toBeTruthy())
    fireEvent.click(within(card('Sport')).getByRole('button', { name: 'Deactivate' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Deactivate production' })
    expect(within(dialog).getByText('0').className).not.toContain('--nl-warning')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(deactivateSpy).not.toHaveBeenCalled()
  })

  it('Deactivate in the dialog deactivates the production', async () => {
    const deactivateSpy = vi.spyOn(productionsApi, 'deactivate').mockResolvedValue({ ...evening, status: 'inactive' })
    renderRoom([evening])
    await waitFor(() => expect(card('Evening News')).toBeTruthy())
    fireEvent.click(within(card('Evening News')).getByRole('button', { name: 'Deactivate' }))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Deactivate' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    await waitFor(() => expect(deactivateSpy).toHaveBeenCalledWith('p-evening'))
  })

  it('Delete asks in the new style, with Cancel focused', async () => {
    renderRoom([morning])
    await waitFor(() => expect(screen.getByText('Morning Show')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'More for Morning Show' }))
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Delete' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete production' })
    expect(dialog.textContent).toContain('Delete Morning Show? This cannot be undone.')
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }))
    expectNewStyle(dialog)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('Start with things to check is a new-look dialog with Cancel focused', async () => {
    const oneSource = production({ id: 'p-one', name: 'One camera', sources: [{ sourceId: 'cam-1', mixerInput: 'video_in_0' }] })
    const activateSpy = vi.spyOn(productionsApi, 'activate')
    renderRoom([oneSource])
    await waitFor(() => expect(screen.getAllByTestId('ready-hint').map((h) => h.textContent)).toEqual(['1 thing to check']))
    fireEvent.click(within(screen.getByText('One camera').closest('li')!).getByRole('button', { name: 'Activate' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Start One camera?' })
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }))
    expectNewStyle(dialog)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(activateSpy).not.toHaveBeenCalled()
  })

  it('Classic keeps its Deactivate dialog, orange count and logic', async () => {
    useLookStore.setState({ look: 'classic' })
    const deactivateSpy = vi.spyOn(productionsApi, 'deactivate').mockResolvedValue({ ...evening, status: 'inactive' })
    renderRoom([evening])
    await waitFor(() => expect(screen.getByText('Evening News')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByText('Deactivate Production')).toBeTruthy()
    expect(screen.getByText('Active users:').querySelector('span')!.className).toContain('text-orange-400')
    const buttons = screen.getAllByRole('button', { name: 'Deactivate' })
    fireEvent.click(buttons[buttons.length - 1]!)
    await waitFor(() => expect(deactivateSpy).toHaveBeenCalledWith('p-evening'))
    expect(screen.queryByText('Deactivate Production')).toBeNull()
  })

  it('Classic Deactivate is cancelled by Escape', async () => {
    useLookStore.setState({ look: 'classic' })
    const deactivateSpy = vi.spyOn(productionsApi, 'deactivate')
    renderRoom([evening])
    await waitFor(() => expect(screen.getByText('Evening News')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }))
    expect(screen.getByText('Deactivate Production')).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByText('Deactivate Production')).toBeNull()
    expect(deactivateSpy).not.toHaveBeenCalled()
  })
})

// A failed activation (studio#394): the backend accepts it (`activating`), then
// the production goes back to `inactive`. The row says so until dismissed or
// the next Activate, and the failed production is never made the active one.
describe('Failed activation (studio#394)', () => {
  const CEF = 'This Strom cannot run HTML sources (cefsrc missing)'

  async function activateMorning(activationError?: string) {
    vi.spyOn(productionsApi, 'activate').mockResolvedValue({ ...morning, status: 'activating' })
    vi.spyOn(productionsApi, 'get').mockResolvedValue({ ...morning, status: 'inactive', activationError })
    renderRoom([morning])
    await waitFor(() => expect(screen.getByText('Morning Show')).toBeTruthy())
    await waitFor(() => expect(useSourcesStore.getState().sources).toHaveLength(2))
    await waitFor(() => expect(useOutputsStore.getState().outputs).toHaveLength(2))
    fireEvent.click(screen.getByRole('button', { name: 'Activate' }))
  }

  const failureAlert = async (text: string) => {
    const message = await screen.findByText(text, {}, { timeout: 4000 })
    return message.closest('[role="alert"]') as HTMLElement
  }

  it('new look: shows the reason on the row, does not make it active, and Dismiss hides it', async () => {
    await activateMorning(CEF)
    const alert = await failureAlert(`Morning Show did not start: ${CEF}`)
    expect(alert).toBeTruthy()
    expect(screen.getByText('Morning Show').closest('li')!.contains(alert)).toBe(true)
    expect(useProductionStore.getState().activeProductionId).toBeNull()
    expect(screen.getByRole('button', { name: 'Activate' })).toBeTruthy()

    fireEvent.click(within(alert).getByRole('button', { name: 'Dismiss error for Morning Show' }))
    expect(screen.queryByText(`Morning Show did not start: ${CEF}`)).toBeNull()
  })

  it('new look: the error clears on the next Activate', async () => {
    await activateMorning()
    await failureAlert('Morning Show did not start.')
    vi.spyOn(productionsApi, 'activate').mockReturnValue(new Promise<ApiProduction>(() => {}))
    fireEvent.click(screen.getByRole('button', { name: 'Activate' }))
    expect(screen.queryByText('Morning Show did not start.')).toBeNull()
  })

  it('Classic: shows the error as an alert, does not make it active, and Dismiss hides it', async () => {
    useLookStore.setState({ look: 'classic' })
    await activateMorning(CEF)
    const alert = await failureAlert(`Morning Show did not start: ${CEF}`)
    expect(alert).toBeTruthy()
    expect(useProductionStore.getState().activeProductionId).toBeNull()

    fireEvent.click(within(alert).getByRole('button', { name: 'Dismiss error for Morning Show' }))
    expect(screen.queryByText(`Morning Show did not start: ${CEF}`)).toBeNull()
  })

  it('Classic: the error clears on the next Activate', async () => {
    useLookStore.setState({ look: 'classic' })
    await activateMorning()
    await failureAlert('Morning Show did not start.')
    vi.spyOn(productionsApi, 'activate').mockReturnValue(new Promise<ApiProduction>(() => {}))
    fireEvent.click(screen.getByRole('button', { name: 'Activate' }))
    expect(screen.queryByText('Morning Show did not start.')).toBeNull()
  })

  it('a production that reaches active is made the active one', async () => {
    vi.spyOn(productionsApi, 'activate').mockResolvedValue({ ...morning, status: 'activating' })
    vi.spyOn(productionsApi, 'get').mockResolvedValue({ ...morning, status: 'active' })
    renderRoom([morning])
    await waitFor(() => expect(useOutputsStore.getState().outputs).toHaveLength(2))
    await waitFor(() => expect(useSourcesStore.getState().sources).toHaveLength(2))
    fireEvent.click(screen.getByRole('button', { name: 'Activate' }))
    await waitFor(() => expect(useProductionStore.getState().activeProductionId).toBe('p-morning'), { timeout: 4000 })
    expect(screen.queryByText(/did not start/)).toBeNull()
  })
})
