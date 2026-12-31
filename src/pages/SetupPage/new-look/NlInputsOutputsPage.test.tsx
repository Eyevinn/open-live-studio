// @vitest-environment jsdom
/**
 * New-look Inputs and outputs page (OL-117a, open-live-studio#346): the page
 * with seven tabs and no numbers, the Sources table with "Used in", editing in
 * a side panel with every Classic field, delete naming the productions, audio
 * tracks from the list or by number, the other tabs in the new look too
 * (OL-117b/c), and read-only below 768 px (ADR-001). Classic stays as it was.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { sourcesApi, type AudioStreamsResponse } from '@/lib/api'
import { formatCheckTime } from '@/lib/source-check'
import { LOOK_STORAGE_KEY } from '@/lib/look'
import { useLookStore } from '@/store/look.store'
import { useSourcesStore, type Source } from '@/store/sources.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useGatewaysStore } from '@/store/gateways.store'
import { SetupPage } from '../index'

vi.mock('@/hooks/useServerInfo', () => ({ refreshServerInfo: async () => {}, useServerInfo: () => ({ info: { stromHost: 'strom.example.com' }, loaded: true }) }))
let phone = false
vi.mock('@/hooks/usePhoneLayout', () => ({ useIsPhone: () => phone }))
// Classic's I/O page; stand-ins show which tab is open.
vi.mock('../GatewaysPanel', () => ({ GatewaysPanel: () => <p>Classic gateways content</p> }))
vi.mock('../StoragePanel', () => ({ StoragePanel: () => <p>Classic storage content</p> }))
vi.mock('../IntercomPanel', () => ({ IntercomPanel: () => <p>Classic intercom content</p> }))
vi.mock('../GraphicsPanel', () => ({ GraphicsPanel: () => <p>Classic graphics content</p> }))
vi.mock('../OutputsPanel', () => ({ OutputsPanel: () => <p>Classic outputs content</p>, NewOutputDialog: () => null }))
// The new-look Outputs tab (OL-117b) has its own tests in NlOutputsTab.test.tsx.
vi.mock('./NlOutputsTab', () => ({ NlOutputsTab: () => <p>New-look outputs table</p> }))
vi.mock('../RecordingsPanel', () => ({ RecordingsPanel: () => <p>Classic recordings content</p> }))
// The other new-look tabs (OL-117c) have their own tests in NlIoTabs.test.tsx.
vi.mock('./NlGatewaysTab', () => ({ NlGatewaysTab: () => <p>New-look gateways tab</p> }))
vi.mock('./NlStorageTab', () => ({ NlStorageTab: () => <p>New-look storage tab</p> }))
vi.mock('./NlIntercomTab', () => ({ NlIntercomTab: () => <p>New-look intercom tab</p> }))
vi.mock('./NlGraphicsTab', () => ({ NlGraphicsTab: () => <p>New-look graphics tab</p> }))
vi.mock('./NlRecordingsTab', () => ({ NlRecordingsTab: () => <p>New-look recordings tab</p> }))

type UpdateFields = Parameters<ReturnType<typeof useSourcesStore.getState>['updateSource']>[1]
const updateSource = vi.fn<(id: string, fields: UpdateFields, opts?: { quiet?: boolean }) => Promise<void>>()
const removeSource = vi.fn<(id: string) => Promise<void>>()
const audioStreams = vi.spyOn(sourcesApi, 'audioStreams')

const EIGHT_STREAMS: AudioStreamsResponse = {
  selectedIndex: 0,
  discovery: 'available',
  streams: Array.from({ length: 8 }, (_, index) => ({ index, codec: 'aac', channels: 2 })),
}
const NO_STREAMS: AudioStreamsResponse = { selectedIndex: 0, discovery: 'unavailable', reason: 'no-live-flow', streams: null }

function source(overrides: Partial<Source>): Source {
  return {
    id: 'src-1', name: 'Camera 1', address: 'srt://sender.example.com:9000?mode=caller',
    streamType: 'srt', status: 'inactive', color: '#fff', latency: 125, ...overrides,
  }
}

function production(id: string, name: string, sourceIds: string[], status: Production['status'] = 'inactive'): Production {
  return {
    id, name, status,
    sources: sourceIds.map((sourceId, i) => ({ sourceId, mixerInput: `video_in_${i}` })),
    graphicAssignments: [], outputAssignments: [],
  } as Production
}

const SOURCES: Source[] = [
  source({ id: 'cam-1', name: 'Camera 1' }),
  source({ id: 'cam-2', name: 'Camera 2' }),
  source({ id: 'spare', name: 'Spare camera' }),
]
const PRODUCTIONS: Production[] = [
  production('p1', 'Evening News', ['cam-1', 'cam-2']),
  production('p2', 'Morning Show', ['cam-1']),
]

function setup({ sources = SOURCES, productions = PRODUCTIONS, url = '/setup' }: { sources?: Source[]; productions?: Production[]; url?: string } = {}) {
  useSourcesStore.setState({ sources, isLoading: false, lastFetchedAt: Date.now(), fetchAll: vi.fn(async () => {}), updateSource, removeSource })
  useProductionsStore.setState({ productions, fetchAll: vi.fn(async () => {}) })
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes><Route path="/setup/*" element={<SetupPage />} /></Routes>
    </MemoryRouter>,
  )
}

function rowOf(name: string): HTMLElement {
  return screen.getByText(name, { selector: 'td span' }).closest('tr') as HTMLElement
}

function panel(): HTMLElement {
  return screen.getByRole('dialog', { name: /^Edit / })
}

beforeEach(() => {
  phone = false
  useLookStore.setState({ look: 'new' })
  updateSource.mockReset().mockResolvedValue(undefined)
  removeSource.mockReset().mockResolvedValue(undefined)
  audioStreams.mockReset().mockResolvedValue(EIGHT_STREAMS)
  useGatewaysStore.setState({ gateways: [], fetchAll: vi.fn(async () => {}) })
})

afterEach(() => {
  cleanup()
  useLookStore.setState({ look: 'classic' })
})

describe('Inputs and outputs page (OL-117a)', () => {
  it('is called Inputs and outputs and has the seven tabs, with no numbers', () => {
    setup()
    expect(screen.getByRole('heading', { level: 1, name: 'Inputs and outputs' })).toBeTruthy()
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent)
    expect(tabs).toEqual(['Sources', 'Gateways', 'Storage', 'Intercom', 'Graphics', 'Outputs', 'Recordings'])
    expect(screen.getByRole('tab', { name: 'Sources' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('button', { name: 'Restore from file' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Save to file' })).toBeTruthy()
  })

  it('Save to file and Restore from file open the same dialogs as Classic, so a file works in both looks (OL-117d)', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Save to file' }))
    expect(screen.getByRole('heading', { name: 'Save configuration' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Sections to save' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('heading', { name: 'Save configuration' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Restore from file' }))
    expect(screen.getByRole('heading', { name: 'Restore from file' })).toBeTruthy()
  })

  it('shows every tab in the new look, none with Classic content, and the arrow keys move between tabs', () => {
    setup()
    fireEvent.click(screen.getByRole('tab', { name: 'Graphics' }))
    expect(within(screen.getByRole('tabpanel')).getByText('New-look graphics tab')).toBeTruthy()
    expect(within(screen.getByRole('tabpanel')).queryByText('Classic graphics content')).toBeNull()
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Graphics' }), { key: 'ArrowRight' })
    // Outputs is built in the new look (OL-117b).
    expect(within(screen.getByRole('tabpanel')).getByText('New-look outputs table')).toBeTruthy()
    expect(within(screen.getByRole('tabpanel')).queryByText('Classic outputs content')).toBeNull()
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Outputs' }), { key: 'ArrowRight' })
    expect(within(screen.getByRole('tabpanel')).getByText('New-look recordings tab')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Recordings' }))
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Recordings' }), { key: 'Home' })
    expect(screen.getByRole('table', { name: 'Sources' })).toBeTruthy()
    for (const [tab, text] of [['Gateways', 'New-look gateways tab'], ['Storage', 'New-look storage tab'], ['Intercom', 'New-look intercom tab']] as const) {
      fireEvent.click(screen.getByRole('tab', { name: tab }))
      expect(within(screen.getByRole('tabpanel')).getByText(text)).toBeTruthy()
    }
  })

  it('opens the tab named in the link', () => {
    setup({ url: '/setup?tab=storage' })
    expect(screen.getByText('New-look storage tab')).toBeTruthy()
  })

  it('Classic keeps its own I/O page', () => {
    useLookStore.setState({ look: 'classic' })
    setup()
    expect(screen.queryByRole('heading', { level: 1, name: 'Inputs and outputs' })).toBeNull()
    expect(screen.getByText('I/O')).toBeTruthy()
    expect(screen.getByRole('button', { name: '+ New Source' })).toBeTruthy()
  })
})

describe('switching the look on Inputs and outputs (OL-118b, #372)', () => {
  afterEach(() => localStorage.clear())

  it('has Back to Classic in the header, also on a phone', () => {
    setup()
    expect(screen.getByRole('button', { name: 'Back to Classic' })).toBeTruthy()
    cleanup()
    phone = true
    setup()
    expect(screen.getByRole('button', { name: 'Back to Classic' })).toBeTruthy()
  })

  it('Back to Classic keeps the same page and tab, and Try the new look comes back to it', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    setup()
    fireEvent.click(screen.getByRole('tab', { name: 'Graphics' }))
    fireEvent.click(screen.getByRole('button', { name: 'Back to Classic' }))
    expect(useLookStore.getState().look).toBe('classic')
    expect(screen.getByText('I/O')).toBeTruthy()
    expect(screen.getByText('Classic graphics content')).toBeTruthy()
    // Saved, and no question or dialog after the switch (OL-138, #415).
    expect(localStorage.getItem(LOOK_STORAGE_KEY)).toBe('classic')
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Try the new look' }))
    expect(useLookStore.getState().look).toBe('new')
    expect(screen.getByRole('tab', { name: 'Graphics' }).getAttribute('aria-selected')).toBe('true')
    expect(within(screen.getByRole('tabpanel')).getByText('New-look graphics tab')).toBeTruthy()
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('Sources table', () => {
  it('has the Name, Type, Address and Used in columns', () => {
    setup()
    const headers = within(screen.getByRole('table', { name: 'Sources' })).getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers).toEqual(['Name', 'Type', 'Address', 'Used in', 'Actions'])
  })

  it('Used in is right for a source in no, one and two productions', () => {
    setup({ productions: [production('p1', 'Evening News', ['cam-1', 'cam-2']), production('p2', 'Morning Show', ['cam-1'])] })
    expect(within(rowOf('Spare camera')).getByTestId('used-in').textContent).toBe('Not used')
    expect(within(rowOf('Camera 2')).getByTestId('used-in').textContent).toBe('Evening News')
    expect(within(rowOf('Camera 1')).getByTestId('used-in').textContent).toBe('Evening News and Morning Show')
  })

  it('gives the address to send to with a copy button for a listener source', () => {
    setup({ sources: [source({ id: 'l1', name: 'Listener cam', address: 'srt://:5018?mode=listener' })], productions: [] })
    expect(within(rowOf('Listener cam')).getByRole('button', { name: /Copy address to send to/ })).toBeTruthy()
  })

  it('deleting a used source names the productions, and Delete removes it', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Delete Camera 1' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete Camera 1?' })
    expect(within(dialog).getByText('It is used in Evening News and Morning Show. Those productions will lose this source.')).toBeTruthy()
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(removeSource).toHaveBeenCalledWith('cam-1')
  })

  it('deleting an unused source says only that it cannot be undone', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Delete Spare camera' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete Spare camera?' })
    expect(within(dialog).queryByText(/It is used in/)).toBeNull()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(removeSource).not.toHaveBeenCalled()
  })

  it('locks Edit and Delete for a source in a running production, as Classic does', () => {
    setup({ productions: [production('p1', 'Evening News', ['cam-1'], 'active')] })
    expect((screen.getByRole('button', { name: 'Edit Camera 1' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Delete Camera 1' }) as HTMLButtonElement).disabled).toBe(true)
    expect(within(rowOf('Camera 1')).getByText('In a running production')).toBeTruthy()
  })

  it('below 768 px is read-only: no New source, Edit, Delete or Restore', () => {
    phone = true
    setup()
    expect(screen.queryByRole('button', { name: 'New source' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Edit / })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Delete / })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Restore from file' })).toBeNull()
    expect(within(rowOf('Camera 1')).getByTestId('used-in').textContent).toBe('Evening News and Morning Show')
  })

  it('New source opens the same New Source dialog as Classic, titled in sentence case (OL-137, #403)', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'New source' }))
    expect(screen.getByRole('heading', { name: 'New source' })).toBeTruthy()
    expect(screen.getByPlaceholderText('Camera 4 — Closeup')).toBeTruthy()
  })
})

describe('Side panel', () => {
  it('opens beside the list, which stays visible, and Escape closes it and gives focus back', async () => {
    setup()
    const edit = screen.getByRole('button', { name: 'Edit Spare camera' })
    edit.focus()
    fireEvent.click(edit)
    const p = panel()
    expect(within(p).getByRole('heading', { name: 'Edit Spare camera' })).toBeTruthy()
    expect(screen.getByRole('table', { name: 'Sources' })).toBeTruthy()
    expect(document.activeElement).toBe(within(p).getByLabelText('Name'))
    await within(p).findByRole('button', { name: '+ Add track' })
    fireEvent.keyDown(within(p).getByLabelText('Name'), { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: /^Edit / })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit Spare camera' }))
  })

  it('saves the name and latency with the same PATCH as Classic, then closes', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Edit Spare camera' }))
    const p = panel()
    await within(p).findByRole('button', { name: '+ Add track' })
    fireEvent.change(within(p).getByLabelText('Name'), { target: { value: 'Camera 3' } })
    fireEvent.change(within(p).getByLabelText('Latency (ms)'), { target: { value: '400' } })
    fireEvent.click(within(p).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(updateSource).toHaveBeenCalledTimes(1))
    expect(updateSource.mock.calls[0]![0]).toBe('spare')
    expect(updateSource.mock.calls[0]![1]).toEqual({ name: 'Camera 3', latency: 400 })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /^Edit / })).toBeNull())
  })

  it('a source with 8 named tracks in order can be saved', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Edit Spare camera' }))
    const p = panel()
    const add = await within(p).findByRole('button', { name: '+ Add track' })
    for (let i = 1; i < 8; i++) fireEvent.click(i === 1 ? add : within(p).getByRole('button', { name: '+ Add track' }))
    // Up to 8: the button is gone at 8 tracks.
    expect(within(p).queryByRole('button', { name: '+ Add track' })).toBeNull()
    const names = ['English', 'Swedish', 'Stadium', 'Commentary', 'Norwegian', 'Danish', 'Finnish', 'Reporter']
    names.forEach((name, i) => fireEvent.change(within(p).getByLabelText(`Track ${i + 1} label`), { target: { value: name } }))
    // Put track 3 (Stadium) first.
    fireEvent.click(within(p).getByRole('button', { name: 'Move track 3 up' }))
    fireEvent.click(within(p).getByRole('button', { name: 'Move track 2 up' }))
    fireEvent.click(within(p).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(updateSource).toHaveBeenCalledTimes(1))
    expect(updateSource.mock.calls[0]![1]).toMatchObject({
      audioTracks: [2, 0, 1, 3, 4, 5, 6, 7],
      audioTrackLabels: ['Stadium', 'English', 'Swedish', 'Commentary', 'Norwegian', 'Danish', 'Finnish', 'Reporter'],
    })
    expect(updateSource.mock.calls[0]![1]).not.toHaveProperty('audioStreamIndex')
  })

  it('lists the known tracks to choose from', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Edit Spare camera' }))
    const p = panel()
    await within(p).findByRole('button', { name: '+ Add track' })
    expect(audioStreams).toHaveBeenCalledWith('spare')
    expect((p.querySelector('#nl-edit-audio-stream') as HTMLElement).tagName).toBe('SELECT')
    expect(within(p).getByText(/Choose each track from the list/)).toBeTruthy()
  })

  it('without known tracks, tracks are chosen by number', async () => {
    audioStreams.mockResolvedValue(NO_STREAMS)
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Edit Spare camera' }))
    const p = panel()
    await within(p).findByRole('button', { name: '+ Add track' })
    const first = p.querySelector('#nl-edit-audio-stream') as HTMLInputElement
    expect(first.tagName).toBe('INPUT')
    expect(first.type).toBe('number')
    expect(within(p).getByText(/Choose each track by its number/)).toBeTruthy()
  })

  it('has no audio tracks section for a type that does not support it', async () => {
    setup({ sources: [source({ id: 'h1', name: 'Scoreboard', streamType: 'html', address: 'https://graphics.example.com/score' })], productions: [] })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Scoreboard' }))
    const p = panel()
    expect(within(p).queryByText('Audio tracks')).toBeNull()
    expect(audioStreams).not.toHaveBeenCalled()
    // HTML sources keep their sign-in.
    expect(within(p).getByLabelText('Interactive (Popup)')).toBeTruthy()
    expect((within(p).getByLabelText('Web address') as HTMLInputElement).value).toBe('https://graphics.example.com/score')
  })

  it('a stored credential is never shown or sent again', async () => {
    setup({
      sources: [source({
        id: 'h1', name: 'Scoreboard', streamType: 'html', address: 'https://graphics.example.com/score',
        auth: { mode: 'header', header: { name: 'Authorization', valueSet: true } },
      })],
      productions: [],
    })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Scoreboard' }))
    const p = panel()
    const value = within(p).getByLabelText('Credential value') as HTMLInputElement
    expect(value.value).toBe('')
    expect(value.type).toBe('password')
    fireEvent.click(within(p).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(updateSource).toHaveBeenCalledTimes(1))
    expect(updateSource.mock.calls[0]![1]).not.toHaveProperty('auth')
    expect(updateSource.mock.calls[0]![1]).not.toHaveProperty('address')
  })

  it('a stored SRT passphrase is not shown, and is kept when the passphrase is left blank', async () => {
    setup({ sources: [source({ id: 'l1', name: 'Listener cam', address: 'srt://:5018?mode=listener&passphrase=***' })], productions: [] })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Listener cam' }))
    const p = panel()
    await within(p).findByRole('button', { name: '+ Add track' })
    expect(p.textContent).not.toContain('***')
    for (const input of Array.from(p.querySelectorAll('input'))) expect(input.value).not.toContain('***')
    fireEvent.click(within(p).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(updateSource).toHaveBeenCalledTimes(1))
    expect(updateSource.mock.calls[0]![1]).not.toHaveProperty('address')
  })

  it('lists the saved tracks, marked as saved and with their read time, when the source is not live (OL-120)', async () => {
    const readAt = '2026-12-28T20:15:00.000Z'
    audioStreams.mockResolvedValue({
      ...NO_STREAMS,
      saved: { streams: [{ index: 0, channels: 2 }, { index: 1, channels: 2 }], readAt },
    })
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Edit Spare camera' }))
    const p = panel()
    await within(p).findByRole('button', { name: '+ Add track' })
    const first = p.querySelector('#nl-edit-audio-stream') as HTMLSelectElement
    expect(first.tagName).toBe('SELECT')
    expect(Array.from(first.options).map((o) => o.textContent)).toEqual(['Stream 0 · 2 ch (saved)', 'Stream 1 · 2 ch (saved)'])
    expect(p.textContent).toContain(`Saved tracks, read ${formatCheckTime(readAt)}.`)
  })

  it('a live list is not marked as saved', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Edit Spare camera' }))
    const p = panel()
    await within(p).findByRole('button', { name: '+ Add track' })
    const first = p.querySelector('#nl-edit-audio-stream') as HTMLSelectElement
    expect(first.options[0]!.textContent).toBe('Stream 0 · aac · 2 ch')
    expect(within(p).queryByText(/Saved tracks/)).toBeNull()
  })

  it('a source can be checked from the table, and the answer is shown on its row (OL-120)', async () => {
    const check = vi.spyOn(sourcesApi, 'check').mockResolvedValue({
      sourceId: 'spare', checkedAt: '2026-12-29T10:00:00.000Z', durationMs: 2000, result: 'sending', mode: 'caller', cleanup: 'done',
      video: { width: 1920, height: 1080, framerate: '50/1', interlaced: false }, audioStreams: [{ index: 0, channels: 2 }],
    })
    setup()
    fireEvent.click(within(rowOf('Spare camera')).getByRole('button', { name: 'Check Spare camera' }))
    const status = within(rowOf('Spare camera')).getByRole('status', { name: 'Check of Spare camera' })
    await waitFor(() => expect(status.textContent).toContain('Sending'))
    expect(check).toHaveBeenCalledWith('spare')
    expect(status.textContent).toContain('1920×1080, 50 fps; 1 audio track: Stream 0 · 2 ch.')
    check.mockRestore()
  })

  it("shows a source's last check on its row, also on a phone", () => {
    phone = true
    setup({ sources: [source({ id: 'cam-1', name: 'Camera 1', lastCheck: { result: 'waiting-for-connection', checkedAt: '2026-12-29T10:00:00.000Z' } })], productions: [] })
    expect(within(rowOf('Camera 1')).getByRole('status', { name: 'Check of Camera 1' }).textContent).toContain('Waiting for the camera')
    expect(screen.queryByRole('button', { name: 'Check Camera 1' })).toBeNull()
  })

  it('opens from a `?tab=sources&edit=<id>` link', async () => {
    setup({ url: '/setup?tab=sources&edit=cam-2' })
    expect(await screen.findByRole('dialog', { name: 'Edit Camera 2' })).toBeTruthy()
    await act(async () => {})
  })
})
