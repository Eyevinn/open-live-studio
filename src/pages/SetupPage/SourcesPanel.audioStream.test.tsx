// @vitest-environment jsdom
/**
 * Edit Source "Audio stream" gating (studio#243, OL-45). The backend applies a
 * chosen audio stream for MPEG-TS/SRT only; EFP always uses the first stream,
 * so the dialog must not offer the control, discover streams, or PATCH a
 * non-zero index for EFP sources.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { sourcesApi, type AudioStreamsResponse } from '@/lib/api'
import { EFP_AUDIO_STREAM_NOTE } from '@/lib/audio-stream-index'
import { AUDIO_STREAMS_LOCKED_NOTE } from '@/lib/audio-tracks'
import { useSourcesStore, type Source } from '@/store/sources.store'
import { useGatewaysStore } from '@/store/gateways.store'
import { useProductionsStore } from '@/store/productions.store'
import { SourcesPanel } from './SourcesPanel'

vi.mock('@/hooks/useServerInfo', () => ({ refreshServerInfo: async () => {}, useServerInfo: () => ({ info: null, loaded: true }) }))
vi.mock('@/hooks/usePhoneLayout', () => ({ useIsPhone: () => false }))

type UpdateFields = Parameters<ReturnType<typeof useSourcesStore.getState>['updateSource']>[1]
const updateSource = vi.fn<(id: string, fields: UpdateFields) => Promise<void>>()
const audioStreams = vi.spyOn(sourcesApi, 'audioStreams')

function source(overrides: Partial<Source>): Source {
  return {
    id: 'src-1', name: 'Cam 1', address: 'srt://sender.example.com:9000?mode=caller',
    streamType: 'srt', status: 'active', color: '#fff', latency: 125, ...overrides,
  }
}

function renderWith(src: Source) {
  useSourcesStore.setState({ sources: [src], fetchAll: vi.fn(async () => {}), updateSource })
  render(<SourcesPanel />)
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  // Modal has no dialog role; the only other modals (New/Delete) are closed, so
  // the edit dialog is the Save button's enclosing modal panel.
  return screen.getByRole('button', { name: 'Save' }).closest('.rounded-xl') as HTMLElement
}

function save(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
}

beforeEach(() => {
  updateSource.mockReset().mockResolvedValue(undefined)
  audioStreams.mockReset()
  useGatewaysStore.setState({ gateways: [], fetchAll: vi.fn(async () => {}) })
  useProductionsStore.setState({ productions: [] })
})

afterEach(() => cleanup())

describe('SourcesPanel Edit — audio stream (OL-45)', () => {
  it('EFP: no control, shows the note, no discovery, no audioStreamIndex in the PATCH', () => {
    const dialog = renderWith(source({ streamType: 'efp' }))
    expect(dialog.querySelector('#edit-audio-stream')).toBeNull()
    expect(within(dialog).getByText(EFP_AUDIO_STREAM_NOTE)).toBeTruthy()
    expect(audioStreams).not.toHaveBeenCalled()
    save(dialog)
    expect(updateSource).toHaveBeenCalledTimes(1)
    expect(updateSource.mock.calls[0]![1]).not.toHaveProperty('audioStreamIndex')
  })

  it('EFP with a stale stored index: says it is ignored and clears it to 0 on Save', () => {
    const dialog = renderWith(source({ streamType: 'efp', audioStreamIndex: 2 }))
    expect(dialog.querySelector('#edit-audio-stream')).toBeNull()
    expect(within(dialog).getByText(/previously saved stream 2 is ignored/)).toBeTruthy()
    expect(audioStreams).not.toHaveBeenCalled()
    save(dialog)
    expect(updateSource.mock.calls[0]![1].audioStreamIndex).toBe(0)
  })

  it('SRT: still discovers streams, shows the control and PATCHes a changed index', async () => {
    const res: AudioStreamsResponse = {
      selectedIndex: 0,
      discovery: 'available',
      streams: [{ index: 0, codec: 'aac', channels: 2 }, { index: 1, codec: 'aac', channels: 2 }],
    }
    audioStreams.mockResolvedValue(res)
    const dialog = renderWith(source({ streamType: 'srt' }))
    expect(audioStreams).toHaveBeenCalledWith('src-1')
    expect(within(dialog).queryByText(EFP_AUDIO_STREAM_NOTE)).toBeNull()
    const select = await within(dialog).findByRole('combobox')
    expect(select.id).toBe('edit-audio-stream')
    fireEvent.change(select, { target: { value: '1' } })
    save(dialog)
    expect(updateSource.mock.calls[0]![1].audioStreamIndex).toBe(1)
  })
})

/**
 * Read-only "Audio streams" view on the source row (studio#290, OL-95). The
 * backend can only list streams while the source is live in a production, and
 * Edit Source is locked then, so the list is reachable from the row instead.
 */
describe('SourcesPanel row — Audio streams view for a live source (studio#290)', () => {
  const TWO_STREAMS: AudioStreamsResponse = {
    selectedIndex: 0,
    discovery: 'available',
    streams: [{ index: 0, codec: 'aac', channels: 2, language: 'eng' }, { index: 1, codec: 'aac', channels: 6 }],
  }

  function renderLive(src: Source, live = true) {
    useSourcesStore.setState({ sources: [src], fetchAll: vi.fn(async () => {}), updateSource })
    useProductionsStore.setState({
      productions: [{
        id: 'p1', name: 'Live', status: live ? 'active' : 'inactive',
        sources: [{ sourceId: src.id, mixerInput: 'input1' }],
        graphicAssignments: [], outputAssignments: [],
      }],
    } as never)
    render(<SourcesPanel />)
  }

  function openStreams(): HTMLElement {
    fireEvent.click(screen.getByRole('button', { name: 'Audio streams' }))
    return screen.getByRole('button', { name: 'Done' }).closest('.rounded-xl') as HTMLElement
  }

  it('shows the button only for a live MPEG-TS/SRT source', () => {
    renderLive(source({ streamType: 'srt' }), false)
    expect(screen.queryByRole('button', { name: 'Audio streams' })).toBeNull()
    cleanup()
    renderLive(source({ streamType: 'efp' }))
    expect(screen.queryByRole('button', { name: 'Audio streams' })).toBeNull()
    cleanup()
    renderLive(source({ streamType: 'srt' }))
    expect(screen.getByRole('button', { name: 'Audio streams' })).toBeTruthy()
  })

  it('also shows it for a live gateway-owned SRT source', () => {
    renderLive(source({ streamType: 'srt', gatewayId: 'gw-1' }))
    expect(screen.getByRole('button', { name: 'Audio streams' })).toBeTruthy()
  })

  it('keeps Edit disabled with its tooltip while live', () => {
    renderLive(source({ streamType: 'srt' }))
    const edit = screen.getByRole('button', { name: 'Edit' }) as HTMLButtonElement
    expect(edit.disabled).toBe(true)
    expect(edit.title).toBe('Cannot edit source in an active production')
  })

  it('lists each stream with its number and channel count, marks the tracks in use and opens no Edit dialog', async () => {
    audioStreams.mockResolvedValue(TWO_STREAMS)
    renderLive(source({ streamType: 'srt', audioTracks: [1, 0] }))
    const modal = openStreams()
    expect(audioStreams).toHaveBeenCalledWith('src-1')
    expect(await within(modal).findByText('This source carries 2 audio streams.')).toBeTruthy()
    const items = within(within(modal).getByRole('list', { name: 'Audio streams' })).getAllByRole('listitem')
    expect(items.map((li) => li.textContent)).toEqual([
      'Stream 0 · aac · 2 ch · engin use as track 2',
      'Stream 1 · aac · 6 chin use as track 1',
    ])
    expect(within(modal).getByText(AUDIO_STREAMS_LOCKED_NOTE)).toBeTruthy()
    // Read-only: no track controls, and the row click did not open Edit Source.
    expect(within(modal).queryByRole('combobox')).toBeNull()
    expect(within(modal).queryByRole('spinbutton')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  })

  it('marks the single stored stream as in use', async () => {
    audioStreams.mockResolvedValue(TWO_STREAMS)
    renderLive(source({ streamType: 'srt', audioStreamIndex: 1 }))
    const modal = openStreams()
    const items = await within(modal).findAllByRole('listitem')
    expect(items[0]!.textContent).not.toMatch(/in use/)
    expect(items[1]!.textContent).toMatch(/in use$/)
  })

  it('shows the reason when discovery is unavailable', async () => {
    audioStreams.mockResolvedValue({ selectedIndex: 0, discovery: 'unavailable', reason: 'no-live-flow', streams: null })
    renderLive(source({ streamType: 'srt' }))
    const modal = openStreams()
    expect(await within(modal).findByText(/source has no live flow/)).toBeTruthy()
    expect(within(modal).queryByRole('list')).toBeNull()
    expect(within(modal).getByText(AUDIO_STREAMS_LOCKED_NOTE)).toBeTruthy()
  })

  it('shows an error when the request fails', async () => {
    audioStreams.mockRejectedValue(new Error('network'))
    renderLive(source({ streamType: 'srt' }))
    const modal = openStreams()
    expect((await within(modal).findByRole('alert')).textContent).toMatch(/Could not list the audio streams/)
  })

  it('shows a loading state first and closes on Done', () => {
    audioStreams.mockReturnValue(new Promise(() => {}))
    renderLive(source({ streamType: 'srt' }))
    const modal = openStreams()
    expect(within(modal).getByText('Discovering audio streams…')).toBeTruthy()
    fireEvent.click(within(modal).getByRole('button', { name: 'Done' }))
    expect(screen.queryByText('Discovering audio streams…')).toBeNull()
  })
})
