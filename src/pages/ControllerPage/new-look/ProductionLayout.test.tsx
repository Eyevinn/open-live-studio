// @vitest-environment jsdom
/**
 * The new-look production screen (OL-108a, #325), rendered as the real
 * ControllerPage: resizable panels on desktop only, Lock layout and Reset,
 * saving per browser under a key separate from Classic's, and Classic, tablet
 * and phone unchanged.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { DEFAULT_SIZES, NEW_LOOK_LAYOUT_KEY, type AreaKey } from '@/lib/panel-layout'
import { useLookStore } from '@/store/look.store'
import { useProductionsStore } from '@/store/productions.store'
import { useSourcesStore } from '@/store/sources.store'
import { useGraphicsStore } from '@/store/graphics.store'
import { useOutputsStore } from '@/store/outputs.store'
import { ControllerPage } from '../index'

vi.mock('@/hooks/useWebRTC', () => ({ useWebRTC: vi.fn() }))
vi.mock('@/hooks/useControllerWs', () => ({ useControllerWs: () => vi.fn() }))
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, audioApi: { ...actual.audioApi, discoverElements: vi.fn(() => new Promise<never>(() => {})) } }
})

const CLASSIC_PANELS_KEY = 'ol-studio-panels'

/** Viewport width for the stubbed matchMedia (phone < 768, tablet 768–1024). */
let viewportWidth = 1920
let px: Partial<Record<AreaKey, number>> = {}

function matches(query: string): boolean {
  const max = /max-width:\s*([\d.]+)px/.exec(query)
  const min = /min-width:\s*([\d.]+)px/.exec(query)
  return (!max || viewportWidth <= Number(max[1])) && (!min || viewportWidth >= Number(min[1]))
}

beforeEach(() => {
  localStorage.clear()
  viewportWidth = 1920
  px = { videoRow: 600, bottomRow: 400, multiviewer: 900, pgm: 900, controller: 900, audio: 900 }
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: matches(query), media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  // No real network (TimerBar's server-time ping), so nothing is still pending when the jsdom environment is torn down.
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(null, { status: 204 }))))
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const size = px[this.dataset.area as AreaKey] ?? 0
    return { x: 0, y: 0, top: 0, left: 0, bottom: size, right: size, width: size, height: size, toJSON: () => ({}) }
  })
  const noop = () => Promise.resolve()
  useProductionsStore.setState({ productions: [], fetchAll: noop })
  useSourcesStore.setState({ sources: [], fetchAll: noop })
  useGraphicsStore.setState({ fetchAll: noop })
  useOutputsStore.setState({ outputs: [], fetchAll: noop })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  useLookStore.setState({ look: 'classic' })
  localStorage.clear()
})

function renderPage(look: 'classic' | 'new') {
  useLookStore.setState({ look })
  return render(<MemoryRouter><ControllerPage /></MemoryRouter>)
}

function savedLayout(): { sizes: Record<string, number>; locked: boolean; panels: Record<string, boolean> } {
  return JSON.parse(localStorage.getItem(NEW_LOOK_LAYOUT_KEY) ?? 'null') as { sizes: Record<string, number>; locked: boolean; panels: Record<string, boolean> }
}

const flexOf = (container: HTMLElement, area: AreaKey) => container.querySelector<HTMLElement>(`[data-area="${area}"]`)?.style.flex

describe('new-look production screen', () => {
  it('Classic is unchanged: no dividers, no layout controls, nothing saved under the new key', () => {
    renderPage('classic')
    expect(screen.queryAllByRole('separator')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Lock layout' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull()
    expect(localStorage.getItem(NEW_LOOK_LAYOUT_KEY)).toBeNull()
  })

  it('on desktop shows dividers between the rows, multiviewer and PGM, and the bottom panels', () => {
    renderPage('new')
    expect(screen.getByRole('separator', { name: 'Resize video row and bottom row' })).toBeTruthy()
    expect(screen.getByRole('separator', { name: 'Resize Multiviewer and PGM' })).toBeTruthy()
    expect(screen.getByRole('separator', { name: 'Resize Controller and Audio' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Lock layout' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reset' })).toBeTruthy()
  })

  it('saves sizes, lock and visible panels, and restores them after a reload', () => {
    const first = renderPage('new')
    fireEvent.keyDown(screen.getByRole('separator', { name: 'Resize Multiviewer and PGM' }), { key: 'ArrowRight', shiftKey: true })
    expect(flexOf(first.container, 'multiviewer')).toBe('950 1 0px')
    fireEvent.click(screen.getByRole('button', { name: 'Lock layout' }))
    expect(savedLayout()).toMatchObject({ locked: true, sizes: { multiviewer: 950, pgm: 850 } })
    first.unmount()

    const second = renderPage('new')
    expect(flexOf(second.container, 'multiviewer')).toBe('950 1 0px')
    expect(flexOf(second.container, 'pgm')).toBe('850 1 0px')
    expect(screen.getByRole('button', { name: 'Layout locked' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('with Lock on, no divider moves; unlocking makes them work again', () => {
    const { container } = renderPage('new')
    fireEvent.click(screen.getByRole('button', { name: 'Lock layout' }))
    for (const divider of screen.getAllByRole('separator')) {
      expect(divider.getAttribute('aria-disabled')).toBe('true')
      fireEvent.keyDown(divider, { key: 'ArrowRight' })
      fireEvent.keyDown(divider, { key: 'ArrowDown' })
      fireEvent.doubleClick(divider)
      fireEvent.pointerDown(divider, { button: 0, pointerId: 1, clientX: 0, clientY: 0 })
      fireEvent.pointerMove(divider, { pointerId: 1, clientX: 100, clientY: 100 })
      fireEvent.pointerUp(divider, { pointerId: 1, clientX: 100, clientY: 100 })
    }
    expect(savedLayout().sizes).toEqual(DEFAULT_SIZES)
    expect(flexOf(container, 'videoRow')).toBe(`${DEFAULT_SIZES.videoRow} 1 0px`)

    fireEvent.click(screen.getByRole('button', { name: 'Layout locked' }))
    fireEvent.keyDown(screen.getByRole('separator', { name: 'Resize video row and bottom row' }), { key: 'ArrowDown' })
    expect(savedLayout().sizes.videoRow).toBe(610)
  })

  it('Reset puts every size back to the default and keeps the panels', () => {
    const { container } = renderPage('new')
    fireEvent.keyDown(screen.getByRole('separator', { name: 'Resize Controller and Audio' }), { key: 'ArrowLeft' })
    expect(flexOf(container, 'controller')).toBe('890 1 0px')
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
    expect(flexOf(container, 'controller')).toBe(`${DEFAULT_SIZES.controller} 1 0px`)
    expect(savedLayout().sizes).toEqual(DEFAULT_SIZES)
  })

  it('a double-click on a divider resets that divider only', () => {
    const { container } = renderPage('new')
    fireEvent.keyDown(screen.getByRole('separator', { name: 'Resize Multiviewer and PGM' }), { key: 'ArrowRight' })
    fireEvent.keyDown(screen.getByRole('separator', { name: 'Resize Controller and Audio' }), { key: 'ArrowRight' })
    fireEvent.doubleClick(screen.getByRole('separator', { name: 'Resize Multiviewer and PGM' }))
    expect(flexOf(container, 'multiviewer')).toBe('900 1 0px')
    expect(flexOf(container, 'controller')).toBe('910 1 0px')
  })

  it('hiding a panel in the new look is saved under the new key only, never in Classic\'s', () => {
    localStorage.setItem(CLASSIC_PANELS_KEY, JSON.stringify({ multiviewer: true, controller: true, audio: true, pgm: true }))
    const { container } = renderPage('new')
    fireEvent.click(screen.getByRole('button', { name: 'Hide the program' }))
    expect(container.querySelector('[data-area="pgm"]')).toBeNull()
    expect(screen.queryByRole('separator', { name: 'Resize Multiviewer and PGM' })).toBeNull()
    expect(savedLayout().panels.pgm).toBe(false)
    expect(JSON.parse(localStorage.getItem(CLASSIC_PANELS_KEY) ?? '{}')).toMatchObject({ pgm: true })
  })

  it('on a tablet the panels stack as today, without dividers', () => {
    viewportWidth = 900
    renderPage('new')
    expect(screen.queryAllByRole('separator')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Lock layout' })).toBeNull()
  })

  it('at 375 px shows the read-only phone view, with nothing to change', () => {
    viewportWidth = 375
    renderPage('new')
    expect(screen.queryAllByRole('separator')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Lock layout' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Hide/ })).toBeNull()
  })
})
