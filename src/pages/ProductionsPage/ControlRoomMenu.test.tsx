// @vitest-environment jsdom
/**
 * Control room in the new-look menu always opens the list of productions
 * (OL-124a, open-live-studio#368), also from Production options, New
 * production and the Saved settings tab. Unsaved changes are asked about first
 * with the existing question, and Keep editing stays.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import {
  graphicsApi, outputsApi, productionConfigsApi, productionsApi, serverInfoApi, sourcesApi, statusApi,
  type ApiOutput, type ProductionConfig,
} from '@/lib/api'
import { PRODUCTION_PROPERTIES } from '@/lib/production-schema'
import { useLookStore } from '@/store/look.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useSourcesStore, type Source } from '@/store/sources.store'
import { useGraphicsStore } from '@/store/graphics.store'
import { useOutputsStore } from '@/store/outputs.store'
import { NavBar } from '@/components/layout/NavBar'
import { UNSAVED_TITLE } from '@/pages/SetupPage/new-look/UnsavedChanges'
import { ProductionsPage } from '.'

vi.mock('@/hooks/useServerInfo', () => ({ refreshServerInfo: async () => {}, useServerInfo: () => ({ info: null, loaded: true }) }))

const TS = '2026-12-28T00:00:00.000Z'
const CAM1: Source = { id: 'cam-1', name: 'Cam 1', address: 'srt://cam1', streamType: 'srt', status: 'active', color: '#fff' }
const CAM2: Source = { id: 'cam-2', name: 'Cam 2', address: 'srt://cam2', streamType: 'srt', status: 'active', color: '#fff' }
const STREAM: ApiOutput = { id: 'out-srt', name: 'Main stream', outputType: 'mpegtssrt', url: 'srt://dest:9000', createdAt: TS, updatedAt: TS }
const HD_NEWS: ProductionConfig = {
  _id: 'cfg-hd', name: 'HD news', createdAt: TS, updatedAt: TS,
  values: { ...Object.fromEntries(PRODUCTION_PROPERTIES.map((p) => [p.id, p.default])), pgm_resolution: '1920x1080' },
}
const PROD: Production = {
  id: 'p1', name: 'Evening News', status: 'inactive',
  sources: [{ sourceId: 'cam-1', mixerInput: 'video_in_0' }, { sourceId: 'cam-2', mixerInput: 'video_in_1' }],
  graphicAssignments: [], outputAssignments: [], values: { ...HD_NEWS.values },
}

beforeEach(() => {
  vi.spyOn(statusApi, 'get').mockImplementation(() => new Promise<never>(() => {}))
  vi.spyOn(productionConfigsApi, 'list').mockResolvedValue([HD_NEWS])
  vi.spyOn(sourcesApi, 'list').mockResolvedValue([
    { id: 'cam-1', name: 'Cam 1', address: 'srt://cam1', streamType: 'srt', status: 'active' },
    { id: 'cam-2', name: 'Cam 2', address: 'srt://cam2', streamType: 'srt', status: 'active' },
  ])
  vi.spyOn(graphicsApi, 'list').mockResolvedValue([])
  vi.spyOn(outputsApi, 'list').mockResolvedValue([STREAM])
  vi.spyOn(serverInfoApi, 'get').mockResolvedValue({ stromHost: 'strom.example' })
  vi.spyOn(productionsApi, 'update').mockImplementation(async (id, body) =>
    ({ ...PROD, id, values: body.values }) as unknown as Awaited<ReturnType<typeof productionsApi.update>>)
  vi.spyOn(productionsApi, 'create').mockImplementation(async () => { throw new Error('not expected') })
  useSourcesStore.setState({ sources: [CAM1, CAM2] })
  useGraphicsStore.setState({ graphics: [] })
  useOutputsStore.setState({ outputs: [STREAM], isLoading: false, lastFetchedAt: Date.now() })
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  useProductionsStore.setState({ productions: [PROD], pendingStatus: {}, fetchAll: async () => {} })
  useLookStore.setState({ look: 'new' })
})

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); useLookStore.setState({ look: 'classic' }) })

/** The menu and the page together, in a data router as in app.tsx. */
function renderControlRoom() {
  const router = createMemoryRouter([
    { path: '/productions', element: <><NavBar /><ProductionsPage /></> },
    { path: '/setup', element: <><NavBar /><p>Setup page</p></> },
  ], { initialEntries: ['/productions'] })
  render(<RouterProvider router={router} />)
  return router
}

const controlRoomLink = () => within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Control room' })
const optionsNav = () => screen.queryByRole('navigation', { name: 'Production options sections' })
/** The list of productions: its New production button, which the options pages do not have. */
const listShown = () => screen.queryByRole('button', { name: 'New production' }) !== null && optionsNav() === null

function openOptions() {
  fireEvent.click(screen.getByRole('button', { name: /Options/ }))
  expect(optionsNav()).not.toBeNull()
}

function changeResolution() {
  fireEvent.click(within(optionsNav()!).getByRole('button', { name: 'Picture quality' }))
  fireEvent.change(screen.getAllByLabelText('Resolution')[0]!, { target: { value: '3840x2160' } })
}

describe('Control room in the new-look menu', () => {
  it('opens the list from Production options without changes', async () => {
    renderControlRoom()
    openOptions()
    fireEvent.click(controlRoomLink())
    await waitFor(() => expect(listShown()).toBe(true))
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('opens the list from New production', async () => {
    renderControlRoom()
    fireEvent.click(screen.getByRole('button', { name: 'New production' }))
    expect(screen.getByLabelText('Name')).toBeTruthy()
    fireEvent.click(controlRoomLink())
    await waitFor(() => expect(listShown()).toBe(true))
  })

  it('asks first with unsaved changes; Keep editing stays, Leave without saving opens the list', async () => {
    const router = renderControlRoom()
    openOptions()
    changeResolution()

    fireEvent.click(controlRoomLink())
    const dialog = await screen.findByRole('alertdialog', { name: UNSAVED_TITLE })
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Keep editing' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(optionsNav()).not.toBeNull()
    expect((screen.getAllByLabelText('Resolution')[0] as HTMLSelectElement).value).toBe('3840x2160')
    expect(router.state.location.state).toBeNull()

    fireEvent.click(controlRoomLink())
    fireEvent.click(await screen.findByRole('button', { name: 'Leave without saving' }))
    await waitFor(() => expect(listShown()).toBe(true))
    expect(vi.mocked(productionsApi.update)).not.toHaveBeenCalled()
  })

  it('Save and leave saves, then opens the list', async () => {
    renderControlRoom()
    openOptions()
    changeResolution()
    fireEvent.click(controlRoomLink())
    fireEvent.click(await screen.findByRole('button', { name: 'Save and leave' }))
    await waitFor(() => expect(listShown()).toBe(true))
    const valueWrites = vi.mocked(productionsApi.update).mock.calls.filter(([, body]) => body.values)
    expect(valueWrites).toHaveLength(1)
  })

  it('selects the Productions tab from Saved settings', async () => {
    renderControlRoom()
    fireEvent.click(screen.getByRole('tab', { name: 'Saved settings' }))
    expect(await screen.findByRole('button', { name: 'New saved settings' })).toBeTruthy()
    fireEvent.click(controlRoomLink())
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Productions' }).getAttribute('aria-selected')).toBe('true'))
    expect(listShown()).toBe(true)
  })

  it('opens the list when coming from Inputs and outputs', async () => {
    const router = renderControlRoom()
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Inputs and outputs' }))
    await screen.findByText('Setup page')
    fireEvent.click(controlRoomLink())
    await waitFor(() => expect(listShown()).toBe(true))
    expect(router.state.location.pathname).toBe('/productions')
  })
})
