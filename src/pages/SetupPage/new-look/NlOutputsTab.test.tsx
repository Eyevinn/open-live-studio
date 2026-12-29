// @vitest-environment jsdom
/**
 * New-look Outputs tab (OL-117b, open-live-studio#347): the table with "Used
 * in" and the status in plain words (Running, Problem, Not running, Not used),
 * the error of a Problem readable in the side panel (also when the output is
 * locked while live), delete naming the productions, editing with Classic's
 * fields and saving, and read-only below 768 px (ADR-001).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ApiOutput, OutputError } from '@/lib/api'
import { useOutputsStore, type Output } from '@/store/outputs.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useStorageStore } from '@/store/storage.store'
import { NlOutputsTab } from './NlOutputsTab'

vi.mock('@/hooks/useServerInfo', () => ({ refreshServerInfo: async () => {}, useServerInfo: () => ({ info: { stromHost: 'strom.example.com' }, loaded: true }) }))

type PatchBody = Parameters<ReturnType<typeof useOutputsStore.getState>['updateOutput']>[1]
const updateOutput = vi.fn<(id: string, body: PatchBody) => Promise<ApiOutput>>()
const removeOutput = vi.fn<(id: string) => Promise<void>>()

const TS = '2026-12-29T10:00:00.000Z'
function output(overrides: Partial<Output> & Pick<Output, 'id' | 'name'>): Output {
  return { outputType: 'mpegtssrt', url: 'srt://cdn.example.com:9000?mode=caller', createdAt: TS, updatedAt: TS, ...overrides }
}

const CALLER = output({ id: 'o-caller', name: 'Partner feed' })
const LISTENER = output({ id: 'o-listener', name: 'Venue feed', outputType: 'efpsrt', url: 'srt://:9100?mode=listener&passphrase=***' })
const RTMP = output({ id: 'o-rtmp', name: 'Website stream', outputType: 'rtmp', url: undefined, rtmp: { platform: 'youtube', ingestUrl: 'rtmp://a.rtmp.youtube.com/live2', streamKeySet: true } })
const TAMS = output({ id: 'o-tams', name: 'Replay archive', outputType: 'tams', url: undefined, connectionId: 'st-tams' })
const SPARE = output({ id: 'o-spare', name: 'Spare', url: 'srt://spare.example.com:9001?mode=caller' })

function production(id: string, name: string, outputIds: string[], status: Production['status'] = 'inactive', outputErrors?: OutputError[]): Production {
  return {
    id, name, status, sources: [], graphicAssignments: [],
    outputAssignments: outputIds.map((outputId) => ({ outputId })),
    ...(outputErrors ? { outputErrors } : {}),
  } as Production
}

function outputError(outputId: string, error: string, part: Partial<OutputError> = {}): OutputError {
  return {
    outputId, outputType: 'mpegtssrt', outputName: 'x', mixerInput: null, sourceId: null, sourceName: null,
    state: 'error', firstAt: TS, lastAt: TS, count: 1, error, ...part,
  }
}

function setup({ outputs = [CALLER, LISTENER, RTMP, TAMS, SPARE], productions = [] as Production[], phone = false, focusId = null as string | null } = {}) {
  useOutputsStore.setState({ outputs, isLoading: false, lastFetchedAt: Date.now(), fetchAll: vi.fn(async () => {}), updateOutput, removeOutput })
  useProductionsStore.setState({ productions, fetchAll: vi.fn(async () => {}) })
  useStorageStore.setState({ connections: [], loaded: true, loadError: null, fetchAll: vi.fn(async () => {}) })
  return render(<NlOutputsTab isPhone={phone} focusId={focusId} />)
}

function rowOf(name: string): HTMLElement {
  return screen.getByText(name, { selector: 'td span' }).closest('tr') as HTMLElement
}

function statusOf(name: string): string {
  return within(rowOf(name)).getByTestId('output-status').textContent ?? ''
}

beforeEach(() => {
  updateOutput.mockReset().mockImplementation(async (id, body) => ({ ...CALLER, id, ...(body.name ? { name: body.name } : {}) } as ApiOutput))
  removeOutput.mockReset().mockResolvedValue(undefined)
})

afterEach(() => { cleanup() })

describe('Outputs table (OL-117b)', () => {
  it('has the Name, Type, Destination, Used in and Status columns, and every type (EFP included)', () => {
    setup()
    const headers = within(screen.getByRole('table', { name: 'Outputs' })).getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers).toEqual(['Name', 'Type', 'Destination', 'Used in', 'Status', 'Actions'])
    expect(within(rowOf('Venue feed')).getByText('EFP/SRT')).toBeTruthy()
    expect(within(rowOf('Website stream')).getByText('RTMP')).toBeTruthy()
    expect(within(rowOf('Website stream')).getByText(/YouTube · rtmp:\/\/a\.rtmp\.youtube\.com\/live2 · key set/)).toBeTruthy()
    expect(within(rowOf('Replay archive')).getByText('TAMS')).toBeTruthy()
  })

  it('gives the viewer address with a copy button for a listener output', () => {
    setup()
    expect(within(rowOf('Venue feed')).getByRole('button', { name: /Copy viewer address/ })).toBeTruthy()
    expect(within(rowOf('Partner feed')).queryByRole('button', { name: /Copy viewer address/ })).toBeNull()
  })

  it('Used in is right for an output in no, one and two productions', () => {
    setup({ productions: [production('p1', 'Morning Show', ['o-caller', 'o-rtmp']), production('p2', 'Evening News', ['o-caller'])] })
    expect(within(rowOf('Spare')).getByTestId('used-in').textContent).toBe('Not used')
    expect(within(rowOf('Website stream')).getByTestId('used-in').textContent).toBe('Morning Show')
    expect(within(rowOf('Partner feed')).getByTestId('used-in').textContent).toBe('Evening News and Morning Show')
  })

  it('says Running, Problem, Not running and Not used in plain words', () => {
    setup({
      productions: [
        production('p1', 'Evening News', ['o-caller', 'o-rtmp'], 'active', [outputError('o-caller', 'Cannot connect to the receiver')]),
        production('p2', 'Morning Show', ['o-listener'], 'inactive'),
        production('p3', 'Football', ['o-tams'], 'activating'),
      ],
    })
    expect(statusOf('Partner feed')).toBe('Problem')
    expect(statusOf('Website stream')).toBe('Running')
    expect(statusOf('Venue feed')).toBe('Not running')
    expect(statusOf('Replay archive')).toBe('Not running')
    expect(statusOf('Spare')).toBe('Not used')
  })

  it('reads a degraded output of a running production as a Problem even before its error text arrives', () => {
    setup({ outputs: [{ ...CALLER, status: 'degraded' }], productions: [production('p1', 'Evening News', ['o-caller'], 'active')] })
    expect(statusOf('Partner feed')).toBe('Problem')
  })
})

describe('Problem in the side panel', () => {
  it('opens the focused output read-only with its error from the control room link (?focus=, OL-115)', () => {
    setup({
      focusId: 'o-caller',
      productions: [production('p1', 'Evening News', ['o-caller'], 'active', [outputError('o-caller', 'Cannot connect to the receiver')])],
    })
    expect(rowOf('Partner feed').getAttribute('aria-current')).toBe('true')
    const panel = screen.getByRole('dialog', { name: 'Partner feed' })
    expect(within(panel).getByTestId('output-problem').textContent).toContain('Cannot connect to the receiver')
  })

  it('a live output with an error opens read-only and shows the error; Escape closes and gives focus back', async () => {
    setup({
      productions: [production('p1', 'Evening News', ['o-caller'], 'active', [
        outputError('o-caller', 'Cannot connect to the receiver'),
        outputError('o-caller', 'filesink: No space left on device', { mixerInput: 'video_in_2', sourceName: 'Cam 2', count: 3 }),
      ])],
    })
    // Locked while live, as in Classic: no Edit, but Details opens the panel.
    expect(within(rowOf('Partner feed')).queryByRole('button', { name: 'Edit Partner feed' })).toBeNull()
    const details = screen.getByRole('button', { name: 'Details of Partner feed' })
    fireEvent.click(details)
    const panel = screen.getByRole('dialog', { name: 'Partner feed' })
    const problem = within(panel).getByTestId('output-problem')
    expect(problem.textContent).toContain('Cannot connect to the receiver')
    expect(problem.textContent).toContain('Program')
    expect(problem.textContent).toContain('filesink: No space left on device')
    expect(problem.textContent).toContain('Cam 2 · 3 times')
    expect(within(panel).getByText(/Cannot edit output in an active production/)).toBeTruthy()
    // The table stays visible beside it.
    expect(screen.getByRole('table', { name: 'Outputs' })).toBeTruthy()
    expect(document.activeElement).toBe(within(panel).getAllByRole('button', { name: 'Close' })[0])
    fireEvent.keyDown(panel, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(details))
  })

  it('a TAMS output stays editable while live and shows its Problem at the top of the edit panel', () => {
    setup({ productions: [production('p1', 'Evening News', ['o-tams'], 'active', [outputError('o-tams', 'TAMS write failed', { outputType: 'tams' })])] })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Replay archive' }))
    const panel = screen.getByRole('dialog', { name: 'Edit Replay archive' })
    expect(within(panel).getByTestId('output-problem').textContent).toContain('TAMS write failed')
    expect(within(panel).getByText(/A production using this output is live/)).toBeTruthy()
  })

  it('a running output without a problem shows no problem box', () => {
    setup({ productions: [production('p1', 'Evening News', ['o-caller'], 'active')] })
    fireEvent.click(screen.getByRole('button', { name: 'Details of Partner feed' }))
    expect(screen.queryByTestId('output-problem')).toBeNull()
    expect(within(screen.getByRole('dialog')).getByText('Running')).toBeTruthy()
  })
})

describe('Delete', () => {
  it('names the productions that use the output, and Delete removes it', async () => {
    setup({ productions: [production('p1', 'Evening News', ['o-caller']), production('p2', 'Morning Show', ['o-caller'])] })
    fireEvent.click(screen.getByRole('button', { name: 'Delete Partner feed' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete Partner feed?' })
    expect(within(dialog).getByText('It is used in Evening News and Morning Show. Those productions will lose this output.')).toBeTruthy()
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(removeOutput).toHaveBeenCalledWith('o-caller'))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  it('keeps the question open with the reason when deleting fails', async () => {
    removeOutput.mockRejectedValueOnce(new Error('Output is assigned'))
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Delete Spare' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete Spare?' })
    expect(within(dialog).queryByText(/It is used in/)).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(await within(dialog).findByText('Output is assigned')).toBeTruthy()
  })

  it('is locked for an output in a running production, as in Classic', () => {
    setup({ productions: [production('p1', 'Evening News', ['o-caller'], 'active')] })
    expect((screen.getByRole('button', { name: 'Delete Partner feed' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('Editing in the side panel', () => {
  it('opens beside the list with the name focused and saves a rename with the same PATCH as Classic', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Edit Partner feed' }))
    const panel = screen.getByRole('dialog', { name: 'Edit Partner feed' })
    const name = within(panel).getByLabelText('Name') as HTMLInputElement
    expect(document.activeElement).toBe(name)
    expect(screen.getByRole('table', { name: 'Outputs' })).toBeTruthy()
    fireEvent.change(name, { target: { value: 'Partner feed 2' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }))
    // The caller URL is unchanged, so it is not sent again.
    await waitFor(() => expect(updateOutput).toHaveBeenCalledWith('o-caller', { name: 'Partner feed 2' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('never shows a stored passphrase, and a blank one keeps it (no URL sent)', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Edit Venue feed' }))
    const panel = screen.getByRole('dialog', { name: 'Edit Venue feed' })
    expect(panel.innerHTML).not.toContain('***')
    expect(within(panel).getByPlaceholderText('Set — leave blank to keep')).toBeTruthy()
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(updateOutput).toHaveBeenCalled())
    const body = updateOutput.mock.calls[0]![1]
    expect(body.name).toBe('Venue feed')
    expect(String(body.url ?? '')).not.toContain('***')
  })

  it('an RTMP stream key is write-only: not shown, and not sent unless a new one is typed', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Edit Website stream' }))
    const panel = screen.getByRole('dialog', { name: 'Edit Website stream' })
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(updateOutput).toHaveBeenCalledWith('o-rtmp', { name: 'Website stream', rtmp: { platform: 'youtube' } }))
  })

  it('Cancel closes the panel without saving', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Edit Spare' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Edit Spare' })).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(updateOutput).not.toHaveBeenCalled()
  })
})

describe('Below 768 px', () => {
  it('is read-only, and the error of a Problem is read in the row', () => {
    setup({ phone: true, productions: [production('p1', 'Evening News', ['o-caller'], 'active', [outputError('o-caller', 'Cannot connect to the receiver')])] })
    expect(screen.queryByRole('button', { name: 'New output' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^(Edit|Delete|Details) / })).toBeNull()
    expect(statusOf('Partner feed')).toBe('ProblemCannot connect to the receiver')
  })
})
