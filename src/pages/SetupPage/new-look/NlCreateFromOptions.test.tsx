// @vitest-environment jsdom
/**
 * New-look Production options (OL-116c, open-live-studio#329): "+ New source"
 * and "+ New output" create the item with the existing `POST /sources` and
 * `POST /outputs`, and put it in the production in the same step.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import type { ReactNode } from 'react'
import { outputsApi, productionConfigsApi, productionsApi, serverInfoApi, sourcesApi, type ApiOutput } from '@/lib/api'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useSourcesStore, type Source } from '@/store/sources.store'
import { useOutputsStore } from '@/store/outputs.store'
import { useStorageStore } from '@/store/storage.store'
import { NlNewProductionPage, NlProductionOptionsPage } from './NlProductionOptionsPage'
import { newOutputConflict, newOutputSlot, newSourceSlot } from './NlCreateFromOptions'

vi.mock('@/hooks/useServerInfo', () => ({ refreshServerInfo: async () => {}, useServerInfo: () => ({ info: null, loaded: true }) }))

const TS = '2026-12-28T00:00:00.000Z'
const CAM1: Source = { id: 'cam-1', name: 'Cam 1', address: 'srt://cam1', streamType: 'srt', status: 'active', color: '#fff' }
const CAM2: Source = { id: 'cam-2', name: 'Cam 2', address: 'srt://cam2', streamType: 'srt', status: 'active', color: '#fff' }
const ARCHIVE: ApiOutput = { id: 'out-rec', name: 'Archive', outputType: 'recording', createdAt: TS, updatedAt: TS }
const ARCHIVE2: ApiOutput = { id: 'out-rec-2', name: 'Archive 2', outputType: 'recording', createdAt: TS, updatedAt: TS }
const STREAM: ApiOutput = { id: 'out-srt', name: 'Main stream', outputType: 'mpegtssrt', url: 'srt://dest:9000', createdAt: TS, updatedAt: TS }
const NEW_OUTPUT: ApiOutput = { id: 'out-new', name: 'CDN feed', outputType: 'mpegtssrt', url: 'srt://cdn.example.com:9000?mode=caller', createdAt: TS, updatedAt: TS }

function production(overrides: Partial<Production> = {}): Production {
  return {
    id: 'p1', name: 'Evening News', status: 'inactive',
    sources: [{ sourceId: 'cam-1', mixerInput: 'video_in_0' }, { sourceId: 'cam-2', mixerInput: 'video_in_1' }],
    graphicAssignments: [], outputAssignments: [], ...overrides,
  }
}

let calls: string[] = []

beforeEach(() => {
  calls = []
  const log = (name: string) => (...args: unknown[]) => { calls.push(`${name} ${JSON.stringify(args)}`) }
  vi.spyOn(productionConfigsApi, 'list').mockResolvedValue([])
  vi.spyOn(serverInfoApi, 'get').mockResolvedValue({ stromHost: 'strom.example' })
  vi.spyOn(sourcesApi, 'create').mockImplementation(async (body) => {
    log('createSource')(body)
    return { ...body, id: 'web-1' }
  })
  vi.spyOn(outputsApi, 'create').mockImplementation(async (body) => {
    log('createOutput')(body)
    return NEW_OUTPUT
  })
  vi.spyOn(productionsApi, 'create').mockImplementation(async (body) => {
    log('create')(body)
    return { id: 'new-1', name: body.name, status: 'inactive', sources: [], graphicAssignments: [], outputAssignments: [] } as unknown as Awaited<ReturnType<typeof productionsApi.create>>
  })
  vi.spyOn(productionsApi, 'update').mockImplementation(async (id, body) => {
    log('update')(id, body)
    return { id, name: body.name ?? '', status: 'inactive', sources: [], graphicAssignments: [], outputAssignments: [] } as unknown as Awaited<ReturnType<typeof productionsApi.update>>
  })
  vi.spyOn(productionsApi, 'assignSource').mockImplementation(async (id, a) => { log('assignSource')(id, a); return { ...a, _rev: '1' } })
  vi.spyOn(productionsApi, 'assignOutput').mockImplementation(async (id, outputId) => { log('assignOutput')(id, outputId); return { outputId, _rev: '1' } })
  useSourcesStore.setState({ sources: [CAM1, CAM2] })
  useOutputsStore.setState({ outputs: [ARCHIVE, STREAM], isLoading: false, lastFetchedAt: Date.now() })
  useStorageStore.setState({ connections: [], loaded: true })
  useProductionsStore.setState({ productions: [production()], pendingStatus: {}, fetchAll: async () => {} })
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
})

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

function renderInRouter(ui: ReactNode) {
  const router = createMemoryRouter([{ path: '/', element: ui }], { initialEntries: ['/'] })
  render(<RouterProvider router={router} />)
}

function openSection(label: string) {
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Production options sections' })).getByRole('button', { name: label }))
}

/** Fills in Setup's New Source dialog with an HTML source and saves it. */
function createHtmlSource() {
  fireEvent.click(screen.getByRole('button', { name: '+ New source' }))
  expect(screen.getByText('New Source')).toBeTruthy()
  fireEvent.change(screen.getByPlaceholderText('Camera 4 — Closeup'), { target: { value: 'Scoreboard' } })
  fireEvent.click(screen.getByRole('button', { name: 'HTML' }))
  fireEvent.change(screen.getByPlaceholderText('https://example.com/overlay'), { target: { value: 'https://score.example.com' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
}

/** Fills in Setup's New Output dialog with an SRT caller output and saves it. */
function createSrtOutput() {
  fireEvent.click(screen.getByRole('button', { name: '+ New output' }))
  expect(screen.getByText('New Output')).toBeTruthy()
  fireEvent.change(screen.getByPlaceholderText('Program SRT'), { target: { value: 'CDN feed' } })
  fireEvent.click(screen.getByRole('button', { name: 'Caller' }))
  fireEvent.change(screen.getByPlaceholderText('srt://cdn.example.com:9000?mode=caller'), { target: { value: 'srt://cdn.example.com:9000' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
}

describe('an existing production', () => {
  it('+ New source creates the source and adds it in a new input row', async () => {
    renderInRouter(<NlProductionOptionsPage production={production()} onClose={() => {}} />)
    openSection('Sources')
    expect(screen.getByRole('button', { name: 'Add existing source' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '+ New source' }))
    expect(screen.getByText('It is added to Evening News, and can be used in other productions too.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    createHtmlSource()

    await waitFor(() => expect(calls.some((c) => c.startsWith('assignSource'))).toBe(true))
    expect(calls[0]).toMatch(/^createSource .*"name":"Scoreboard".*"streamType":"html"/)
    expect(calls[1]).toBe('assignSource ["p1",{"mixerInput":"video_in_2","sourceId":"web-1"}]')
    expect((screen.getByRole('combobox', { name: 'Input 3 source' }) as HTMLSelectElement).value).toBe('web-1')
    expect(screen.queryByText('New Source')).toBeNull()
    // Listed under Inputs and outputs too.
    expect(useSourcesStore.getState().sources.map((s) => s.id)).toContain('web-1')
  })

  it('+ New source fills the first empty input row first', async () => {
    renderInRouter(<NlProductionOptionsPage production={production({ sources: [{ sourceId: 'cam-1', mixerInput: 'video_in_0' }] })} onClose={() => {}} />)
    openSection('Sources')
    createHtmlSource()
    await waitFor(() => expect(calls).toContain('assignSource ["p1",{"mixerInput":"video_in_1","sourceId":"web-1"}]'))
    expect(screen.queryByRole('combobox', { name: 'Input 3 source' })).toBeNull()
  })

  it('+ New output creates the output and adds it to the production', async () => {
    renderInRouter(<NlProductionOptionsPage production={production()} onClose={() => {}} />)
    openSection('Outputs')
    expect(screen.getByRole('button', { name: 'Add existing output' })).toBeTruthy()
    createSrtOutput()

    await waitFor(() => expect(calls).toContain('assignOutput ["p1","out-new"]'))
    expect(calls[0]).toBe('createOutput [{"name":"CDN feed","outputType":"mpegtssrt","url":"srt://cdn.example.com:9000?mode=caller"}]')
    expect((screen.getByRole('combobox', { name: 'Output 1' }) as HTMLSelectElement).value).toBe('out-new')
    expect(useOutputsStore.getState().outputs.map((o) => o.id)).toContain('out-new')
  })

  it('a running production offers neither', () => {
    renderInRouter(<NlProductionOptionsPage production={production({ status: 'active' })} onClose={() => {}} />)
    openSection('Sources')
    expect(screen.queryByRole('button', { name: '+ New source' })).toBeNull()
    openSection('Outputs')
    expect(screen.queryByRole('button', { name: '+ New output' })).toBeNull()
  })
})

describe('a new production', () => {
  it('the created source and output are written by Create', async () => {
    renderInRouter(<NlNewProductionPage onClose={() => {}} onCreated={() => {}} />)
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Match' } })
    openSection('Sources')
    fireEvent.click(screen.getByRole('button', { name: '+ New source' }))
    expect(screen.getByText('It is added to Match, and can be used in other productions too.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    createHtmlSource()
    await waitFor(() => expect((screen.getByRole('combobox', { name: 'Input 1 source' }) as HTMLSelectElement).value).toBe('web-1'))

    openSection('Outputs')
    createSrtOutput()
    await waitFor(() => expect((screen.getByRole('combobox', { name: 'Output 1' }) as HTMLSelectElement).value).toBe('out-new'))
    // Nothing is assigned until Create.
    expect(calls.filter((c) => c.startsWith('assign'))).toEqual([])

    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(calls.some((c) => c.startsWith('create '))).toBe(true))
    await waitFor(() => {
      const writes = calls.join('\n')
      expect(writes).toContain('"sourceId":"web-1"')
      expect(writes).toContain('out-new')
    })
  })

  it('with no sources yet, + New source is still offered', () => {
    useSourcesStore.setState({ sources: [] })
    renderInRouter(<NlNewProductionPage onClose={() => {}} onCreated={() => {}} />)
    openSection('Sources')
    expect(screen.getByText('No sources available.')).toBeTruthy()
    expect(screen.getByRole('button', { name: '+ New source' })).toBeTruthy()
  })
})

describe('where the new item goes', () => {
  it('a source: the first empty input row, else a new row, else nowhere', () => {
    expect(newSourceSlot({ video_in_0: 'cam-1' }, 2, 16)).toBe(1)
    expect(newSourceSlot({ video_in_0: 'cam-1', video_in_1: 'cam-2' }, 2, 16)).toBe(2)
    expect(newSourceSlot({ video_in_0: 'cam-1', video_in_1: 'cam-2' }, 2, 2)).toBeNull()
  })

  it('an output: the first empty row, else a new row, else nowhere', () => {
    expect(newOutputSlot(['out-srt', ''], 8)).toBe(1)
    expect(newOutputSlot(['out-srt'], 8)).toBe(1)
    expect(newOutputSlot(['out-srt'], 1)).toBeNull()
  })

  it('a second Recording output is refused, with the reason', () => {
    useOutputsStore.setState({ outputs: [ARCHIVE, ARCHIVE2, STREAM] })
    expect(newOutputConflict(['out-rec'], 1, 'out-rec-2')).toMatch(/"Archive" is already assigned/)
    expect(newOutputConflict(['out-rec'], 1, 'out-srt')).toBeNull()
  })
})
