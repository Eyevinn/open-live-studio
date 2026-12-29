// @vitest-environment jsdom
/**
 * The left menu (OL-124a, open-live-studio#368): in the new look it shows the
 * page names, marks the current page by more than colour, works by keyboard,
 * is at most 76 px wide and has a dot-and-word connection status. Classic is
 * unchanged. Pop-out windows have no menu.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { statusApi, type ApiStatus } from '@/lib/api'
import { useLookStore } from '@/store/look.store'
import { NavBar } from './NavBar'
import { Shell } from './Shell'
import { NL_CONNECTION_LABEL } from '@/components/ui/ConnectionStatus'
import { TO_CONTROL_ROOM_LIST } from '@/lib/controlRoomList'

/** Never settles unless a test says otherwise, so no state update lands after teardown. */
function statusNeverSettles() {
  return vi.spyOn(statusApi, 'get').mockImplementation(() => new Promise<never>(() => {}))
}

function renderNav(path = '/productions') {
  const page = (name: string) => <><NavBar /><p>{name} page</p></>
  const router = createMemoryRouter([
    { path: '/productions', element: page('Productions') },
    { path: '/setup/*', element: page('Setup') },
  ], { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

beforeEach(() => {
  statusNeverSettles()
  useLookStore.setState({ look: 'classic' })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useLookStore.setState({ look: 'classic' })
})

describe('Classic menu', () => {
  it('renders as before: icons with labels in tooltips, orange mark, border line', () => {
    renderNav()
    const nav = screen.getByRole('navigation')
    expect(nav.className).toContain('w-[60px]')
    expect(nav.className).toContain('border-r')
    expect(screen.getByRole('link', { name: 'I/O' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Productions' })).toBeTruthy()
    expect(screen.queryByText('Control room')).toBeNull()
    expect(screen.queryByText('Inputs and outputs')).toBeNull()
    expect(nav.innerHTML).toContain('orange')
  })

  it('navigates as before, without the Control room list request', async () => {
    const router = renderNav('/setup')
    fireEvent.click(screen.getByRole('link', { name: 'Productions' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/productions'))
    expect(router.state.location.state).toBeNull()
  })
})

describe('New-look menu', () => {
  beforeEach(() => useLookStore.setState({ look: 'new' }))

  it('shows the names, with no orange and no border line', () => {
    renderNav()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const links = within(nav).getAllByRole('link')
    expect(links.map((l) => l.textContent)).toEqual(['Control room', 'Inputs and outputs'])
    expect(nav.innerHTML).not.toContain('orange')
    expect(nav.innerHTML).not.toContain('--color-accent')
    expect(nav.className).not.toMatch(/\bborder/)
    expect(nav.className).toContain('bg-[var(--nl-panel)]')
    // The mark stays purple.
    expect(within(nav).getByLabelText('Open Live').innerHTML).toContain('--nl-mark')
  })

  it('icons use currentColor', () => {
    renderNav()
    const icons = Array.from(screen.getByRole('navigation', { name: 'Main' }).querySelectorAll('a svg'))
    expect(icons).toHaveLength(2)
    for (const svg of icons) expect(svg.getAttribute('stroke')).toBe('currentColor')
  })

  it('is at most 76 px wide', () => {
    renderNav()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(nav.className).toContain('w-[76px]')
    expect(nav.className).toContain('max-w-[76px]')
    expect(nav.className).toContain('shrink-0')
  })

  it('marks the current page by more than colour, with aria-current', () => {
    renderNav('/setup/sources')
    const io = screen.getByRole('link', { name: 'Inputs and outputs' })
    const cr = screen.getByRole('link', { name: 'Control room' })
    expect(io.getAttribute('aria-current')).toBe('page')
    expect(io.className).toContain('bg-[var(--nl-accent-tint)]')
    expect(io.className).toContain('shadow-[inset_3px_0_0_var(--nl-accent)]')
    expect(cr.getAttribute('aria-current')).toBeNull()
    expect(cr.className).not.toContain('inset_3px')
  })

  it('can be used by keyboard and shows focus', async () => {
    const router = renderNav('/setup')
    for (const link of screen.getAllByRole('link')) {
      // Real links: in the Tab order and opened with Enter by the browser.
      expect(link.tagName).toBe('A')
      expect(link.getAttribute('href')).toBeTruthy()
      expect(link.getAttribute('tabindex')).toBeNull()
      expect(link.className).toContain('focus-visible:outline-[var(--nl-accent)]')
    }
    const cr = screen.getByRole('link', { name: 'Control room' })
    act(() => cr.focus())
    expect(document.activeElement).toBe(cr)
    fireEvent.click(cr)
    await waitFor(() => expect(router.state.location.pathname).toBe('/productions'))
  })

  it('Control room asks for the list of productions', async () => {
    const router = renderNav('/setup')
    fireEvent.click(screen.getByRole('link', { name: 'Control room' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/productions'))
    expect(router.state.location.state).toEqual(TO_CONTROL_ROOM_LIST)

    fireEvent.click(screen.getByRole('link', { name: 'Inputs and outputs' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/setup'))
    expect(router.state.location.state).toBeNull()
  })
})

describe('New-look connection status', () => {
  beforeEach(() => useLookStore.setState({ look: 'new' }))

  async function statusShows(reply: () => Promise<ApiStatus>, label: string) {
    vi.mocked(statusApi.get).mockImplementation(reply)
    renderNav()
    const status = await screen.findByLabelText(`Connection: ${label}`)
    expect(status.textContent).toBe(label)
    return status
  }

  it('says Checking until the first answer', () => {
    renderNav()
    expect(screen.getByLabelText(`Connection: ${NL_CONNECTION_LABEL.unknown}`).textContent).toBe('Checking')
  })

  it('says Connected when everything answers', async () => {
    const status = await statusShows(async () => ({ db: true, strom: true }), 'Connected')
    expect(status.innerHTML).toContain('--nl-next')
    expect(status.innerHTML).not.toContain('emerald')
  })

  it('says Problem when Strom or the database is down', async () => {
    await statusShows(async () => ({ db: true, strom: false }), 'Problem')
  })

  it('says Not connected when Open Live does not answer', async () => {
    await statusShows(async () => { throw new Error('down') }, 'Not connected')
  })

  it('shows the details on keyboard focus and hover', async () => {
    const status = await statusShows(async () => ({ db: false, strom: true }), 'Problem')
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(status.getAttribute('role')).toBe('status')
    expect(status.getAttribute('aria-describedby')).toBeNull()
    act(() => status.focus())
    const details = screen.getByRole('tooltip')
    expect(status.getAttribute('aria-describedby')).toBe(details.id)
    expect(within(details).getByText('Open Live')).toBeTruthy()
    expect(within(details).getByText('Strom')).toBeTruthy()
    expect(within(details).getByText('Database').nextElementSibling?.textContent).toBe('Down')
    act(() => status.blur())
    expect(screen.queryByRole('tooltip')).toBeNull()
    fireEvent.mouseEnter(status)
    expect(screen.getByRole('tooltip')).toBeTruthy()
  })

  it('polls as Classic does: once on mount, then at most every 5 s on hover', async () => {
    const status = await statusShows(async () => ({ db: true, strom: true }), 'Connected')
    expect(statusApi.get).toHaveBeenCalledTimes(1)
    fireEvent.mouseEnter(status)
    expect(statusApi.get).toHaveBeenCalledTimes(1)
  })
})

describe('Pop-out windows', () => {
  it('have no menu: /pane is outside Shell, which renders the menu', async () => {
    const { router } = await import('@/app')
    const pane = router.routes.find((r) => r.path === '/pane/:pane')
    const root = router.routes.find((r) => r.path === '/')
    expect(pane).toBeTruthy()
    expect(pane!.children).toBeUndefined()
    expect((pane!.element as { type: unknown }).type).not.toBe(Shell)
    expect((root!.element as { type: unknown }).type).toBe(Shell)
    expect(root!.children!.map((r) => r.path ?? 'index')).toEqual(['index', 'productions', 'setup/*', 'studio'])
  })
})
