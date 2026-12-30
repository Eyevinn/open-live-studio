// @vitest-environment jsdom
/**
 * OL-137 part 2 (open-live-studio#404): the rows where you choose sources,
 * graphics, guests and outputs in Production options and New production get
 * the new style in the new look (no orange, no capital-letter labels, the
 * warning colour instead of red, a visible focus), and work as before in both
 * looks. Classic keeps its markup.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import type { ReactNode } from 'react'
import { productionConfigsApi, productionsApi, type ApiOutput, type ProductionSourceAssignment } from '@/lib/api'
import { useLookStore } from '@/store/look.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useSourcesStore, type Source } from '@/store/sources.store'
import { useGraphicsStore } from '@/store/graphics.store'
import { useOutputsStore } from '@/store/outputs.store'
import { RECORDING_SLOT_HELP } from '@/lib/recordingOutput'
import {
  GfxSlotRow, GuestSlotBadge, GuestSlotsField, MIN_INPUTS_NOTE, OutputSlotRow, ProductionOptionsModal, RecordingTag,
  SlotRow, SourceAssignmentBadge, TamsTag,
} from '../ProductionsPanel'
import { RecordTargets, type RecordTarget } from '../RecordTargets'
import { NlNewProductionPage, NlProductionOptionsPage } from './NlProductionOptionsPage'

vi.mock('@/hooks/useServerInfo', () => ({ refreshServerInfo: async () => {}, useServerInfo: () => ({ info: null, loaded: true }) }))

const TS = '2026-12-28T00:00:00.000Z'
const CAM1: Source = { id: 'cam-1', name: 'Cam 1', address: 'srt://cam1', streamType: 'srt', status: 'active', color: '#fff' }
const CAM2: Source = { id: 'cam-2', name: 'Cam 2', address: 'srt://cam2', streamType: 'srt', status: 'active', color: '#fff' }
const PHONE: Source = { id: 'phone-1', name: 'Phone', address: 'srt://phone', streamType: 'srt', status: 'active', color: '#fff' }
const ARCHIVE: ApiOutput = { id: 'out-rec', name: 'Archive', outputType: 'recording', createdAt: TS, updatedAt: TS }
const ARCHIVE2: ApiOutput = { id: 'out-rec-2', name: 'Backup archive', outputType: 'recording', createdAt: TS, updatedAt: TS }
const STORE: ApiOutput = { id: 'out-tams', name: 'Media store', outputType: 'tams', createdAt: TS, updatedAt: TS }
const STORE2: ApiOutput = { id: 'out-tams-2', name: 'Second store', outputType: 'tams', createdAt: TS, updatedAt: TS }
const STREAM: ApiOutput = { id: 'out-srt', name: 'Main stream', outputType: 'mpegtssrt', url: 'srt://dest:9000', createdAt: TS, updatedAt: TS }
const LOWER = { id: 'gfx-1', name: 'Lower third', url: 'https://gfx', createdAt: TS, updatedAt: TS }

const LOOKS = ['classic', 'new'] as const

function production(overrides: Partial<Production> = {}): Production {
  return {
    id: 'p1', name: 'Evening News', status: 'inactive',
    sources: [{ sourceId: 'cam-1', mixerInput: 'video_in_0' }, { sourceId: 'cam-2', mixerInput: 'video_in_1' }],
    graphicAssignments: [], outputAssignments: [], ...overrides,
  }
}

beforeEach(() => {
  useSourcesStore.setState({ sources: [CAM1, CAM2, PHONE] })
  useGraphicsStore.setState({ graphics: [LOWER] })
  useOutputsStore.setState({ outputs: [ARCHIVE, ARCHIVE2, STORE, STORE2, STREAM], isLoading: false, lastFetchedAt: Date.now() })
  useProductionsStore.setState({ productions: [], pendingStatus: {}, fetchAll: async () => {} })
  vi.spyOn(productionConfigsApi, 'list').mockResolvedValue([])
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  useLookStore.setState({ look: 'classic' })
})

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); useLookStore.setState({ look: 'classic' }) })

function classTokens(root: Element): string[] {
  return [root, ...Array.from(root.querySelectorAll('*'))].flatMap((el) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean))
}

/** No orange, no capital-letter class, no Classic accent, no red or amber for a problem. */
function expectNewStyle(root: Element) {
  const tokens = classTokens(root)
  expect(tokens.length).toBeGreaterThan(0)
  for (const token of tokens) {
    expect(token).not.toMatch(/orange|^uppercase$|red-|amber-|--color-accent|--color-|font-mono/)
  }
}

function renderInRouter(ui: ReactNode) {
  const router = createMemoryRouter([{ path: '/', element: ui }])
  render(<RouterProvider router={router} />)
}

function setLook(look: (typeof LOOKS)[number]) {
  useLookStore.setState({ look })
}

// ---------------------------------------------------------------------------
// Source rows
// ---------------------------------------------------------------------------

describe('SlotRow', () => {
  it.each(LOOKS)('%s: assigns, unassigns and removes an input', (look) => {
    setLook(look)
    const onChange = vi.fn()
    const onRemove = vi.fn()
    render(<SlotRow index={0} currentSourceId="cam-1" canRemove onChange={onChange} onRemove={onRemove} />)
    const select = screen.getByRole('combobox', { name: 'Input 1 source' }) as HTMLSelectElement
    expect(select.value).toBe('cam-1')
    fireEvent.change(select, { target: { value: 'cam-2' } })
    fireEvent.change(select, { target: { value: '' } })
    expect(onChange.mock.calls).toEqual([['cam-2'], ['']])
    fireEvent.click(screen.getByRole('button', { name: 'Remove input 1' }))
    expect(onRemove).toHaveBeenCalledTimes(1)
  })

  it.each(LOOKS)('%s: at two inputs ✕ is disabled and says why', (look) => {
    setLook(look)
    render(<><SlotRow index={0} currentSourceId="" canRemove={false} removeDisabledReasonId="why" onChange={() => {}} onRemove={() => {}} /><p id="why">{MIN_INPUTS_NOTE}</p></>)
    const remove = screen.getByRole('button', { name: 'Remove input 1' }) as HTMLButtonElement
    expect(remove.disabled).toBe(true)
    expect(remove.title).toBe(MIN_INPUTS_NOTE)
    expect(remove.getAttribute('aria-describedby')).toBe('why')
  })

  it.each(LOOKS)('%s: hides sources a guest slot uses', (look) => {
    setLook(look)
    render(<SlotRow index={0} currentSourceId="" excludeIds={['phone-1']} canRemove onChange={() => {}} onRemove={() => {}} />)
    const names = Array.from((screen.getByRole('combobox') as HTMLSelectElement).options).map((o) => o.textContent)
    expect(names).toContain('Cam 1')
    expect(names).not.toContain('Phone')
  })

  it('new look: a missing source is shown in the warning colour with an icon, not red', () => {
    setLook('new')
    const { container } = render(<SlotRow index={1} currentSourceId="gone" canRemove onChange={() => {}} onRemove={() => {}} />)
    const select = screen.getByRole('combobox', { name: 'Input 2 source' }) as HTMLSelectElement
    expect(select.getAttribute('aria-invalid')).toBe('true')
    expect(select.selectedOptions[0]?.textContent).toBe('Missing source (gone)')
    expect(select.className).toContain('text-[var(--nl-warning)]')
    expect(container.textContent).toContain('⚠')
    expectNewStyle(container)
  })

  it('Classic: a missing source keeps its red border, the select and ✕ keep their Classic styles', () => {
    const { container } = render(<SlotRow index={1} currentSourceId="gone" canRemove onChange={() => {}} onRemove={() => {}} />)
    const select = screen.getByRole('combobox', { name: 'Input 2 source' })
    expect(select.className).toContain('border-red-500')
    expect(select.className).toContain('bg-[--color-surface-raised]')
    expect(screen.getByRole('button', { name: 'Remove input 2' }).className).toContain('hover:text-red-400')
    expect(container.textContent).not.toContain('⚠')
  })
})

describe('SourceAssignmentBadge (live list)', () => {
  it('new look: names the source; a missing one in the warning colour with an icon', () => {
    setLook('new')
    const { container } = render(<>
      <SourceAssignmentBadge assignment={{ sourceId: 'cam-1', mixerInput: 'video_in_0' }} />
      <SourceAssignmentBadge assignment={{ sourceId: 'gone', mixerInput: 'video_in_1' }} />
    </>)
    expect(screen.getByText('Cam 1')).toBeTruthy()
    const missing = screen.getByText('Missing source (gone)')
    expect(missing.className).toContain('text-[var(--nl-warning)]')
    expect(missing.parentElement?.textContent).toContain('⚠')
    expectNewStyle(container)
  })

  it('Classic: a missing source stays red', () => {
    render(<SourceAssignmentBadge assignment={{ sourceId: 'gone', mixerInput: 'video_in_1' }} />)
    expect(screen.getByText('Missing source (gone)').className).toContain('text-red-400')
  })
})

// ---------------------------------------------------------------------------
// Graphics rows
// ---------------------------------------------------------------------------

describe('GfxSlotRow', () => {
  it.each(LOOKS)('%s: picks and clears a graphic', (look) => {
    setLook(look)
    const onChange = vi.fn()
    const { container } = render(<GfxSlotRow dskInput="dsk_in_0" label="Graphics layer 1" currentGraphicId="" onChange={onChange} />)
    const select = screen.getByRole('combobox', { name: 'Graphics layer 1' })
    fireEvent.change(select, { target: { value: 'gfx-1' } })
    fireEvent.change(select, { target: { value: '' } })
    expect(onChange.mock.calls).toEqual([['gfx-1'], ['']])
    if (look === 'new') expectNewStyle(container)
    else expect(select.className).toContain('bg-[--color-surface-raised]')
  })
})

// ---------------------------------------------------------------------------
// Guest rows
// ---------------------------------------------------------------------------

describe('GuestSlotsField', () => {
  it.each(LOOKS)('%s: changes the count and a slot\'s source, and shows what goes under a slot', (look) => {
    setLook(look)
    const onCountChange = vi.fn()
    const onSourceChange = vi.fn()
    render(
      <GuestSlotsField
        slots={['Whip']}
        maxAvailable={3}
        usedSourceIds={['cam-1']}
        onCountChange={onCountChange}
        onSourceChange={onSourceChange}
        renderSlotExtra={(i) => <span>extra {i + 1}</span>}
      />,
    )
    fireEvent.change(screen.getByRole('combobox', { name: 'Guest slots' }), { target: { value: '2' } })
    expect(onCountChange).toHaveBeenCalledWith(2)
    const slot = screen.getByRole('combobox', { name: 'Guest slot 1 source' }) as HTMLSelectElement
    const names = Array.from(slot.options).map((o) => o.textContent)
    // Not the one on an ordinary input.
    expect(names).toEqual(['WHIP (guest camera)', 'Cam 2', 'Phone'])
    fireEvent.change(slot, { target: { value: 'phone-1' } })
    expect(onSourceChange).toHaveBeenCalledWith(0, 'phone-1')
    expect(screen.getByText('extra 1')).toBeTruthy()
    expect(screen.getByText(/^Reduce Source inputs to add more guest slots/)).toBeTruthy()
  })

  it('new look: heading in sentence case, no orange or capital letters', () => {
    setLook('new')
    const { container } = render(<GuestSlotsField slots={['Whip', 'phone-1']} maxAvailable={2} usedSourceIds={[]} onCountChange={() => {}} onSourceChange={() => {}} />)
    expect(screen.getByText('Guest slots')).toBeTruthy()
    expect(screen.queryByText('Guest Slots')).toBeNull()
    expectNewStyle(container)
  })

  it('Classic: keeps its orange capital-letter heading', () => {
    render(<GuestSlotsField slots={[]} maxAvailable={2} usedSourceIds={[]} onCountChange={() => {}} onSourceChange={() => {}} />)
    const heading = screen.getByText('Guest Slots')
    expect(heading.className).toContain('uppercase')
    expect(heading.className).toContain('text-orange-500')
  })
})

describe('GuestSlotBadge (live list)', () => {
  it.each(LOOKS)('%s: names the slot and its source, and says when it is return only', (look) => {
    setLook(look)
    const { container } = render(<><GuestSlotBadge slotIndex={0} sourceId="Whip" /><GuestSlotBadge slotIndex={1} sourceId="phone-1" /></>)
    expect(container.textContent).toBe('Slot 1WHIPSlot 2Phonereturn only')
    if (look === 'new') expectNewStyle(container)
  })
})

// ---------------------------------------------------------------------------
// Output rows
// ---------------------------------------------------------------------------

describe('OutputSlotRow', () => {
  it.each(LOOKS)('%s: assigns and removes an output', (look) => {
    setLook(look)
    const onChange = vi.fn()
    const onRemove = vi.fn()
    render(<OutputSlotRow value="" slotIndex={0} usedIds={['']} canRemove onChange={onChange} onRemove={onRemove} />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Output 1' }), { target: { value: 'out-srt' } })
    expect(onChange).toHaveBeenCalledWith('out-srt')
    fireEvent.click(screen.getByTitle('Remove output'))
    expect(onRemove).toHaveBeenCalledTimes(1)
  })

  it.each(LOOKS)('%s: one Recording and one TAMS output per production', (look) => {
    setLook(look)
    const onChange = vi.fn()
    render(<>
      <OutputSlotRow value="out-rec" slotIndex={0} usedIds={['out-rec', 'out-tams', '']} canRemove onChange={() => {}} onRemove={() => {}} />
      <OutputSlotRow value="out-tams" slotIndex={1} usedIds={['out-rec', 'out-tams', '']} canRemove onChange={() => {}} onRemove={() => {}} />
      <OutputSlotRow value="" slotIndex={2} usedIds={['out-rec', 'out-tams', '']} canRemove onChange={onChange} onRemove={() => {}} />
    </>)
    expect(screen.getByText(RECORDING_SLOT_HELP)).toBeTruthy()
    expect(screen.getByText('Recording')).toBeTruthy()
    expect(screen.getByText('TAMS')).toBeTruthy()
    const third = screen.getByRole('combobox', { name: 'Output 3' }) as HTMLSelectElement
    const option = (name: string) => Array.from(third.options).find((o) => o.textContent?.startsWith(name))!
    expect(option('Backup archive').disabled).toBe(true)
    expect(option('Backup archive').textContent).toBe('Backup archive (one Recording per production)')
    expect(option('Second store').disabled).toBe(true)
    expect(option('Second store').textContent).toBe('Second store (one TAMS output per production)')
    expect(option('Main stream').disabled).toBe(false)
    // A refused choice is not written and says why.
    fireEvent.change(third, { target: { value: 'out-rec-2' } })
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/Recording/)
  })

  it.each(LOOKS)('%s: shows the server\'s refusal on the row', async (look) => {
    setLook(look)
    const onChange = vi.fn().mockRejectedValue(new Error('Only one TAMS output per production'))
    render(<OutputSlotRow value="" slotIndex={0} usedIds={['']} canRemove onChange={onChange} onRemove={() => {}} />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Output 1' }), { target: { value: 'out-tams' } })
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Only one TAMS output per production')
    if (look === 'new') {
      expect(alert.className).toContain('text-[var(--nl-warning)]')
      expect(alert.textContent).toContain('⚠')
    } else {
      expect(alert.className).toContain('text-amber-400')
    }
  })

  it('new look: tags, notes, refusal and ✕ have no red, orange or capital letters', async () => {
    setLook('new')
    const onChange = vi.fn().mockRejectedValue(new Error('No'))
    const { container } = render(<>
      <OutputSlotRow value="out-rec" slotIndex={0} usedIds={['out-rec', 'out-tams']} canRemove onChange={onChange} onRemove={() => {}} />
      <OutputSlotRow value="out-tams" slotIndex={1} usedIds={['out-rec', 'out-tams']} canRemove onChange={onChange} onRemove={() => {}} />
    </>)
    fireEvent.change(screen.getByRole('combobox', { name: 'Output 1' }), { target: { value: 'out-srt' } })
    await screen.findByRole('alert')
    expect(screen.getByRole('button', { name: 'Remove output 1' })).toBeTruthy()
    expectNewStyle(container)
  })
})

describe('Recording and TAMS tags', () => {
  it('new look: sentence case, no red', () => {
    setLook('new')
    const { container } = render(<><RecordingTag /><TamsTag /></>)
    expect(container.textContent).toBe('RecordingTAMS')
    expectNewStyle(container)
  })

  it('Classic: unchanged', () => {
    render(<><RecordingTag /><TamsTag /></>)
    expect(screen.getByText('Recording').className).toBe('text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-red-500/15 text-red-400 shrink-0')
    expect(screen.getByText('TAMS').className).toBe('text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 shrink-0')
  })
})

describe('Record to boxes under a guest slot', () => {
  function target(overrides: Partial<RecordTarget> = {}): RecordTarget {
    return { checked: false, onChange: async () => {}, errorMessage: (err) => (err as Error).message, ...overrides }
  }

  it.each(LOOKS)('%s: ticks a box and shows a refusal', async (look) => {
    setLook(look)
    const onChange = vi.fn().mockRejectedValue(new Error('Limit reached'))
    const { container } = render(<RecordTargets idPrefix="g1" name="Guest slot 1" s3={target({ onChange })} tams={target()} />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Record Guest slot 1 to S3' }))
    expect(onChange).toHaveBeenCalledWith(true)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Limit reached')
    const tams = screen.getByRole('checkbox', { name: 'Record Guest slot 1 to TAMS' })
    if (look === 'new') {
      expect(alert.className).toContain('text-[var(--nl-warning)]')
      expect(tams.className).toContain('accent-[var(--nl-accent)]')
      expectNewStyle(container)
    } else {
      expect(alert.className).toContain('text-red-400')
      expect(tams.className).toBe('accent-orange-500')
    }
  })
})

// ---------------------------------------------------------------------------
// The rows on the new-look pages
// ---------------------------------------------------------------------------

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

function slotValues(): string[] {
  return screen.queryAllByRole('combobox', { name: /^Input \d+ source$/ }).map((el) => (el as HTMLSelectElement).value)
}

function sectionPanel(label: string): HTMLElement {
  return screen.getByRole('heading', { level: 3, name: label }).closest('section, [aria-labelledby]') as HTMLElement
}

function rowsOf(panel: HTMLElement): HTMLElement[] {
  return within(panel).queryAllByRole('combobox').map((el) => el.parentElement!.parentElement!)
}

describe('on the new-look Production options page', () => {
  beforeEach(() => setLook('new'))

  it('moves the rows below up when an input is removed, as in Classic', async () => {
    const requests = trackSourceRequests()
    const prod = production({ sources: [
      { sourceId: 'cam-1', mixerInput: 'video_in_0' },
      { sourceId: 'gone', mixerInput: 'video_in_1' },
      { sourceId: 'cam-2', mixerInput: 'video_in_2' },
    ] })
    useProductionsStore.setState({ productions: [prod] })
    renderInRouter(<NlProductionOptionsPage production={prod} onClose={() => {}} initialSection="sources" />)
    expect(slotValues()).toEqual(['cam-1', 'gone', 'cam-2'])
    expect((screen.getByRole('combobox', { name: 'Input 2 source' }) as HTMLSelectElement).selectedOptions[0]?.textContent).toBe('Missing source (gone)')
    fireEvent.click(screen.getByRole('button', { name: 'Remove input 2' }))
    await waitFor(() => expect(requests).toEqual(['DELETE video_in_1', 'POST video_in_1 cam-2', 'DELETE video_in_2']))
    expect(slotValues()).toEqual(['cam-1', 'cam-2'])
  })

  it.each(['Sources', 'Guests', 'Graphics', 'Outputs'])('%s: the rows have the new style', (label) => {
    const prod = production({
      sources: [
        { sourceId: 'cam-1', mixerInput: 'video_in_0' },
        { sourceId: 'gone', mixerInput: 'video_in_1' },
        { sourceId: 'phone-1', mixerInput: 'video_in_15', returnFeed: { synced: 'program-minus' } },
      ],
      graphicAssignments: [{ graphicId: 'gfx-1', dskInput: 'dsk_in_0' }],
      outputAssignments: [{ outputId: 'out-rec' }, { outputId: 'out-tams', feeds: { program: true, sources: [] } }, { outputId: 'out-srt' }],
    })
    useProductionsStore.setState({ productions: [prod] })
    renderInRouter(<NlProductionOptionsPage production={prod} onClose={() => {}} initialSection={label.toLowerCase() as 'sources'} />)
    const rows = rowsOf(sectionPanel(label))
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) expectNewStyle(row)
  })

  it('while live: the source and guest lists have the new style, and the guest record boxes still work', () => {
    vi.spyOn(productionsApi, 'tamsStatus').mockRejectedValue(new Error('not under test'))
    const prod = production({
      status: 'active',
      sources: [
        { sourceId: 'cam-1', mixerInput: 'video_in_0' },
        { sourceId: 'gone', mixerInput: 'video_in_1' },
        { sourceId: 'phone-1', mixerInput: 'video_in_15', returnFeed: { synced: 'program-minus' }, record: 'transcode' },
      ],
      outputAssignments: [{ outputId: 'out-rec' }],
      inputRecordings: [{ mixerInput: 'video_in_15', sourceId: 'phone-1', sourceName: 'Phone', streamType: 'srt' }],
    })
    useProductionsStore.setState({ productions: [prod] })
    renderInRouter(<NlProductionOptionsPage production={prod} onClose={() => {}} initialSection="sources" />)
    const missing = screen.getByText('Missing source (gone)')
    expectNewStyle(missing.parentElement!)
    expectNewStyle(screen.getAllByText('Cam 1')[0]!.parentElement!)

    fireEvent.click(within(screen.getByRole('navigation', { name: 'Production options sections' })).getByRole('button', { name: 'Guests' }))
    expect(screen.queryByRole('combobox')).toBeNull()
    const badge = screen.getByText('Phone').parentElement!
    expect(badge.textContent).toBe('Slot 1Phonereturn only')
    expectNewStyle(badge)
    const box = screen.getByRole('checkbox', { name: 'Record Guest slot 1 to S3' }) as HTMLInputElement
    expect(box.disabled).toBe(false)
    expect(box.checked).toBe(true)
    // "Recording now" sits in the guest record row: sentence case, no Classic red.
    const row = box.closest('[data-testid]')!
    expect(row.getAttribute('data-testid')).toMatch(/^record-row-/)
    expect(within(row as HTMLElement).getByText('Recording now')).toBeTruthy()
    expectNewStyle(row)
  })

  it('Classic while live: "Recording now" under a guest slot keeps its Classic label', () => {
    setLook('classic')
    vi.spyOn(productionsApi, 'tamsStatus').mockRejectedValue(new Error('not under test'))
    const prod = production({
      status: 'active',
      sources: [
        { sourceId: 'cam-1', mixerInput: 'video_in_0' },
        { sourceId: 'phone-1', mixerInput: 'video_in_15', returnFeed: { synced: 'program-minus' }, record: 'transcode' },
      ],
      outputAssignments: [{ outputId: 'out-rec' }],
      inputRecordings: [{ mixerInput: 'video_in_15', sourceId: 'phone-1', sourceName: 'Phone', streamType: 'srt' }],
    })
    useProductionsStore.setState({ productions: [prod] })
    render(<ProductionOptionsModal production={prod} onClose={() => {}} />)
    const marks = screen.getAllByText('Recording now')
    expect(marks.length).toBeGreaterThan(0)
    for (const mark of marks) expect(mark.className).toBe('text-[9px] font-bold uppercase tracking-wider text-red-400')
  })

  it('keyboard: Tab reaches every field and button in the rows, the focus is visible, Escape leaves nothing', () => {
    const onClose = vi.fn()
    const prod = production({
      sources: [
        { sourceId: 'cam-1', mixerInput: 'video_in_0' },
        { sourceId: 'cam-2', mixerInput: 'video_in_1' },
        { sourceId: 'phone-1', mixerInput: 'video_in_2' },
        { sourceId: 'Whip', mixerInput: 'video_in_15', returnFeed: { synced: 'program-minus' } },
      ],
      outputAssignments: [{ outputId: 'out-srt' }],
    })
    useProductionsStore.setState({ productions: [prod] })
    const requests = trackSourceRequests()
    renderInRouter(<NlProductionOptionsPage production={prod} onClose={onClose} initialSection="sources" />)

    for (const label of ['Sources', 'Guests', 'Graphics', 'Outputs']) {
      fireEvent.click(within(screen.getByRole('navigation', { name: 'Production options sections' })).getByRole('button', { name: label }))
      const controls = rowsOf(sectionPanel(label)).flatMap((row) => Array.from(row.querySelectorAll<HTMLElement>('select, button, input')))
      expect(controls.length).toBeGreaterThan(0)
      for (const el of controls) {
        expect(el.tabIndex).toBeGreaterThanOrEqual(0)
        expect((el as HTMLButtonElement).disabled).toBe(false)
        expect(el.className).toMatch(/focus-visible:outline-\[var\(--nl-accent\)\]/)
        el.focus()
        expect(document.activeElement).toBe(el)
        fireEvent.keyDown(el, { key: 'Escape' })
      }
    }
    // Escape works as today: it does not leave the page or change anything.
    expect(onClose).not.toHaveBeenCalled()
    expect(requests).toEqual([])
    expect(screen.getByRole('heading', { level: 1, name: 'Evening News' })).toBeTruthy()
  })
})

describe('on the new-look New production page', () => {
  it('the source, guest, graphics and output rows have the new style and work', () => {
    setLook('new')
    renderInRouter(<NlNewProductionPage onClose={() => {}} onCreated={() => {}} />)
    const nav = within(screen.getByRole('navigation', { name: 'Production options sections' }))

    fireEvent.click(nav.getByRole('button', { name: 'Sources' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Input 1 source' }), { target: { value: 'cam-2' } })
    expect(slotValues()[0]).toBe('cam-2')
    for (const row of rowsOf(sectionPanel('Sources'))) expectNewStyle(row)

    fireEvent.click(nav.getByRole('button', { name: 'Guests' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Guest slots' }), { target: { value: '1' } })
    expect(screen.getByRole('combobox', { name: 'Guest slot 1 source' })).toBeTruthy()
    expectNewStyle(sectionPanel('Guests').querySelector('select')!.parentElement!)

    fireEvent.click(nav.getByRole('button', { name: 'Graphics' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Graphics layer 1' }), { target: { value: 'gfx-1' } })
    expect((screen.getByRole('combobox', { name: 'Graphics layer 1' }) as HTMLSelectElement).value).toBe('gfx-1')

    fireEvent.click(nav.getByRole('button', { name: 'Outputs' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add existing output' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Output 1' }), { target: { value: 'out-rec' } })
    expect(screen.getByText(RECORDING_SLOT_HELP)).toBeTruthy()
    for (const row of rowsOf(sectionPanel('Outputs'))) expectNewStyle(row)
  })
})

describe('Classic Production options', () => {
  it('renders the rows in Classic\'s style', () => {
    const prod = production({
      sources: [
        { sourceId: 'cam-1', mixerInput: 'video_in_0' },
        { sourceId: 'cam-2', mixerInput: 'video_in_1' },
        { sourceId: 'Whip', mixerInput: 'video_in_15', returnFeed: { synced: 'program-minus' } },
      ],
      outputAssignments: [{ outputId: 'out-rec' }],
    })
    render(<ProductionOptionsModal production={prod} onClose={() => {}} />)
    expect(screen.getByText('Guest Slots').className).toContain('text-orange-500')
    expect(screen.getByRole('combobox', { name: 'Input 1 source' }).className).toContain('bg-[--color-surface-raised]')
    expect(screen.getByRole('combobox', { name: 'Output 1' }).className).toContain('bg-[--color-surface-raised]')
    expect(screen.getAllByText('Recording').some((el) => el.className.includes('uppercase'))).toBe(true)
    expect(screen.getByRole('button', { name: 'Remove input 1' }).className).toContain('hover:text-red-400')
  })
})
