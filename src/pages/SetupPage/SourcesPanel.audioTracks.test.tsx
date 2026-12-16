// @vitest-environment jsdom
/**
 * Edit/New Source multi-track audio (studio#286, OL-91b). The single "Audio
 * stream" field becomes an ordered track list with optional labels for
 * MPEG-TS/SRT sources. Contract: open-live `docs/openapi.yaml` SourcePatch and
 * `docs/specs/audio-stream-selection.md` §9 — `audioTracks`/`audioTrackLabels`,
 * never together with `audioStreamIndex`, 409 for a list change while live.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { ApiError, gatewaysApi, serverInfoApi, sourcesApi, type ApiSource, type AudioStreamsResponse } from '@/lib/api'
import { AUDIO_STREAMS_WHERE_HINT, AUDIO_TRACKS_LIVE_MESSAGE } from '@/lib/audio-tracks'
import { useSourcesStore, type Source } from '@/store/sources.store'
import { useGatewaysStore } from '@/store/gateways.store'
import { useProductionsStore } from '@/store/productions.store'
import { SourcesPanel } from './SourcesPanel'

vi.mock('@/hooks/useServerInfo', () => ({ refreshServerInfo: async () => {}, useServerInfo: () => ({ info: null, loaded: true }) }))
vi.mock('@/hooks/usePhoneLayout', () => ({ useIsPhone: () => false }))

type UpdateFields = Parameters<ReturnType<typeof useSourcesStore.getState>['updateSource']>[1]
const updateSource = vi.fn<(id: string, fields: UpdateFields, opts?: { quiet?: boolean }) => Promise<void>>()
const audioStreams = vi.spyOn(sourcesApi, 'audioStreams')

const THREE_STREAMS: AudioStreamsResponse = {
  selectedIndex: 0,
  discovery: 'available',
  streams: [
    { index: 0, codec: 'aac', channels: 2 },
    { index: 1, codec: 'aac', channels: 2 },
    { index: 2, codec: 'aac', channels: 2 },
  ],
}

function source(overrides: Partial<Source>): Source {
  return {
    id: 'src-1', name: 'Cam 1', address: 'srt://sender.example.com:9000?mode=caller',
    streamType: 'srt', status: 'active', color: '#fff', latency: 125, ...overrides,
  }
}

async function openEdit(src: Source): Promise<HTMLElement> {
  useSourcesStore.setState({ sources: [src], fetchAll: vi.fn(async () => {}), updateSource })
  render(<SourcesPanel />)
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  const dialog = screen.getByRole('button', { name: 'Save' }).closest('.rounded-xl') as HTMLElement
  // Wait for discovery to settle (the first track's control appears).
  await within(dialog).findByRole('button', { name: '+ Add track' })
  return dialog
}

function save(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
}

beforeEach(() => {
  updateSource.mockReset().mockResolvedValue(undefined)
  audioStreams.mockReset().mockResolvedValue(THREE_STREAMS)
  useGatewaysStore.setState({ gateways: [], fetchAll: vi.fn(async () => {}) })
  useProductionsStore.setState({ productions: [] })
})

afterEach(() => cleanup())

describe('SourcesPanel Edit — audio tracks (studio#286)', () => {
  it('a single-track source shows one stream control and no label field, as before', async () => {
    const dialog = await openEdit(source({ audioStreamIndex: 1 }))
    expect(within(dialog).getAllByRole('combobox')).toHaveLength(1)
    expect((dialog.querySelector('#edit-audio-stream') as HTMLSelectElement).value).toBe('1')
    expect(within(dialog).queryByLabelText('Track 1 label')).toBeNull()
    save(dialog)
    expect(updateSource.mock.calls[0]![1]).not.toHaveProperty('audioStreamIndex')
    expect(updateSource.mock.calls[0]![1]).not.toHaveProperty('audioTracks')
  })

  it('choosing streams 1 and 3 with a label PATCHes audioTracks + labels and no audioStreamIndex', async () => {
    const dialog = await openEdit(source({}))
    fireEvent.click(within(dialog).getByRole('button', { name: '+ Add track' }))
    // The new row picks the first free discovered stream (index 1); make it index 2 (stream 3).
    const second = within(dialog).getByLabelText('Track 2 stream') as HTMLSelectElement
    expect(second.value).toBe('1')
    fireEvent.change(second, { target: { value: '2' } })
    fireEvent.change(within(dialog).getByLabelText('Track 2 label'), { target: { value: 'Commentary' } })
    save(dialog)
    const fields = updateSource.mock.calls[0]![1]
    expect(fields.audioTracks).toEqual([0, 2])
    expect(fields.audioTrackLabels).toEqual(['', 'Commentary'])
    expect(fields).not.toHaveProperty('audioStreamIndex')
  })

  it('loads a stored track list with labels and saves a reorder', async () => {
    const dialog = await openEdit(source({ audioStreamIndex: 0, audioTracks: [0, 2], audioTrackLabels: ['Program', 'Commentary'] }))
    expect((within(dialog).getByLabelText('Track 1 label') as HTMLInputElement).value).toBe('Program')
    expect((within(dialog).getByLabelText('Track 2 stream') as HTMLSelectElement).value).toBe('2')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move track 2 up' }))
    save(dialog)
    expect(updateSource.mock.calls[0]![1]).toMatchObject({ audioTracks: [2, 0], audioTrackLabels: ['Commentary', 'Program'] })
  })

  it('removing back to one unlabelled track sends audioStreamIndex alone', async () => {
    const dialog = await openEdit(source({ audioStreamIndex: 0, audioTracks: [0, 2] }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove track 1' }))
    save(dialog)
    const fields = updateSource.mock.calls[0]![1]
    expect(fields.audioStreamIndex).toBe(2)
    expect(fields).not.toHaveProperty('audioTracks')
    expect(fields).not.toHaveProperty('audioTrackLabels')
  })

  it('blocks a repeated stream inline without a PATCH', async () => {
    const dialog = await openEdit(source({ audioStreamIndex: 0, audioTracks: [0, 2] }))
    fireEvent.change(within(dialog).getByLabelText('Track 2 stream'), { target: { value: '0' } })
    save(dialog)
    expect(await within(dialog).findByText('Each audio stream can be chosen only once.')).toBeTruthy()
    expect(updateSource).not.toHaveBeenCalled()
  })

  it('shows the backend track-list 409 as "stop the production first" and keeps the dialog open', async () => {
    updateSource.mockRejectedValue(new ApiError(
      'Source audio tracks cannot be changed while in use by active production "Live"; deactivate it first', 409, {},
    ))
    const dialog = await openEdit(source({}))
    fireEvent.click(within(dialog).getByRole('button', { name: '+ Add track' }))
    save(dialog)
    expect(await within(dialog).findByRole('alert')).toHaveProperty('textContent', AUDIO_TRACKS_LIVE_MESSAGE)
  })

  it('falls back to typed stream numbers when discovery is unavailable', async () => {
    audioStreams.mockResolvedValue({ selectedIndex: 0, discovery: 'unavailable', reason: 'no-live-flow' } as never)
    const dialog = await openEdit(source({}))
    expect(within(dialog).queryByRole('combobox')).toBeNull()
    // The hint points to where the list can actually be seen (studio#290), not to Edit Source.
    const hint = within(dialog).getByText((text) => text.startsWith(AUDIO_STREAMS_WHERE_HINT))
    expect(hint.textContent).toMatch(/Audio streams on its row/)
    expect(hint.textContent).toMatch(/Enter the 0-based stream index manually/)
    expect(hint.textContent).not.toMatch(/once the source is live/)
    fireEvent.click(within(dialog).getByRole('button', { name: '+ Add track' }))
    fireEvent.change(within(dialog).getByLabelText('Track 2 stream'), { target: { value: '3' } })
    save(dialog)
    expect(updateSource.mock.calls[0]![1]).toMatchObject({ audioTracks: [0, 3] })
  })

  it('EFP still has no track list', async () => {
    useSourcesStore.setState({ sources: [source({ streamType: 'efp' })], fetchAll: vi.fn(async () => {}), updateSource })
    render(<SourcesPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    expect(screen.queryByRole('button', { name: '+ Add track' })).toBeNull()
  })
})

describe('SourcesPanel New — audio tracks (studio#286)', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    vi.spyOn(gatewaysApi, 'list').mockResolvedValue([])
    vi.spyOn(serverInfoApi, 'get').mockResolvedValue(null as never)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('creates an SRT source with two labelled tracks', async () => {
    const created: ApiSource = { id: 'new', name: 'Cam 2', address: 'srt://x:9001?mode=listener', streamType: 'srt', status: 'inactive' }
    const addSource = vi.fn(async (s: Omit<Source, 'id'>) => ({ ...s, id: created.id }))
    useSourcesStore.setState({ sources: [], fetchAll: vi.fn(async () => {}), addSource })
    render(<SourcesPanel />)
    fireEvent.click(screen.getByRole('button', { name: '+ New Source' }))
    fireEvent.change(screen.getAllByRole('textbox')[0]!, { target: { value: 'Cam 2' } })
    fireEvent.change(await screen.findByPlaceholderText('e.g. 9000'), { target: { value: '9001' } })
    fireEvent.click(screen.getByRole('button', { name: '+ Add track' }))
    fireEvent.change(screen.getByLabelText('Track 1 label'), { target: { value: 'Program' } })
    fireEvent.change(screen.getByLabelText('Track 2 label'), { target: { value: 'Commentary' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await vi.waitFor(() => expect(addSource).toHaveBeenCalled())
    const body = addSource.mock.calls[0]![0]
    expect(body).toMatchObject({ audioTracks: [0, 1], audioTrackLabels: ['Program', 'Commentary'] })
    expect(body).not.toHaveProperty('audioStreamIndex')
  })

  it('says where the stream list can be seen, not "in Edit Source once live" (studio#290)', () => {
    useSourcesStore.setState({ sources: [], fetchAll: vi.fn(async () => {}) })
    render(<SourcesPanel />)
    fireEvent.click(screen.getByRole('button', { name: '+ New Source' }))
    const hint = screen.getByText(/Add a track for each stream/)
    expect(hint.textContent).toContain(AUDIO_STREAMS_WHERE_HINT)
    expect(hint.textContent).not.toMatch(/available in Edit Source/)
  })
})
