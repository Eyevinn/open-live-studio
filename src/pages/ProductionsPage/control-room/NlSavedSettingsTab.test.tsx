// @vitest-environment jsdom
/**
 * Saved settings in the new-look control room (OL-117d, open-live-studio#349):
 * the tab replaces Classic's Configs tab, and saved settings can be created,
 * edited and deleted there with the same requests and values as Classic.
 * Read-only below 768 px (ADR-001). Classic keeps its Configs tab.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { productionConfigsApi, type ProductionConfig } from '@/lib/api'
import { PRODUCTION_PROPERTIES } from '@/lib/production-schema'
import { useLookStore } from '@/store/look.store'
import { MemoryRouter } from 'react-router'
import { ProductionsPage } from '@/pages/ProductionsPage'
import { SAVED_SETTINGS_EMPTY } from './NlSavedSettingsTab'

let phone = false
vi.mock('@/hooks/usePhoneLayout', () => ({ useIsPhone: () => phone }))
// The productions list has its own tests (NlControlRoom.test.tsx, ProductionsPanel.*.test.tsx).
vi.mock('@/pages/SetupPage/ProductionsPanel', () => ({ ProductionsPanel: () => <p>Productions list</p> }))
vi.mock('@/pages/SetupPage/ConfigsPanel', () => ({ ConfigsPanel: () => <p>Classic configs content</p> }))

const TS = '2026-12-29T10:00:00.000Z'
const config = (id: string, name: string, values: ProductionConfig['values']): ProductionConfig => ({ _id: id, name, values, createdAt: TS, updatedAt: TS })
const HD_NEWS = config('cfg-hd', 'HD news', { pgm_resolution: '1920x1080', pgm_framerate: '25/1', num_aux_buses: '2', num_pips: '0', bitrate: 6000 })
const SPORT = config('cfg-sport', 'Sport 50 fps', { pgm_resolution: '1920x1080', pgm_framerate: '50/1', num_aux_buses: '4', num_pips: '1' })

function rowOf(name: string): HTMLElement {
  return screen.getByText(name, { selector: 'td span' }).closest('tr') as HTMLElement
}

function panel(): HTMLElement {
  return screen.getByTestId('nl-saved-settings-panel')
}

async function openSavedSettings() {
  render(<MemoryRouter><ProductionsPage /></MemoryRouter>)
  fireEvent.click(screen.getByRole('tab', { name: 'Saved settings' }))
  await screen.findByText('HD news', { selector: 'td span' })
}

beforeEach(() => {
  phone = false
  useLookStore.setState({ look: 'new' })
  vi.spyOn(productionConfigsApi, 'list').mockResolvedValue([SPORT, HD_NEWS])
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useLookStore.setState({ look: 'classic' })
})

describe('Saved settings in the control room (OL-117d)', () => {
  it('is a tab called Saved settings in place of Configs, listing each with a summary', async () => {
    await openSavedSettings()
    expect(screen.queryByRole('tab', { name: 'Configs' })).toBeNull()
    expect(screen.queryByText('Classic configs content')).toBeNull()
    const names = screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0]!.textContent)
    expect(names).toEqual(['HD news', 'Sport 50 fps'])
    expect(rowOf('HD news').textContent).toContain('1080p, 25 fps, 2 AUX')
    expect(rowOf('Sport 50 fps').textContent).toContain('1080p, 50 fps, 4 AUX, 1 PiP')
  })

  it('says when there are none', async () => {
    vi.mocked(productionConfigsApi.list).mockResolvedValue([])
    render(<MemoryRouter><ProductionsPage /></MemoryRouter>)
    fireEvent.click(screen.getByRole('tab', { name: 'Saved settings' }))
    expect(await screen.findByText(SAVED_SETTINGS_EMPTY)).toBeTruthy()
  })

  it('creates saved settings with every value Classic sends, starting from the defaults', async () => {
    const create = vi.spyOn(productionConfigsApi, 'create').mockImplementation(async (body) => config('cfg-new', body.name, body.values))
    await openSavedSettings()
    fireEvent.click(screen.getByRole('button', { name: 'New saved settings' }))
    const p = panel()
    const save = within(p).getByRole('button', { name: 'Save' }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    fireEvent.change(within(p).getByLabelText('Name'), { target: { value: '  Match 50  ' } })
    fireEvent.change(within(p).getAllByLabelText('Frame rate')[0]!, { target: { value: '50/1' } })
    fireEvent.click(save)
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    const body = create.mock.calls[0]![0]
    expect(body.name).toBe('Match 50')
    expect(Object.keys(body.values).sort()).toEqual(PRODUCTION_PROPERTIES.map((x) => x.id).sort())
    expect(body.values.pgm_framerate).toBe('50/1')
    expect(body.values.pgm_resolution).toBe('1280x720')
    await waitFor(() => expect(screen.queryByTestId('nl-saved-settings-panel')).toBeNull())
    expect(rowOf('Match 50').textContent).toContain('720p, 50 fps, 2 AUX')
  })

  it('edits saved settings: the name and a value change, the other saved values are kept', async () => {
    const update = vi.spyOn(productionConfigsApi, 'update').mockImplementation(async (id, body) => config(id, body.name!, body.values!))
    await openSavedSettings()
    fireEvent.click(within(rowOf('HD news')).getByRole('button', { name: 'Edit HD news' }))
    const p = panel()
    expect((within(p).getByLabelText('Name') as HTMLInputElement).value).toBe('HD news')
    fireEvent.change(within(p).getByLabelText('Name'), { target: { value: 'HD evening' } })
    fireEvent.change(within(p).getByLabelText('PiP slots'), { target: { value: '2' } })
    fireEvent.click(within(p).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
    expect(update.mock.calls[0]![0]).toBe('cfg-hd')
    expect(update.mock.calls[0]![1]).toEqual({ name: 'HD evening', values: { ...HD_NEWS.values, num_pips: '2' } })
    expect(await screen.findByText('HD evening', { selector: 'td span' })).toBeTruthy()
    expect(rowOf('HD evening').textContent).toContain('1080p, 25 fps, 2 AUX, 2 PiP')
  })

  it('shows why saving failed and keeps the panel open', async () => {
    vi.spyOn(productionConfigsApi, 'update').mockRejectedValue(new Error('Name already in use'))
    await openSavedSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Edit HD news' }))
    fireEvent.click(within(panel()).getByRole('button', { name: 'Save' }))
    expect(await within(panel()).findByText('Name already in use')).toBeTruthy()
  })

  it('deletes saved settings after a question where Cancel has focus', async () => {
    const remove = vi.spyOn(productionConfigsApi, 'remove').mockResolvedValue(undefined)
    await openSavedSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Delete Sport 50 fps' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete Sport 50 fps?' })
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(remove).toHaveBeenCalledWith('cfg-sport'))
    await waitFor(() => expect(screen.queryByText('Sport 50 fps', { selector: 'td span' })).toBeNull())
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('below 768 px is read-only: no New, Edit or Delete', async () => {
    phone = true
    await openSavedSettings()
    expect(screen.queryByRole('button', { name: 'New saved settings' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Edit / })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Delete / })).toBeNull()
  })

  it('Classic keeps its Configs tab', () => {
    useLookStore.setState({ look: 'classic' })
    render(<MemoryRouter><ProductionsPage /></MemoryRouter>)
    expect(screen.queryByRole('button', { name: 'Saved settings' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Configs' }))
    expect(screen.getByText('Classic configs content')).toBeTruthy()
  })
})
