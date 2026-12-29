// @vitest-environment jsdom
/**
 * Multiviewer tiles: Standard or Large, under Picture quality in the new-look
 * Production options (OL-116e, open-live-studio#331). Saved as
 * `values.multiview_layout` (open-live OL-121, docs/specs/multiviewer-tile-layout.md
 * §2.2); applies from the next activation; a running Strom that cannot build
 * Large reports `multiview-layout-not-applied` (§2.4), shown next to the value.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import type { ReactNode } from 'react'
import { graphicsApi, outputsApi, productionConfigsApi, productionsApi, serverInfoApi, sourcesApi, type ProductionConfig } from '@/lib/api'
import type { ActivationWarning } from '@/lib/activation-warnings'
import { PRODUCTION_PROPERTIES } from '@/lib/production-schema'
import { useLookStore } from '@/store/look.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useSourcesStore, type Source } from '@/store/sources.store'
import { useGraphicsStore } from '@/store/graphics.store'
import { useOutputsStore } from '@/store/outputs.store'
import { ProductionOptionsModal } from '../ProductionsPanel'
import { NlNewProductionPage, NlProductionOptionsPage } from './NlProductionOptionsPage'

vi.mock('@/hooks/useServerInfo', () => ({ refreshServerInfo: async () => {}, useServerInfo: () => ({ info: null, loaded: true }) }))

const TS = '2026-12-29T00:00:00.000Z'
const CAM1: Source = { id: 'cam-1', name: 'Cam 1', address: 'srt://cam1', streamType: 'srt', status: 'active', color: '#fff' }
const CAM2: Source = { id: 'cam-2', name: 'Cam 2', address: 'srt://cam2', streamType: 'srt', status: 'active', color: '#fff' }
const DEFAULTS = Object.fromEntries(PRODUCTION_PROPERTIES.map((p) => [p.id, p.default]))
const LARGE_CFG: ProductionConfig = { _id: 'cfg-large', name: 'Large tiles', createdAt: TS, updatedAt: TS, values: { ...DEFAULTS, multiview_layout: 'large' } }
const NOT_APPLIED: ActivationWarning = {
  type: 'multiview-layout-not-applied',
  requestedLayout: 'large',
  appliedLayout: 'standard',
  reason: 'strom-capability-missing',
  message: 'This Strom cannot show large multiviewer tiles yet; the standard layout is used.',
}

function production(overrides: Partial<Production> = {}): Production {
  return {
    id: 'p1', name: 'Evening News', status: 'inactive',
    sources: [{ sourceId: 'cam-1', mixerInput: 'video_in_0' }, { sourceId: 'cam-2', mixerInput: 'video_in_1' }],
    graphicAssignments: [], outputAssignments: [], ...overrides,
  }
}

beforeEach(() => {
  vi.spyOn(productionConfigsApi, 'list').mockResolvedValue([LARGE_CFG])
  vi.spyOn(sourcesApi, 'list').mockResolvedValue([
    { id: 'cam-1', name: 'Cam 1', address: 'srt://cam1', streamType: 'srt', status: 'active' },
    { id: 'cam-2', name: 'Cam 2', address: 'srt://cam2', streamType: 'srt', status: 'active' },
  ])
  vi.spyOn(graphicsApi, 'list').mockResolvedValue([])
  vi.spyOn(outputsApi, 'list').mockResolvedValue([])
  vi.spyOn(serverInfoApi, 'get').mockResolvedValue({ stromHost: 'strom.example' })
  vi.spyOn(productionsApi, 'update').mockImplementation(async (id, body) => (
    { id, name: body.name ?? '', status: 'inactive', sources: [], graphicAssignments: [], outputAssignments: [], values: body.values } as unknown as Awaited<ReturnType<typeof productionsApi.update>>
  ))
  vi.spyOn(productionsApi, 'create').mockImplementation(async (body) => (
    { id: 'new-1', name: body.name, status: 'inactive', sources: [], graphicAssignments: [], outputAssignments: [] } as unknown as Awaited<ReturnType<typeof productionsApi.create>>
  ))
  vi.spyOn(productionsApi, 'assignSource').mockImplementation(async (_id, a) => ({ ...a, _rev: '1' }))
  useSourcesStore.setState({ sources: [CAM1, CAM2] })
  useGraphicsStore.setState({ graphics: [] })
  useOutputsStore.setState({ outputs: [], isLoading: false, lastFetchedAt: Date.now() })
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  useProductionsStore.setState({ productions: [], pendingStatus: {}, fetchAll: async () => {} })
  useLookStore.setState({ look: 'new' })
})

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); useLookStore.setState({ look: 'classic' }) })

function renderInRouter(ui: ReactNode) {
  const router = createMemoryRouter([{ path: '/productions', element: ui }], { initialEntries: ['/productions'] })
  render(<RouterProvider router={router} />)
}

function openPictureQuality() {
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Production options sections' })).getByRole('button', { name: 'Picture quality' }))
}

function tiles() {
  return screen.getByRole('combobox', { name: 'Tiles' }) as HTMLSelectElement
}

function savedValues() {
  const call = vi.mocked(productionsApi.update).mock.calls.find(([, body]) => body.values !== undefined)
  if (!call) throw new Error('values were not saved')
  return call[1].values!
}

describe('Multiviewer tiles (OL-116e)', () => {
  it('is under Picture quality, Multiviewer, with Standard and Large; Standard when nothing is stored', () => {
    // A production saved before the setting existed has no multiview_layout.
    const { multiview_layout: _omit, ...older } = DEFAULTS
    void _omit
    const prod = production({ values: older })
    useProductionsStore.setState({ productions: [prod] })
    renderInRouter(<NlProductionOptionsPage production={prod} onClose={() => {}} />)
    openPictureQuality()

    expect(within(screen.getByRole('heading', { name: 'Multiviewer' }).parentElement!).getByRole('combobox', { name: 'Tiles' })).toBe(tiles())
    expect([...tiles().options].map((o) => o.textContent)).toEqual(['Standard', 'Large'])
    expect(tiles().value).toBe('standard')
    expect(screen.getByText(/Applies from the next activation\./)).toBeTruthy()
    expect(tiles().getAttribute('aria-describedby')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('Large is saved as values.multiview_layout with Done', async () => {
    const prod = production({ values: { ...DEFAULTS } })
    useProductionsStore.setState({ productions: [prod] })
    const onClose = vi.fn()
    renderInRouter(<NlProductionOptionsPage production={prod} onClose={onClose} />)
    openPictureQuality()
    fireEvent.change(tiles(), { target: { value: 'large' } })
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())

    expect(savedValues()).toMatchObject({ multiview_layout: 'large', pgm_resolution: DEFAULTS.pgm_resolution })
  })

  it('a saved Large opens as Large, and Classic keeps it when it saves other values', async () => {
    const prod = production({ values: { ...DEFAULTS, multiview_layout: 'large' } })
    useProductionsStore.setState({ productions: [prod] })
    renderInRouter(<NlProductionOptionsPage production={prod} onClose={() => {}} />)
    openPictureQuality()
    expect(tiles().value).toBe('large')
    cleanup()

    // Classic has no control for it (spec §7) but must not drop it.
    useLookStore.setState({ look: 'classic' })
    render(<ProductionOptionsModal production={prod} onClose={() => {}} />)
    expect(screen.queryByText('Multiviewer Tiles')).toBeNull()
    const pgm = screen.getByText('PGM Resolution').parentElement!.parentElement!.querySelector('select')!
    fireEvent.change(pgm, { target: { value: '1920x1080' } })
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(savedValues()).toMatchObject({ multiview_layout: 'large', pgm_resolution: '1920x1080' }))
  })

  it('loading saved settings brings their tile choice', async () => {
    const prod = production({ values: { ...DEFAULTS } })
    useProductionsStore.setState({ productions: [prod] })
    renderInRouter(<NlProductionOptionsPage production={prod} onClose={() => {}} />)
    await screen.findByRole('option', { name: 'Large tiles' })
    fireEvent.change(screen.getByLabelText('Load saved settings'), { target: { value: 'cfg-large' } })
    openPictureQuality()
    expect(tiles().value).toBe('large')
  })

  it('a new production can be created with Large', async () => {
    const onCreated = vi.fn()
    renderInRouter(<NlNewProductionPage onClose={() => {}} onCreated={onCreated} />)
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Match' } })
    openPictureQuality()
    expect(tiles().value).toBe('standard')
    fireEvent.change(tiles(), { target: { value: 'large' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(onCreated).toHaveBeenCalled())

    expect(savedValues()).toMatchObject({ multiview_layout: 'large' })
  })

  describe('while the production runs', () => {
    it('shows the choice read-only, and that this Strom used the standard tiles', () => {
      const prod = production({ status: 'active', values: { ...DEFAULTS, multiview_layout: 'large' }, activationWarnings: [NOT_APPLIED] })
      useProductionsStore.setState({ productions: [prod] })
      renderInRouter(<NlProductionOptionsPage production={prod} onClose={() => {}} initialSection="picture" />)

      expect(screen.queryByRole('combobox', { name: 'Tiles' })).toBeNull()
      expect(screen.getByText('Tiles').parentElement!.textContent).toContain('Large')
      expect(screen.getByRole('alert').textContent).toBe(NOT_APPLIED.message)
    })

    it('shows no warning when Large was applied (or the backend sent none)', () => {
      const prod = production({ status: 'active', values: { ...DEFAULTS, multiview_layout: 'large' }, activationWarnings: [{ type: 'recording-no-audio', message: 'No audio.' }] })
      useProductionsStore.setState({ productions: [prod] })
      renderInRouter(<NlProductionOptionsPage production={prod} onClose={() => {}} initialSection="picture" />)

      expect(screen.queryByRole('alert')).toBeNull()
    })
  })
})
