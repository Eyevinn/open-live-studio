// @vitest-environment jsdom
/**
 * Save configuration / Save to file dialogs (studio#265, OL-79a). The export
 * endpoints are stubbed with their documented answers (open-live#640).
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApiError, configFileApi } from '@/lib/api'
import type { ConfigFile } from '@/lib/configFile'
import { SaveIoConfigDialog, SaveProductionDialog } from './SaveConfigDialog'

const FILE: ConfigFile = {
  format: 'open-live-config', schemaVersion: 1, kind: 'io', exportedAt: '2026-11-29T09:05:00.000Z',
  openLiveVersion: '1.2.3', sections: ['sources'], sources: [],
}

let exportIo: MockInstance<typeof configFileApi.exportIo>
let exportProduction: MockInstance<typeof configFileApi.exportProduction>

beforeEach(() => {
  exportIo = vi.spyOn(configFileApi, 'exportIo')
  exportProduction = vi.spyOn(configFileApi, 'exportProduction')
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker
})

describe('SaveIoConfigDialog', () => {
  it('ticks every section by default and asks for all of them', async () => {
    exportIo.mockResolvedValueOnce(FILE)
    const onClose = vi.fn()
    render(<SaveIoConfigDialog onClose={onClose} />)
    for (const label of ['Sources', 'Gateways', 'Storage', 'Intercom', 'Graphics', 'Outputs', 'Recordings']) {
      expect((screen.getByRole('checkbox', { name: label }) as HTMLInputElement).checked).toBe(true)
    }
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(exportIo).toHaveBeenCalledWith('sections=sources,gateways,storage,intercom,graphics,outputs,recordings')
  })

  it('has no TAMS section: storage and outputs carry the TAMS items (OL-83 §8.6)', async () => {
    exportIo.mockResolvedValueOnce(FILE)
    render(<SaveIoConfigDialog onClose={vi.fn()} />)
    expect(screen.getAllByRole('checkbox')).toHaveLength(7)
    expect(screen.queryByRole('checkbox', { name: /TAMS|Replay/i })).toBeNull()
    expect(screen.getByText(/TAMS gateways are saved with Storage and TAMS outputs with Outputs\. A production's feed choice is saved with the production\./)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(exportIo).toHaveBeenCalled())
    expect(exportIo.mock.calls[0]![0]).not.toMatch(/tams/)
  })

  it('leaves unticked sections out of the request', async () => {
    exportIo.mockResolvedValueOnce(FILE)
    render(<SaveIoConfigDialog onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Gateways' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Recordings' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(exportIo).toHaveBeenCalledWith('sections=sources,storage,intercom,graphics,outputs'))
  })

  it('cannot save with no section ticked', () => {
    render(<SaveIoConfigDialog onClose={vi.fn()} />)
    for (const box of screen.getAllByRole('checkbox')) fireEvent.click(box)
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('says the file downloads when the browser has no save picker', () => {
    render(<SaveIoConfigDialog onClose={vi.fn()} />)
    expect(screen.getByText(/download the file to its downloads folder/)).toBeTruthy()
  })

  it('says the browser asks where to save when it has the picker, and writes the response unchanged', async () => {
    const write = vi.fn((_data: string) => Promise.resolve())
    const picker = vi.fn(() => Promise.resolve({ createWritable: () => Promise.resolve({ write, close: () => Promise.resolve() }) }))
    ;(window as { showSaveFilePicker?: unknown }).showSaveFilePicker = picker
    exportIo.mockResolvedValueOnce(FILE)
    render(<SaveIoConfigDialog onClose={vi.fn()} />)
    expect(screen.getByText(/ask where to save the file/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(write).toHaveBeenCalled())
    expect(picker).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: expect.stringMatching(/-io-\d{4}-\d{2}-\d{2}\.openlive\.json$/) }))
    expect(JSON.parse(write.mock.calls[0]![0])).toEqual(FILE)
  })

  it('shows a 400 (bad section list) inline and stays open', async () => {
    exportIo.mockRejectedValueOnce(new ApiError('Unknown section(s): foo', 400))
    const onClose = vi.fn()
    render(<SaveIoConfigDialog onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect((await screen.findByRole('alert')).textContent).toBe('The server refused the section list: Unknown section(s): foo')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('shows a 503 (DB read failed) inline', async () => {
    exportIo.mockRejectedValueOnce(new ApiError('Database unavailable', 503))
    render(<SaveIoConfigDialog onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/database \(503\)/)
  })
})

describe('SaveProductionDialog', () => {
  it('exports the production and names the file after it', async () => {
    exportProduction.mockResolvedValueOnce({ ...FILE, kind: 'production' })
    const onClose = vi.fn()
    render(<SaveProductionDialog production={{ id: 'prod-1', name: 'Friday Match' }} onClose={onClose} />)
    expect(screen.getByText(/^Friday Match-\d{4}-\d{2}-\d{2}\.openlive\.json$/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(exportProduction).toHaveBeenCalledWith('prod-1')
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled()
  })

  it('shows a 404 (production not found) inline', async () => {
    exportProduction.mockRejectedValueOnce(new ApiError('Production not found', 404))
    render(<SaveProductionDialog production={{ id: 'gone', name: 'Old' }} onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/^Production not found/)
  })
})
