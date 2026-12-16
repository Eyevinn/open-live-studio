// @vitest-environment jsdom
/**
 * Two-input minimum explained (OL-98, studio#292). At two input rows the ✕
 * buttons are disabled; a visible line under the input list says why, and it
 * is the disabled button's tooltip and accessible description. Covered in both
 * Production Options and the New Production form.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import {
  graphicsApi, outputsApi, productionConfigsApi, productionsApi, serverInfoApi, sourcesApi,
  type ProductionSourceAssignment,
} from '@/lib/api'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useSourcesStore, type Source } from '@/store/sources.store'
import { useOutputsStore } from '@/store/outputs.store'
import { MIN_INPUTS_NOTE, ProductionOptionsModal, ProductionsPanel } from './ProductionsPanel'

const CAM1: Source = { id: 'cam-1', name: 'Cam 1', address: 'srt://cam1', streamType: 'srt', status: 'active', color: '#fff' }
const CAM2: Source = { id: 'cam-2', name: 'Cam 2', address: 'srt://cam2', streamType: 'srt', status: 'active', color: '#fff' }

function production(sources: Production['sources']): Production {
  return { id: 'p1', name: 'Evening News', status: 'inactive', sources, graphicAssignments: [], outputAssignments: [] }
}

function removeButtons(): HTMLButtonElement[] {
  return screen.getAllByRole('button', { name: /^Remove input \d+$/ }) as HTMLButtonElement[]
}

function slotValues(): string[] {
  return screen.queryAllByRole('combobox', { name: /^Input \d+ source$/ }).map((el) => (el as HTMLSelectElement).value)
}

/** At two rows: the note is shown and every ✕ is disabled and described by it. */
function expectNoteShown() {
  const note = screen.getByText(MIN_INPUTS_NOTE)
  expect(note.id).not.toBe('')
  const buttons = removeButtons()
  expect(buttons).toHaveLength(2)
  for (const b of buttons) {
    expect(b.disabled).toBe(true)
    expect(b.title).toBe(MIN_INPUTS_NOTE)
    expect(b.getAttribute('aria-describedby')).toBe(note.id)
  }
  expect(screen.getByRole('button', { name: 'Remove input 1', description: MIN_INPUTS_NOTE })).toBeTruthy()
}

/** At three or more rows: no note, every ✕ enabled with no description. */
function expectNoteHidden(rows: number) {
  expect(screen.queryByText(MIN_INPUTS_NOTE)).toBeNull()
  const buttons = removeButtons()
  expect(buttons).toHaveLength(rows)
  for (const b of buttons) {
    expect(b.disabled).toBe(false)
    expect(b.title).toBe('Remove input')
    expect(b.getAttribute('aria-describedby')).toBeNull()
  }
}

beforeEach(() => {
  vi.spyOn(productionConfigsApi, 'list').mockResolvedValue([])
  useSourcesStore.setState({ sources: [CAM1, CAM2] })
  useProductionsStore.setState({ productions: [] })
})

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('ProductionOptionsModal: two-input minimum (studio#292)', () => {
  function trackSourceRequests(): string[] {
    const requests: string[] = []
    vi.spyOn(productionsApi, 'assignSource').mockImplementation(async (_id, a: ProductionSourceAssignment) => {
      requests.push(`POST ${a.mixerInput} ${a.sourceId}`)
      return { ...a, _rev: '1' }
    })
    vi.spyOn(productionsApi, 'unassignSource').mockImplementation(async (_id, mixerInput: string) => {
      requests.push(`DELETE ${mixerInput}`)
    })
    return requests
  }

  it('explains the minimum at two inputs, hides it at three, and brings it back after a removal', async () => {
    trackSourceRequests()
    render(<ProductionOptionsModal production={production([
      { sourceId: 'cam-1', mixerInput: 'video_in_0' },
      { sourceId: 'cam-2', mixerInput: 'video_in_1' },
    ])} onClose={() => {}} />)

    expectNoteShown()

    fireEvent.click(screen.getByRole('button', { name: '+ New Input' }))
    expectNoteHidden(3)

    fireEvent.click(removeButtons()[2]!)
    await waitFor(() => expect(slotValues()).toHaveLength(2))
    expectNoteShown()
  })

  it('still lets one of two inputs be emptied with "— unassigned —"', async () => {
    const requests = trackSourceRequests()
    render(<ProductionOptionsModal production={production([
      { sourceId: 'cam-1', mixerInput: 'video_in_0' },
      { sourceId: 'cam-2', mixerInput: 'video_in_1' },
    ])} onClose={() => {}} />)

    fireEvent.change(screen.getByRole('combobox', { name: 'Input 2 source' }), { target: { value: '' } })
    await waitFor(() => expect(requests).toEqual(['DELETE video_in_1']))
    expect(slotValues()).toEqual(['cam-1', ''])
    expectNoteShown()
  })
})

describe('New Production form: two-input minimum (studio#292)', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false, media: query, onchange: null,
      addEventListener: () => {}, removeEventListener: () => {},
      addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    }))
    vi.spyOn(sourcesApi, 'list').mockResolvedValue([
      { id: 'cam-1', name: 'Cam 1', address: 'srt://cam1', streamType: 'srt', status: 'active' },
      { id: 'cam-2', name: 'Cam 2', address: 'srt://cam2', streamType: 'srt', status: 'active' },
    ])
    vi.spyOn(graphicsApi, 'list').mockResolvedValue([])
    vi.spyOn(outputsApi, 'list').mockResolvedValue([])
    vi.spyOn(productionsApi, 'list').mockResolvedValue([])
    vi.spyOn(serverInfoApi, 'get').mockResolvedValue({ stromHost: 'strom.example' })
    useProductionsStore.setState({ productions: [], pendingStatus: {} })
    useOutputsStore.setState({ outputs: [] })
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('explains the minimum at two inputs, hides it at three, and brings it back after a removal', async () => {
    render(<MemoryRouter><ProductionsPanel /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: '+ New Production' }))
    await waitFor(() => expect(slotValues()).toHaveLength(2))

    expectNoteShown()

    fireEvent.click(screen.getByRole('button', { name: '+ New Input' }))
    expectNoteHidden(3)

    fireEvent.click(removeButtons()[0]!)
    await waitFor(() => expect(slotValues()).toHaveLength(2))
    expectNoteShown()
  })
})
