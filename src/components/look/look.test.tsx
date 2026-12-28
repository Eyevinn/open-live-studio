// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { LOOK_ATTRIBUTE, LOOK_STORAGE_KEY } from '@/lib/look'
import { useLookStore } from '@/store/look.store'
import { NavBar } from '@/components/layout/NavBar'
import { PageHeader } from '@/components/layout/PageHeader'
import { ByLook } from './ByLook'
import { LookToggle } from './LookToggle'

// NavBar renders ConnectionStatus, which fetches /status on mount. A real fetch can settle after the
// test environment is torn down and call setState with no window, so the status request never settles here.
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, statusApi: { ...actual.statusApi, get: vi.fn(() => new Promise<never>(() => {})) } }
})

function reset() {
  localStorage.clear()
  document.documentElement.removeAttribute(LOOK_ATTRIBUTE)
  useLookStore.setState({ look: 'classic' })
}

beforeEach(reset)
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  reset()
})

describe('LookToggle', () => {
  it('is hidden by default until OL-118 (#321)', () => {
    const { container } = render(<LookToggle />)
    expect(container.innerHTML).toBe('')
  })

  it('is not shown in the top bar', () => {
    render(<PageHeader title="Productions" />)
    expect(screen.queryByRole('button', { name: /new look|classic/i })).toBeNull()
  })

  it('switches both ways, remembers the choice and sends nothing', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    render(<LookToggle visible />)

    fireEvent.click(screen.getByRole('button', { name: 'Try the new look' }))
    expect(useLookStore.getState().look).toBe('new')
    expect(document.documentElement.getAttribute(LOOK_ATTRIBUTE)).toBe('new')
    expect(localStorage.getItem(LOOK_STORAGE_KEY)).toBe('new')

    fireEvent.click(screen.getByRole('button', { name: 'Back to Classic' }))
    expect(useLookStore.getState().look).toBe('classic')
    expect(document.documentElement.hasAttribute(LOOK_ATTRIBUTE)).toBe(false)
    expect(localStorage.getItem(LOOK_STORAGE_KEY)).toBe('classic')

    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('ByLook', () => {
  it('shows the Classic version in Classic', () => {
    render(<ByLook classic={<p>classic screen</p>} newLook={<p>new screen</p>} />)
    expect(screen.getByText('classic screen')).toBeTruthy()
    expect(screen.queryByText('new screen')).toBeNull()
  })

  it('shows the new version in the new look', () => {
    useLookStore.setState({ look: 'new' })
    render(<ByLook classic={<p>classic screen</p>} newLook={<p>new screen</p>} />)
    expect(screen.getByText('new screen')).toBeTruthy()
  })

  it('shows the Classic version, working, in the new look when there is no new version', () => {
    useLookStore.setState({ look: 'new' })
    const onClick = vi.fn()
    render(<ByLook classic={<button onClick={onClick}>Classic action</button>} />)
    fireEvent.click(screen.getByRole('button', { name: 'Classic action' }))
    expect(onClick).toHaveBeenCalledOnce()
  })

  it('follows a switch without remounting the Classic screen', () => {
    render(<ByLook classic={<p>classic screen</p>} newLook={<p>new screen</p>} />)
    act(() => useLookStore.getState().setLook('new'))
    expect(screen.getByText('new screen')).toBeTruthy()
    act(() => useLookStore.getState().setLook('classic'))
    expect(screen.getByText('classic screen')).toBeTruthy()
  })
})

describe('Open Live mark', () => {
  function markClasses(): string[] {
    const logo = screen.getByLabelText('Open Live')
    return Array.from(logo.querySelectorAll('div, span')).map((el) => el.className)
  }

  it('stays orange in Classic', () => {
    render(<MemoryRouter><NavBar /></MemoryRouter>)
    const classes = markClasses().join(' ')
    expect(classes).toContain('bg-orange-500')
    expect(classes).toContain('text-orange-500')
    expect(classes).not.toContain('--nl-mark')
  })

  it('is purple in the new look', () => {
    useLookStore.setState({ look: 'new' })
    render(<MemoryRouter><NavBar /></MemoryRouter>)
    const classes = markClasses().join(' ')
    expect(classes).toContain('bg-[var(--nl-mark)]')
    expect(classes).toContain('text-[var(--nl-mark)]')
    expect(classes).not.toContain('orange')
  })
})
