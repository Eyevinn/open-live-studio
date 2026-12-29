// @vitest-environment jsdom
/**
 * Outputs tab, output health badge (studio#296, open-live#701 spec §7): the
 * StatusBadge shows on every non-TAMS output with a `status`, not only RTMP, so
 * DEGRADED appears on SRT, WHEP and recording outputs too, with the failed
 * part's error text as its tooltip. A TAMS output never shows one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { outputsApi, serverInfoApi, storageConnectionsApi, type ApiOutput, type OutputError } from '@/lib/api'
import { useOutputsStore } from '@/store/outputs.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { OutputsPanel } from './OutputsPanel'

const TS = '2026-12-17T14:00:00.000Z'
const SRT: ApiOutput = { id: 'out-srt', name: 'Venue SRT', outputType: 'mpegtssrt', url: 'srt://0.0.0.0:9000?mode=listener', status: 'degraded', createdAt: TS, updatedAt: TS }
const WHEP: ApiOutput = { id: 'out-whep', name: 'Web player', outputType: 'whep', status: 'healthy', createdAt: TS, updatedAt: TS }
const REC: ApiOutput = { id: 'out-rec', name: 'Archive', outputType: 'recording', status: 'degraded', createdAt: TS, updatedAt: TS }
const TAMS: ApiOutput = { id: 'out-tams', name: 'Replay', outputType: 'tams', connectionId: 'stconn-tams', status: 'degraded', createdAt: TS, updatedAt: TS }
const IDLE: ApiOutput = { id: 'out-idle', name: 'Spare', outputType: 'efpsrt', createdAt: TS, updatedAt: TS }

const REC_ERROR: OutputError = {
  outputId: 'out-rec', outputType: 'recording', outputName: 'Archive',
  mixerInput: 'video_in_2', sourceId: 'src-2', sourceName: 'Cam 2',
  state: 'error', firstAt: '2026-12-17T14:32:05.120Z', lastAt: '2026-12-17T14:32:05.120Z', count: 1,
  error: 'filesink: No space left on device',
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.spyOn(outputsApi, 'list').mockResolvedValue([SRT, WHEP, REC, TAMS, IDLE])
  vi.spyOn(storageConnectionsApi, 'list').mockResolvedValue([])
  vi.spyOn(serverInfoApi, 'get').mockResolvedValue(null as never)
  useOutputsStore.setState({ outputs: [], isLoading: false, lastFetchedAt: Date.now() })
  useProductionsStore.setState({
    productions: [{
      id: 'prod-1', name: 'Show', status: 'active', sources: [], graphicAssignments: [],
      outputAssignments: [{ outputId: 'out-srt' }, { outputId: 'out-whep' }, { outputId: 'out-rec' }, { outputId: 'out-tams' }],
      outputErrors: [REC_ERROR],
    } as Production],
  })
})

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

function rowOf(name: string): HTMLElement {
  return screen.getByText(name).closest('div.flex.items-center.gap-2') as HTMLElement
}

describe('Outputs tab — status badge', () => {
  it('shows the badge on SRT, WHEP and recording outputs, not only RTMP', async () => {
    render(<OutputsPanel />)
    await screen.findByText('Venue SRT')
    expect(rowOf('Venue SRT').textContent).toContain('DEGRADED')
    expect(rowOf('Web player').textContent).toContain('HEALTHY')
    expect(rowOf('Archive').textContent).toContain('DEGRADED')
  })

  it('never shows it on a TAMS output, or on an output without a status', async () => {
    render(<OutputsPanel />)
    await screen.findByText('Replay')
    expect(rowOf('Replay').textContent).not.toMatch(/DEGRADED|HEALTHY|DOWN|UNKNOWN/)
    expect(rowOf('Spare').textContent).not.toMatch(/DEGRADED|HEALTHY|DOWN|UNKNOWN/)
  })

  it("puts the failed part's error text on the DEGRADED badge as a tooltip", async () => {
    render(<OutputsPanel />)
    await screen.findByText('Archive')
    const badge = rowOf('Archive').querySelector('[title]')
    expect(badge?.getAttribute('title')).toBe('filesink: No space left on device')
    expect(badge?.textContent).toBe('DEGRADED')
    // No entry for the SRT output in this production: no tooltip.
    expect(rowOf('Venue SRT').querySelector('[title]')).toBeNull()
  })

  it('shows the focused output and its error from the control room link (?focus=, OL-115)', async () => {
    render(<OutputsPanel focusId="out-rec" />)
    await screen.findByText('Archive')
    const row = document.getElementById('output-row-out-rec')!
    expect(row.getAttribute('aria-current')).toBe('true')
    expect(screen.getByRole('alert').textContent).toBe('Problem: filesink: No space left on device')
    expect(document.getElementById('output-row-out-srt')!.getAttribute('aria-current')).toBeNull()
  })

  it('shows no problem box without a focus', async () => {
    render(<OutputsPanel />)
    await screen.findByText('Archive')
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
