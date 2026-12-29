// @vitest-environment jsdom
/**
 * New-look Production options (OL-116a, open-live-studio#327): a page with
 * sections behind `?look=new`, with every Classic option, the same saved
 * production from both looks, the same page for a new production, and a
 * question before unsaved changes are lost. Recordings are listed as outputs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, Link, RouterProvider } from 'react-router'
import type { ReactNode } from 'react'
import {
  graphicsApi, outputsApi, productionConfigsApi, productionsApi, serverInfoApi, sourcesApi,
  type ApiOutput, type ProductionConfig,
} from '@/lib/api'
import { PRODUCTION_PROPERTIES } from '@/lib/production-schema'
import { useLookStore } from '@/store/look.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useSourcesStore, type Source } from '@/store/sources.store'
import { useGraphicsStore } from '@/store/graphics.store'
import { useOutputsStore } from '@/store/outputs.store'
import { LIVE_OPTIONS_FOOTER, ProductionOptionsModal, ProductionsPanel } from '../ProductionsPanel'
import { ProductionsPage } from '@/pages/ProductionsPage'
import { MISSING_CONFIG_NAME, MISSING_NAME, NlProductionOptionsPage } from './NlProductionOptionsPage'
import { OPTIONS_SECTIONS, SECTION_PROPERTIES } from './productionOptionsSections'
import { UNSAVED_TITLE } from './UnsavedChanges'

vi.mock('@/hooks/useServerInfo', () => ({ refreshServerInfo: async () => {}, useServerInfo: () => ({ info: null, loaded: true }) }))

const TS = '2026-12-28T00:00:00.000Z'
const CAM1: Source = { id: 'cam-1', name: 'Cam 1', address: 'srt://cam1', streamType: 'srt', status: 'active', color: '#fff' }
const CAM2: Source = { id: 'cam-2', name: 'Cam 2', address: 'srt://cam2', streamType: 'srt', status: 'active', color: '#fff' }
const ARCHIVE: ApiOutput = { id: 'out-rec', name: 'Archive', outputType: 'recording', createdAt: TS, updatedAt: TS }
const STREAM: ApiOutput = { id: 'out-srt', name: 'Main stream', outputType: 'mpegtssrt', url: 'srt://dest:9000', createdAt: TS, updatedAt: TS }
const LOWER = { id: 'gfx-1', name: 'Lower third', url: 'https://gfx', createdAt: TS, updatedAt: TS }
const HD_NEWS: ProductionConfig = {
  _id: 'cfg-hd', name: 'HD news', createdAt: TS, updatedAt: TS,
  values: { ...Object.fromEntries(PRODUCTION_PROPERTIES.map((p) => [p.id, p.default])), pgm_resolution: '1920x1080', num_aux_buses: '2', aux2_pre: false },
}

function production(overrides: Partial<Production> = {}): Production {
  return {
    id: 'p1', name: 'Evening News', status: 'inactive',
    sources: [{ sourceId: 'cam-1', mixerInput: 'video_in_0' }, { sourceId: 'cam-2', mixerInput: 'video_in_1' }],
    graphicAssignments: [], outputAssignments: [], ...overrides,
  }
}

/** Every write either look sends, in order. */
let calls: string[] = []

function trackWrites() {
  calls = []
  const log = (name: string) => (...args: unknown[]) => { calls.push(`${name} ${JSON.stringify(args)}`) }
  vi.spyOn(productionsApi, 'create').mockImplementation(async (body) => {
    log('create')(body)
    return { id: 'new-1', name: body.name, status: 'inactive', sources: [], graphicAssignments: [], outputAssignments: [] } as unknown as Awaited<ReturnType<typeof productionsApi.create>>
  })
  vi.spyOn(productionsApi, 'update').mockImplementation(async (id, body) => {
    log('update')(id, body)
    return { id, name: body.name ?? '', status: 'inactive', sources: [], graphicAssignments: [], outputAssignments: [], values: body.values } as unknown as Awaited<ReturnType<typeof productionsApi.update>>
  })
  vi.spyOn(productionsApi, 'assignSource').mockImplementation(async (id, a) => { log('assignSource')(id, a); return { ...a, _rev: '1' } })
  vi.spyOn(productionsApi, 'unassignSource').mockImplementation(async (id, pad) => { log('unassignSource')(id, pad) })
  vi.spyOn(productionsApi, 'assignGraphic').mockImplementation(async (id, g) => { log('assignGraphic')(id, g); return { ...g, _rev: '1' } })
  vi.spyOn(productionsApi, 'unassignGraphic').mockImplementation(async (id, d) => { log('unassignGraphic')(id, d) })
  vi.spyOn(productionsApi, 'assignOutput').mockImplementation(async (id, outputId) => { log('assignOutput')(id, outputId); return { outputId, _rev: '1' } })
  vi.spyOn(productionsApi, 'unassignOutput').mockImplementation(async (id, outputId) => { log('unassignOutput')(id, outputId) })
  vi.spyOn(productionConfigsApi, 'create').mockImplementation(async (body) => { log('createConfig')(body); return { ...body, _id: 'cfg-new', createdAt: TS, updatedAt: TS } })
}

beforeEach(() => {
  vi.spyOn(productionConfigsApi, 'list').mockResolvedValue([HD_NEWS])
  vi.spyOn(sourcesApi, 'list').mockResolvedValue([
    { id: 'cam-1', name: 'Cam 1', address: 'srt://cam1', streamType: 'srt', status: 'active' },
    { id: 'cam-2', name: 'Cam 2', address: 'srt://cam2', streamType: 'srt', status: 'active' },
  ])
  vi.spyOn(graphicsApi, 'list').mockResolvedValue([LOWER])
  vi.spyOn(outputsApi, 'list').mockResolvedValue([ARCHIVE, STREAM])
  vi.spyOn(serverInfoApi, 'get').mockResolvedValue({ stromHost: 'strom.example' })
  useSourcesStore.setState({ sources: [CAM1, CAM2] })
  useGraphicsStore.setState({ graphics: [LOWER] })
  useOutputsStore.setState({ outputs: [ARCHIVE, STREAM], isLoading: false, lastFetchedAt: Date.now() })
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  // The list's polling is not under test here.
  useProductionsStore.setState({ productions: [], pendingStatus: {}, fetchAll: async () => {} })
  useLookStore.setState({ look: 'classic' })
  trackWrites()
})

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); useLookStore.setState({ look: 'classic' }) })

/** The page needs a data router (it blocks navigation away with unsaved changes), as in app.tsx. */
function renderInRouter(ui: ReactNode) {
  const router = createMemoryRouter([
    { path: '/productions', element: <>{ui}<Link to="/setup">Inputs and outputs</Link></> },
    { path: '/setup', element: <p>Setup page</p> },
  ], { initialEntries: ['/productions'] })
  render(<RouterProvider router={router} />)
  return router
}

function openSection(label: string) {
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Production options sections' })).getByRole('button', { name: label }))
}

function select(el: HTMLElement, value: string) {
  fireEvent.change(el, { target: { value } })
}

describe('sections', () => {
  it('every Classic configuration value is in exactly one section', () => {
    const shown = Object.values(SECTION_PROPERTIES).flatMap((groups) => groups.flatMap((g) => [...g.ids]))
    expect([...shown].sort()).toEqual(PRODUCTION_PROPERTIES.map((p) => p.id).sort())
    expect(new Set(shown).size).toBe(shown.length)
  })

  it('shows the nine sections, without numbers, only in the new look', async () => {
    useProductionsStore.setState({ productions: [production()] })

    useLookStore.setState({ look: 'new' })
    renderInRouter(<ProductionsPanel />)
    fireEvent.click(screen.getByRole('button', { name: /Options/ }))
    const nav = await screen.findByRole('navigation', { name: 'Production options sections' })
    const labels = within(nav).getAllByRole('button').map((b) => b.textContent)
    expect(labels).toEqual(['General', 'Sources', 'Guests', 'Graphics', 'Outputs', 'Picture quality', 'Audio', 'Picture in picture', 'Advanced'])
    expect(labels.join('')).not.toMatch(/\d/)
    expect(labels).toEqual(OPTIONS_SECTIONS.map((s) => s.label))
    // Not Classic's modal.
    expect(screen.queryByText('Production Options')).toBeNull()

    cleanup()
    useLookStore.setState({ look: 'classic' })
    renderInRouter(<ProductionsPanel />)
    fireEvent.click(screen.getByRole('button', { name: /Options/ }))
    expect(screen.getByText('Production Options')).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: 'Production options sections' })).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// Parity: both looks write the same production
// ---------------------------------------------------------------------------

/** Classic's config field: its label is not tied to the control, so find the control next to it. */
function classicField(label: string): HTMLElement {
  const el = screen.getByText(label).parentElement?.parentElement?.querySelector('select, input')
  if (!el) throw new Error(`no field for ${label}`)
  return el as HTMLElement
}

async function createInClassic(): Promise<string[]> {
  renderInRouter(<ProductionsPanel />)
  fireEvent.click(screen.getByRole('button', { name: '+ New Production' }))
  await screen.findByRole('option', { name: 'HD news' })
  fireEvent.change(screen.getByPlaceholderText('Evening News — May 1'), { target: { value: 'Match' } })
  fireEvent.change(document.querySelector('input[type="datetime-local"]')!, { target: { value: '2027-01-02T18:00' } })
  select(screen.getByRole('combobox', { name: 'Input 1 source' }), 'cam-1')
  select(screen.getByRole('combobox', { name: 'Input 2 source' }), 'cam-2')
  select(screen.getAllByDisplayValue('— none —')[0]!, 'gfx-1')
  fireEvent.click(screen.getByRole('button', { name: '+ New Output' }))
  select(screen.getByRole('combobox', { name: 'Output 1' }), 'out-rec')
  select(screen.getByRole('combobox', { name: 'Guest slots' }), '1')
  select(screen.getByDisplayValue('— load saved config —'), 'cfg-hd')
  select(classicField('PGM Frame Rate'), '50/1')
  fireEvent.click(screen.getByRole('checkbox', { name: /Save/ }))
  fireEvent.change(screen.getByPlaceholderText('Config name, e.g. HD Standard'), { target: { value: 'Match 50' } })
  calls = []
  fireEvent.click(screen.getByRole('button', { name: 'Create' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Create' })).toBeNull())
  return calls
}

async function createInNewLook(): Promise<string[]> {
  useLookStore.setState({ look: 'new' })
  renderInRouter(<ProductionsPanel />)
  fireEvent.click(screen.getByRole('button', { name: 'New production' }))
  expect(screen.getByRole('heading', { name: 'New production' })).toBeTruthy()
  await screen.findByRole('option', { name: 'HD news' })
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Match' } })
  fireEvent.change(screen.getByLabelText('Air time (optional)'), { target: { value: '2027-01-02T18:00' } })
  openSection('Sources')
  select(screen.getByRole('combobox', { name: 'Input 1 source' }), 'cam-1')
  select(screen.getByRole('combobox', { name: 'Input 2 source' }), 'cam-2')
  openSection('Graphics')
  select(screen.getByRole('combobox', { name: 'Graphics layer 1' }), 'gfx-1')
  openSection('Outputs')
  fireEvent.click(screen.getByRole('button', { name: 'Add existing output' }))
  select(screen.getByRole('combobox', { name: 'Output 1' }), 'out-rec')
  openSection('Guests')
  select(screen.getByRole('combobox', { name: 'Guest slots' }), '1')
  select(screen.getByLabelText('Load saved settings'), 'cfg-hd')
  openSection('Picture quality')
  select(screen.getAllByLabelText('Frame rate')[0]!, '50/1')
  fireEvent.click(screen.getByRole('checkbox', { name: 'Save these settings' }))
  fireEvent.change(screen.getByLabelText('Name of the saved settings'), { target: { value: 'Match 50' } })
  calls = []
  fireEvent.click(screen.getByRole('button', { name: 'Create' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Create' })).toBeNull())
  return calls
}

describe('parity with Classic', () => {
  it('a new production: both looks create the same production, with saved settings loaded and saved', async () => {
    const classic = await createInClassic()
    cleanup()
    trackWrites()
    const newLook = await createInNewLook()

    expect(classic.length).toBeGreaterThan(5)
    expect(newLook).toEqual(classic)
    expect(newLook[0]).toContain('createConfig')
    expect(newLook[0]).toContain('"Match 50"')
    expect(newLook.some((c) => c.startsWith('assignOutput') && c.includes('out-rec'))).toBe(true)
    const update = newLook.find((c) => c.startsWith('update'))!
    expect(update).toContain('"pgm_resolution":"1920x1080"')
    expect(update).toContain('"pgm_framerate":"50/1"')
    expect(update).toContain('"aux2_pre":false')
    // Back on the list afterwards.
    expect(screen.getByRole('button', { name: 'New production' })).toBeTruthy()
  })

  async function editInClassic(prod: Production) {
    render(<ProductionOptionsModal production={prod} onClose={() => {}} />)
    await screen.findByRole('option', { name: 'HD news' })
    calls = []
    const name = screen.getByDisplayValue('Evening News')
    fireEvent.change(name, { target: { value: 'Evening News late' } })
    fireEvent.blur(name)
    select(screen.getByRole('combobox', { name: 'Input 2 source' }), 'cam-1')
    select(classicField('PGM Resolution'), '1920x1080')
    select(classicField('AUX Buses'), '1')
    fireEvent.click(screen.getByRole('radio', { checked: false }))
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(calls.some((c) => c.startsWith('update') && c.includes('values'))).toBe(true))
    return calls
  }

  async function editInNewLook(prod: Production) {
    const onClose = vi.fn()
    renderInRouter(<NlProductionOptionsPage production={prod} onClose={onClose} />)
    await screen.findByRole('option', { name: 'HD news' })
    calls = []
    const name = screen.getByLabelText('Name')
    fireEvent.change(name, { target: { value: 'Evening News late' } })
    fireEvent.blur(name)
    openSection('Sources')
    select(screen.getByRole('combobox', { name: 'Input 2 source' }), 'cam-1')
    openSection('Picture quality')
    select(screen.getAllByLabelText('Resolution')[0]!, '1920x1080')
    openSection('Audio')
    select(screen.getByLabelText('AUX buses'), '1')
    fireEvent.click(screen.getByRole('button', { name: 'After fader' }))
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    return calls
  }

  it('an existing production: the same changes save the same production from both looks', async () => {
    const prod = production({ values: { ...HD_NEWS.values, pgm_resolution: '1280x720' } })
    useProductionsStore.setState({ productions: [prod] })
    const classic = await editInClassic(prod)
    cleanup()
    trackWrites()
    useProductionsStore.setState({ productions: [prod] })
    const newLook = await editInNewLook(prod)

    expect(newLook).toEqual(classic)
    expect(newLook).toContainEqual(`update ${JSON.stringify(['p1', { name: 'Evening News late' }])}`)
    expect(newLook).toContainEqual(`assignSource ${JSON.stringify(['p1', { mixerInput: 'video_in_1', sourceId: 'cam-1' }])}`)
    const values = newLook.find((c) => c.includes('"values"'))!
    expect(values).toContain('"pgm_resolution":"1920x1080"')
    expect(values).toContain('"num_aux_buses":"1"')
    expect(values).toContain('"aux1_pre":false')
  })

  it('a production made in Classic opens in the new look with everything in place', async () => {
    const prod = production({
      values: { ...HD_NEWS.values, multiview_framerate: '50/1', num_pips: '2', mix_latency: 250, ebu_main: true },
      sources: [
        { sourceId: 'cam-2', mixerInput: 'video_in_0' },
        { sourceId: 'cam-1', mixerInput: 'video_in_1' },
        { sourceId: 'Whip', mixerInput: 'video_in_15', returnFeed: { synced: 'program-minus' } },
      ],
      graphicAssignments: [{ dskInput: 'dsk_in_1', graphicId: 'gfx-1' }],
      outputAssignments: [{ outputId: 'out-srt' }, { outputId: 'out-rec' }],
      airTime: '2027-01-02T17:00:00.000Z',
    })
    useProductionsStore.setState({ productions: [prod] })
    renderInRouter(<NlProductionOptionsPage production={prod} onClose={() => {}} />)

    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Evening News')
    expect((screen.getByLabelText('Air time (optional)') as HTMLInputElement).value).not.toBe('')
    openSection('Sources')
    expect((screen.getByRole('combobox', { name: 'Input 1 source' }) as HTMLSelectElement).value).toBe('cam-2')
    expect((screen.getByRole('combobox', { name: 'Input 2 source' }) as HTMLSelectElement).value).toBe('cam-1')
    expect(screen.queryByRole('combobox', { name: 'Input 3 source' })).toBeNull()
    openSection('Guests')
    expect((screen.getByRole('combobox', { name: 'Guest slots' }) as HTMLSelectElement).value).toBe('1')
    openSection('Graphics')
    expect((screen.getByRole('combobox', { name: 'Graphics layer 2' }) as HTMLSelectElement).value).toBe('gfx-1')
    openSection('Outputs')
    expect((screen.getByRole('combobox', { name: 'Output 1' }) as HTMLSelectElement).value).toBe('out-srt')
    expect((screen.getByRole('combobox', { name: 'Output 2' }) as HTMLSelectElement).value).toBe('out-rec')
    openSection('Picture quality')
    expect((screen.getAllByLabelText('Resolution')[0] as HTMLSelectElement).value).toBe('1920x1080')
    expect((screen.getAllByLabelText('Frame rate')[1] as HTMLSelectElement).value).toBe('50/1')
    openSection('Audio')
    expect((screen.getByLabelText('AUX buses') as HTMLSelectElement).value).toBe('2')
    expect(screen.getByRole('group', { name: 'AUX 2 send' }).querySelector('[aria-pressed="true"]')?.textContent).toBe('After fader')
    expect((screen.getByRole('checkbox', { name: 'Loudness meter on Main (EBU R128)' }) as HTMLInputElement).checked).toBe(true)
    openSection('Picture in picture')
    expect((screen.getByLabelText('PiP slots') as HTMLSelectElement).value).toBe('2')
    openSection('Advanced')
    expect((screen.getByLabelText('Mix latency (ms)') as HTMLInputElement).value).toBe('250')
    // Nothing was written just by opening it.
    expect(calls).toEqual([])
  })

  it('values saved from the new look open in Classic', async () => {
    const prod = production({ values: { ...HD_NEWS.values } })
    useProductionsStore.setState({ productions: [prod] })
    const onClose = vi.fn()
    renderInRouter(<NlProductionOptionsPage production={prod} onClose={onClose} />)
    openSection('Picture quality')
    select(screen.getAllByLabelText('Frame rate')[0]!, '60/1')
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    const saved = vi.mocked(productionsApi.update).mock.calls.at(-1)![1].values!
    cleanup()

    render(<ProductionOptionsModal production={production({ values: saved })} onClose={() => {}} />)
    expect((classicField('PGM Frame Rate') as HTMLSelectElement).value).toBe('60/1')
    expect((classicField('PGM Resolution') as HTMLSelectElement).value).toBe('1920x1080')
  })
})

// ---------------------------------------------------------------------------
// Recordings are outputs (#319 requirement 4)
// ---------------------------------------------------------------------------

describe('outputs', () => {
  it('lists a recording as an output by its own name, with the streams', () => {
    const prod = production({ outputAssignments: [{ outputId: 'out-srt' }, { outputId: 'out-rec' }] })
    useProductionsStore.setState({ productions: [prod] })
    renderInRouter(<NlProductionOptionsPage production={prod} onClose={() => {}} initialSection="outputs" />)
    const rec = screen.getByRole('combobox', { name: 'Output 2' }) as HTMLSelectElement
    expect(rec.selectedOptions[0]?.textContent).toBe('Archive')
    expect(rec.parentElement?.textContent).toContain('Recording')
    expect((screen.getByRole('combobox', { name: 'Output 1' }) as HTMLSelectElement).selectedOptions[0]?.textContent).toBe('Main stream')
  })

  it('while running: says what can change, lists the outputs, and the settings are read-only', async () => {
    const prod = production({ status: 'active', outputAssignments: [{ outputId: 'out-srt' }, { outputId: 'out-rec' }], values: { ...HD_NEWS.values } })
    useProductionsStore.setState({ productions: [prod] })
    renderInRouter(<NlProductionOptionsPage production={prod} onClose={() => {}} initialSection="outputs" />)
    expect(screen.getByText(LIVE_OPTIONS_FOOTER)).toBeTruthy()
    expect(screen.getByText('Archive').parentElement?.textContent).toBe('RecordingArchive')
    expect(screen.getByText('Main stream')).toBeTruthy()
    expect(screen.queryByRole('combobox')).toBeNull()
    openSection('Picture quality')
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.getAllByText('HD (1920×1080)').length).toBeGreaterThan(0)
    expect((await screen.findByLabelText('Load saved settings') as HTMLSelectElement).disabled).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// Unsaved changes are not lost without a question
// ---------------------------------------------------------------------------

describe('unsaved changes', () => {
  function renderEdit() {
    const prod = production({ values: { ...HD_NEWS.values } })
    useProductionsStore.setState({ productions: [prod] })
    const onClose = vi.fn()
    const router = renderInRouter(<NlProductionOptionsPage production={prod} onClose={onClose} initialSection="picture" />)
    return { onClose, router }
  }
  const valueWrites = () => vi.mocked(productionsApi.update).mock.calls.filter(([, body]) => body.values)

  it('Back without changes leaves at once', () => {
    const { onClose } = renderEdit()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(onClose).toHaveBeenCalledOnce()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('Back with changes asks; Keep editing stays, Leave without saving drops them', () => {
    const { onClose } = renderEdit()
    select(screen.getAllByLabelText('Resolution')[0]!, '3840x2160')
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    const dialog = screen.getByRole('alertdialog', { name: UNSAVED_TITLE })
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Keep editing' }))

    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    expect((screen.getAllByLabelText('Resolution')[0] as HTMLSelectElement).value).toBe('3840x2160')

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    fireEvent.click(screen.getByRole('button', { name: 'Leave without saving' }))
    expect(onClose).toHaveBeenCalledOnce()
    expect(valueWrites()).toEqual([])
  })

  it('Save and leave saves the changes first', async () => {
    const { onClose } = renderEdit()
    select(screen.getAllByLabelText('Resolution')[0]!, '3840x2160')
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save and leave' }))
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(valueWrites()).toHaveLength(1)
    expect(valueWrites()[0]![1].values!.pgm_resolution).toBe('3840x2160')
  })

  it('going to another page in Studio asks too', async () => {
    const { router } = renderEdit()
    select(screen.getAllByLabelText('Resolution')[0]!, '3840x2160')
    fireEvent.click(screen.getByRole('link', { name: 'Inputs and outputs' }))
    await screen.findByRole('alertdialog')
    expect(router.state.location.pathname).toBe('/productions')

    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    expect(router.state.location.pathname).toBe('/productions')

    fireEvent.click(screen.getByRole('link', { name: 'Inputs and outputs' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Leave without saving' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/setup'))
    expect(valueWrites()).toEqual([])
  })

  it('the Saved settings tab above the page asks too', async () => {
    useProductionsStore.setState({ productions: [production({ values: { ...HD_NEWS.values } })] })
    useLookStore.setState({ look: 'new' })
    renderInRouter(<ProductionsPage />)
    const savedSettingsTab = () => screen.getByRole('button', { name: 'Saved settings' })

    // Nothing changed: the tab switches at once.
    fireEvent.click(screen.getByRole('button', { name: /Options/ }))
    openSection('Picture quality')
    fireEvent.click(savedSettingsTab())
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(await screen.findByRole('button', { name: 'New saved settings' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Productions' }))
    fireEvent.click(screen.getByRole('button', { name: /Options/ }))
    openSection('Picture quality')
    select(screen.getAllByLabelText('Resolution')[0]!, '3840x2160')
    fireEvent.click(savedSettingsTab())
    await screen.findByRole('alertdialog')
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    expect((screen.getAllByLabelText('Resolution')[0] as HTMLSelectElement).value).toBe('3840x2160')
    expect(screen.queryByRole('button', { name: 'New saved settings' })).toBeNull()

    fireEvent.click(savedSettingsTab())
    fireEvent.click(await screen.findByRole('button', { name: 'Save and leave' }))
    expect(await screen.findByRole('button', { name: 'New saved settings' })).toBeTruthy()
    expect(valueWrites()).toHaveLength(1)
    expect(valueWrites()[0]![1].values!.pgm_resolution).toBe('3840x2160')
  })

  it('the Saved settings tab asks before a new production is lost', async () => {
    useLookStore.setState({ look: 'new' })
    renderInRouter(<ProductionsPage />)
    fireEvent.click(screen.getByRole('button', { name: 'New production' }))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Match' } })
    fireEvent.click(screen.getByRole('button', { name: 'Saved settings' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).queryByRole('button', { name: 'Save and leave' })).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }))
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Match')

    fireEvent.click(screen.getByRole('button', { name: 'Saved settings' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Leave without saving' }))
    expect(await screen.findByRole('button', { name: 'New saved settings' })).toBeTruthy()
    expect(vi.mocked(productionsApi.create)).not.toHaveBeenCalled()
  })

  it('Create says what is missing instead of being greyed out', async () => {
    useLookStore.setState({ look: 'new' })
    renderInRouter(<ProductionsPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'New production' }))
    openSection('Outputs')
    const create = screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement
    expect(create.disabled).toBe(false)
    fireEvent.click(create)
    expect(screen.getByRole('alert').textContent).toBe(MISSING_NAME)
    // Back on General, where the name goes.
    expect(screen.getByLabelText('Name')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Match' } })
    fireEvent.click(screen.getByLabelText('Save these settings'))
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    expect(screen.getByRole('alert').textContent).toBe(MISSING_CONFIG_NAME)
    expect(vi.mocked(productionsApi.create)).not.toHaveBeenCalled()
  })

  it('closing or reloading the tab asks while there are changes', () => {
    renderEdit()
    const before = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(before)
    expect(before.defaultPrevented).toBe(false)

    select(screen.getAllByLabelText('Resolution')[0]!, '3840x2160')
    const after = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(after)
    expect(after.defaultPrevented).toBe(true)
  })

  it('a new production asks before what was entered is lost, and offers no save', async () => {
    useLookStore.setState({ look: 'new' })
    renderInRouter(<ProductionsPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'New production' }))
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    // Nothing entered: straight back to the list.
    expect(screen.getByRole('button', { name: 'New production' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'New production' }))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Match' } })
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).queryByRole('button', { name: 'Save and leave' })).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }))
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Match')

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Leave without saving' })) })
    expect(screen.getByRole('button', { name: 'New production' })).toBeTruthy()
    expect(vi.mocked(productionsApi.create)).not.toHaveBeenCalled()
  })
})
