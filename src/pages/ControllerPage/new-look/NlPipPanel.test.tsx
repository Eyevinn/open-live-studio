// @vitest-environment jsdom
/**
 * New-look PiP editor (OL-113, #316): Classic's functions through the shared
 * usePipEditor, settings beside the picture in a wide panel, the warning for a
 * PiP without a background, and zones that land in the same place on the
 * program whatever the panel size.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useProductionStore, type PipConfig } from '@/store/production.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useSourcesStore } from '@/store/sources.store'
import { PipPanel } from '../PipPanel'
import { NlPipPanel } from './NlPipPanel'

const initialProduction = useProductionStore.getState()

const zonePip = (): PipConfig => ({
  bg: null,
  zones: [{ rect: { x: 0, y: 0, w: 4 / 9, h: 4 / 9 }, capacity: null, sources: [0] }],
  transforms: {},
})

beforeEach(() => {
  vi.useFakeTimers()
  useProductionsStore.setState({
    productions: [{
      id: 'p1', name: 'Show', status: 'active',
      sources: [{ sourceId: 's1', mixerInput: 'video_in_0' }, { sourceId: 's2', mixerInput: 'video_in_1' }],
      graphicAssignments: [], outputAssignments: [],
      values: { pgm_resolution: '1920x1080' },
    } as unknown as Production],
  })
  useSourcesStore.setState({ sources: [{ id: 's1', name: 'Cam 1' }, { id: 's2', name: 'Cam 2' }] as never })
  useProductionStore.setState({ activeProductionId: 'p1', pips: [zonePip()] })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  useProductionStore.setState(initialProduction, true)
})

function renderPanel() {
  const onApply = vi.fn()
  const utils = render(<NlPipPanel onApply={onApply} onHide={() => {}} />)
  return { ...utils, onApply }
}

/** Drag zone 1 by a quarter of the canvas width inside a canvas `width` px wide. */
function dragQuarter(width: number) {
  const zone = screen.getByRole('button', { name: /^Zone 1\./ })
  const canvas = zone.parentElement!
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: width, bottom: width * 9 / 16, width, height: width * 9 / 16, toJSON: () => ({}) })
  fireEvent.mouseDown(zone, { clientX: 10, clientY: 10 })
  act(() => { window.dispatchEvent(new MouseEvent('mousemove', { clientX: 10 + width / 4, clientY: 10 })) })
  act(() => { window.dispatchEvent(new MouseEvent('mouseup')) })
  act(() => { vi.advanceTimersByTime(300) })
}

describe('NlPipPanel', () => {
  it('has help on both render paths, with and without PiP slots (#382)', () => {
    const { unmount } = renderPanel()
    expect(screen.getByRole('button', { name: 'About the PiP editor panel' })).toBeTruthy()
    unmount()
    useProductionStore.setState({ pips: [] })
    renderPanel()
    expect(screen.getByText('No PiP slots in this flow.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'About the PiP editor panel' })).toBeTruthy()
  })

  it('shows the settings beside the picture when the panel has room, stacked otherwise', () => {
    const { container } = renderPanel()
    fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }))
    expect(container.querySelector('section')?.className).toContain('@container')
    const beside = screen.getAllByTestId('pip-beside')
    // Zones and crop (zone 1 has a source): stacked by default, side by side from 640 px of panel.
    expect(beside).toHaveLength(2)
    for (const b of beside) expect(b.className).toMatch(/flex-col @\[640px\]:flex-row/)
    expect(screen.getByLabelText('Background')).toBeTruthy()
    expect(screen.getByLabelText('Crop and zoom source')).toBeTruthy()
    expect(screen.getByLabelText('Lock aspect')).toBeTruthy()
    expect(screen.getAllByLabelText('Snap to grid')).toHaveLength(2)
    expect(screen.getByLabelText('Border colour')).toBeTruthy()
  })

  it('puts a zone dragged in a small panel in the same place on the program as in a large one', () => {
    const small = renderPanel()
    fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }))
    dragQuarter(260)
    const fromSmall = small.onApply.mock.calls.at(-1)![1] as PipConfig
    small.unmount()

    const large = renderPanel()
    fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }))
    dragQuarter(1200)
    const fromLarge = large.onApply.mock.calls.at(-1)![1] as PipConfig

    expect(fromSmall.zones[0]!.rect).toEqual(fromLarge.zones[0]!.rect)
    expect(fromSmall.zones[0]!.rect!.x).toBeCloseTo(2 / 9) // a quarter, snapped to the 9-part grid
  })

  it('moves the selected zone with the arrow keys', () => {
    const { onApply } = renderPanel()
    fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }))
    const zone = screen.getByRole('button', { name: /^Zone 1\./ })
    fireEvent.focus(zone)
    fireEvent.keyDown(zone, { key: 'ArrowRight' })
    fireEvent.keyDown(zone, { key: 'ArrowDown' })
    act(() => { vi.advanceTimersByTime(300) })
    const rect = (onApply.mock.calls.at(-1)![1] as PipConfig).zones[0]!.rect!
    expect(rect.x).toBeCloseTo(1 / 9)
    expect(rect.y).toBeCloseTo(1 / 9)
  })

  it('warns about a PiP without a background, and the warning goes once a background is set', () => {
    renderPanel()
    expect(screen.getByRole('status').textContent).toMatch(/no background/i)
    fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }))
    fireEvent.change(screen.getByLabelText('Background'), { target: { value: '1' } })
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('adds a source to the zone and applies it with the same command as Classic', () => {
    const { onApply } = renderPanel()
    fireEvent.click(screen.getByRole('button', { name: 'CAM 2' }))
    act(() => { vi.advanceTimersByTime(300) })
    expect(onApply).toHaveBeenCalledWith(0, expect.objectContaining({ zones: [expect.objectContaining({ sources: [0, 1] })] }))
  })

  it('says when the flow has no PiP', () => {
    useProductionStore.setState({ pips: [] })
    renderPanel()
    expect(screen.getByText('No PiP slots in this flow.')).toBeTruthy()
  })
})

describe('Classic PipPanel after moving its logic to usePipEditor', () => {
  it('still edits, drags, warns and applies as before', () => {
    const onApply = vi.fn()
    const { container } = render(<PipPanel onApply={onApply} />)
    expect(screen.getByText('Edit')).toBeTruthy()
    fireEvent.click(screen.getByText('Edit'))
    expect(screen.getByText('⚠ NO BG — BLACK BEHIND')).toBeTruthy()
    expect(screen.getByText('Crop / Zoom')).toBeTruthy()

    const zoneLabel = screen.getByText('Z1: 1')
    const zone = zoneLabel.parentElement!
    const canvas = zone.parentElement!
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 540, bottom: 304, width: 540, height: 304, toJSON: () => ({}) })
    fireEvent.mouseDown(zone, { clientX: 0, clientY: 0 })
    act(() => { window.dispatchEvent(new MouseEvent('mousemove', { clientX: 135, clientY: 0 })) })
    act(() => { window.dispatchEvent(new MouseEvent('mouseup')) })
    act(() => { vi.advanceTimersByTime(300) })
    expect((onApply.mock.calls.at(-1)![1] as PipConfig).zones[0]!.rect!.x).toBeCloseTo(2 / 9)

    // Zone X in PGM pixels follows the drag.
    const xInput = container.querySelectorAll('input[inputmode="numeric"]')
    expect(Array.from(xInput).some((el) => (el as HTMLInputElement).value === String(Math.round(2 / 9 * 1920)))).toBe(true)
  })
})
