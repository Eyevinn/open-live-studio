// @vitest-environment jsdom
/**
 * The control room header and tabs in the new look (OL-124b,
 * open-live-studio#369): the same header and tabs as Inputs and outputs, the
 * look toggle stays in the header, tab changes still ask first when a page
 * below has unsaved changes, and Classic keeps its header and tabs.
 */
import { useContext, useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { productionConfigsApi } from '@/lib/api'
import { useLookStore } from '@/store/look.store'
import { MemoryRouter } from 'react-router'
import { useProductionStore } from '@/store/production.store'
import { InPageLeaveContext, type InPageLeaveRequest } from '@/pages/SetupPage/new-look/UnsavedChanges'
import { ProductionsPage } from '.'

vi.mock('@/hooks/usePhoneLayout', () => ({ useIsPhone: () => false }))
vi.mock('@/components/look/LookToggle', () => ({ LookToggle: () => <button type="button">Look toggle</button>, WhatWasMissingBar: () => null }))
vi.mock('@/pages/SetupPage/ConfigsPanel', () => ({ ConfigsPanel: () => <p>Classic configs content</p> }))

// A stand-in for the productions list that can hold unsaved changes.
let leaveRequest: InPageLeaveRequest | null = null
vi.mock('@/pages/SetupPage/ProductionsPanel', () => ({
  ProductionsPanel: function ProductionsPanel() {
    const register = useContext(InPageLeaveContext)
    useEffect(() => (leaveRequest && register ? register(leaveRequest) : undefined), [register])
    return <p>Productions list</p>
  },
}))

beforeEach(() => {
  leaveRequest = null
  useLookStore.setState({ look: 'new' })
  vi.spyOn(productionConfigsApi, 'list').mockResolvedValue([])
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useLookStore.setState({ look: 'classic' })
  useProductionStore.setState({ deactivatedExternally: false, deactivationReason: null })
})

const tab = (name: string) => screen.getByRole('tab', { name })

describe('Control room header and tabs in the new look (OL-124b)', () => {
  it('has a sentence-case title, a subtitle, the look toggle and two tabs', () => {
    render(<MemoryRouter><ProductionsPage /></MemoryRouter>)
    const header = screen.getByRole('banner')
    expect(within(header).getByRole('heading', { level: 1 }).textContent).toBe('Control room')
    expect(within(header).getByText('What is running comes first')).toBeTruthy()
    expect(within(header).getByRole('button', { name: 'Look toggle' })).toBeTruthy()
    expect(screen.getByRole('tablist', { name: 'Control room' })).toBeTruthy()
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Productions', 'Saved settings'])
    expect(tab('Productions').getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tabpanel', { name: 'Productions' }).textContent).toBe('Productions list')
  })

  it('has no uppercase, mono font, white lines or orange', () => {
    const { container } = render(<MemoryRouter><ProductionsPage /></MemoryRouter>)
    const chrome = [screen.getByRole('banner'), screen.getByRole('tablist'), ...screen.getAllByRole('tab')]
    for (const el of chrome) {
      const classes = [el, ...el.querySelectorAll('*')].map((e) => e.getAttribute('class') ?? '').join(' ')
      expect(classes).not.toMatch(/uppercase|font-mono|border-white|orange|--color-accent/)
    }
    expect(container.firstElementChild!.className).toContain('nl-surface')
  })

  it('works with the arrow, Home and End keys', () => {
    render(<MemoryRouter><ProductionsPage /></MemoryRouter>)
    fireEvent.keyDown(tab('Productions'), { key: 'ArrowRight' })
    expect(tab('Saved settings').getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(tab('Saved settings'))
    expect(tab('Productions').tabIndex).toBe(-1)
    fireEvent.keyDown(tab('Saved settings'), { key: 'ArrowRight' })
    expect(document.activeElement).toBe(tab('Productions'))
    fireEvent.keyDown(tab('Productions'), { key: 'End' })
    expect(document.activeElement).toBe(tab('Saved settings'))
    fireEvent.keyDown(tab('Saved settings'), { key: 'Home' })
    expect(document.activeElement).toBe(tab('Productions'))
    expect(screen.getByText('Productions list')).toBeTruthy()
  })

  it('asks first when the page below has unsaved changes', () => {
    let proceed: (() => void) | null = null
    leaveRequest = (p) => { proceed = p }
    render(<MemoryRouter><ProductionsPage /></MemoryRouter>)
    fireEvent.click(tab('Saved settings'))
    expect(proceed).not.toBeNull()
    expect(tab('Productions').getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(tab('Productions'), { key: 'ArrowRight' })
    expect(tab('Productions').getAttribute('aria-selected')).toBe('true')
    // "Leave without saving" or "Save and leave" lets the switch go ahead.
    act(() => proceed!())
    expect(tab('Saved settings').getAttribute('aria-selected')).toBe('true')
  })
})

describe('Classic control room header (OL-124b)', () => {
  it('keeps its PageHeader and plain tab buttons', () => {
    useLookStore.setState({ look: 'classic' })
    const { container } = render(<MemoryRouter><ProductionsPage /></MemoryRouter>)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Productions')
    expect(screen.getByText('Manage productions and configurations')).toBeTruthy()
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.getByRole('button', { name: 'Configs' }).className).toContain('hover:text-orange-500')
    expect(container.firstElementChild!.className).not.toContain('nl-surface')
  })
})

// OL-124c (open-live-studio#370)
describe('Production deactivated notice by look (OL-124c)', () => {
  it('is a new-look dialog in the new look: OK has focus, Escape closes it', () => {
    useProductionStore.setState({ deactivatedExternally: true, deactivationReason: 'idle' })
    render(<MemoryRouter><ProductionsPage /></MemoryRouter>)
    const dialog = screen.getByRole('alertdialog', { name: 'Production went idle' })
    expect(dialog.className).toContain('bg-[var(--nl-popover)]')
    expect(dialog.textContent).toContain('automatically deactivated after being idle')
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'OK' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(useProductionStore.getState().deactivatedExternally).toBe(false)
  })

  it('keeps the Classic dialog in Classic', () => {
    useLookStore.setState({ look: 'classic' })
    useProductionStore.setState({ deactivatedExternally: true, deactivationReason: null })
    render(<MemoryRouter><ProductionsPage /></MemoryRouter>)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByText('Production deactivated')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'OK' }))
    expect(useProductionStore.getState().deactivatedExternally).toBe(false)
  })
})
