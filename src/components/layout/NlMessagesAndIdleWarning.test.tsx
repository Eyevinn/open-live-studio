// @vitest-environment jsdom
/**
 * OL-137 part 3 (#405): the messages (toasts) and the cross-page idle warning
 * in the new look. In the new look: no orange, no red, no monospace font, no
 * capital-letter labels; errors use the warning colour with an icon and a
 * text that says it is an error. In both looks: the messages are where they
 * were, last as long as before, can be closed and reconnected, and the
 * "Open mixer" link goes to the mixer. Classic is checked to render as before.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { useLookStore } from '@/store/look.store'
import { useToastStore } from '@/store/toast.store'
import { useProductionStore } from '@/store/production.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { ToastContainer } from '@/components/ui/ToastContainer'
import { GlobalIdleBanner } from './GlobalIdleBanner'

vi.mock('@/hooks/useControllerWs', () => ({ hasControllerConnection: () => false }))

type Look = 'classic' | 'new'
const LOOKS: Look[] = ['classic', 'new']

/** Classic-only styling that must not show up in the new look. */
const CLASSIC_STYLE = /(^|\s)(uppercase|font-mono)(\s|$)|(orange|amber|red)-\d{2,3}|--color-/

function allClassNames(root: Element): string {
  return [root, ...Array.from(root.querySelectorAll('*'))]
    .map((el) => el.getAttribute('class') ?? '')
    .join(' ')
}

function setLook(look: Look) {
  useLookStore.setState({ look, askingWhatWasMissing: false })
}

beforeEach(() => {
  useToastStore.setState({ toasts: [] })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  setLook('classic')
  useToastStore.setState({ toasts: [] })
})

describe('messages (ToastContainer)', () => {
  function addMessages(onReconnect: () => Promise<void> = () => Promise.resolve()) {
    act(() => {
      const t = useToastStore.getState()
      t.upsertToastByTag('audio-stream', 'Audio stream not applied', 'error', {
        persistent: true, issues: ['audio stream 4 is not in the feed, using stream 1'], detail: 'More about it',
      })
      t.addToast('PiP 1 has no background', 'info')
      t.upsertToastByTag('ws', 'Controller connection lost', 'error', { persistent: true, onReconnect })
    })
  }

  it('new look: no orange, red, amber, monospace or capital letters', () => {
    setLook('new')
    render(<ToastContainer />)
    addMessages()
    const strip = screen.getByRole('region', { name: 'Messages' })
    expect(allClassNames(strip)).not.toMatch(CLASSIC_STYLE)
    expect(strip.className).toContain('font-[family-name:var(--nl-font-sans)]')
    expect(strip.className).toContain('normal-case')
  })

  it('new look: an error uses the warning colour, a warning icon and says it is an error; info does not', () => {
    setLook('new')
    render(<ToastContainer />)
    addMessages()
    const [error, info] = screen.getAllByTestId('message')
    expect(error!.className).toContain('var(--nl-warning)')
    expect(within(error!).getByTestId('message-icon-warning')).toBeTruthy()
    expect(within(error!).getByText('Error:')).toBeTruthy()
    expect(within(error!).getByText('Audio stream not applied')).toBeTruthy()
    expect(within(error!).getByText('audio stream 4 is not in the feed, using stream 1')).toBeTruthy()
    expect(within(error!).getByText('Audio stream not applied').getAttribute('title')).toBe('More about it')

    expect(info!.className).not.toContain('var(--nl-warning)')
    expect(within(info!).getByTestId('message-icon-info')).toBeTruthy()
    expect(within(info!).getByText('Note:')).toBeTruthy()
  })

  it('Classic renders as before: red boxes in a monospace font, no new-look icon', () => {
    setLook('classic')
    render(<ToastContainer />)
    addMessages()
    const strip = screen.getByRole('region', { name: 'Messages' })
    expect(strip.className).toBe('shrink-0 max-h-40 overflow-y-auto flex flex-col gap-1 px-2 py-1 bg-zinc-950 border-b border-red-900')
    for (const m of screen.getAllByTestId('message')) {
      expect(m.className).toBe('flex flex-wrap items-start gap-x-3 gap-y-1 rounded border px-3 py-1.5 text-xs font-mono bg-zinc-900 border-red-700 text-red-300')
    }
    expect(screen.queryByTestId('message-icon-warning')).toBeNull()
    expect(screen.getByRole('button', { name: 'Reconnect' }).className).toContain('font-mono')
  })

  it.each(LOOKS)('%s: the strip is not moved (same place in the flow, nothing floats)', (look) => {
    setLook(look)
    render(<ToastContainer />)
    addMessages()
    const strip = screen.getByRole('region', { name: 'Messages' })
    expect(strip.className).toMatch(/(^|\s)shrink-0(\s|$)/)
    expect(strip.className).toContain('max-h-40')
    expect(strip.className).toContain('overflow-y-auto')
    expect(allClassNames(strip)).not.toMatch(/(^|\s)(fixed|absolute|sticky)(\s|$)/)
    // Same order as they came in.
    expect(screen.getAllByTestId('message').map((m) => m.textContent)).toEqual([
      expect.stringContaining('Audio stream not applied'),
      expect.stringContaining('PiP 1 has no background'),
      expect.stringContaining('Controller connection lost'),
    ])
  })

  it.each(LOOKS)('%s: a message goes by itself after 6 s, one that stays does not', (look) => {
    vi.useFakeTimers()
    setLook(look)
    render(<ToastContainer />)
    addMessages()
    expect(screen.getAllByTestId('message')).toHaveLength(3)
    act(() => { vi.advanceTimersByTime(5999) })
    expect(screen.getAllByTestId('message')).toHaveLength(3)
    act(() => { vi.advanceTimersByTime(1) })
    expect(screen.getAllByTestId('message')).toHaveLength(2)
    expect(screen.queryByText('PiP 1 has no background')).toBeNull()
    act(() => { vi.advanceTimersByTime(60_000) })
    expect(screen.getAllByTestId('message')).toHaveLength(2)
  })

  it.each(LOOKS)('%s: each message can be closed', (look) => {
    setLook(look)
    render(<ToastContainer />)
    addMessages()
    for (let left = 2; left >= 0; left--) {
      fireEvent.click(screen.getAllByRole('button', { name: 'Dismiss' })[0]!)
      if (left > 0) expect(screen.getAllByTestId('message')).toHaveLength(left)
    }
    expect(screen.queryByRole('region', { name: 'Messages' })).toBeNull()
  })

  it.each(LOOKS)('%s: Reconnect runs the reconnect and shows it is busy until done', async (look) => {
    setLook(look)
    let finish: () => void = () => {}
    const onReconnect = vi.fn(() => new Promise<void>((resolve) => { finish = resolve }))
    render(<ToastContainer />)
    addMessages(onReconnect)
    fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }))
    expect(onReconnect).toHaveBeenCalledTimes(1)
    const busy = screen.getByRole('button', { name: 'Reconnecting…' }) as HTMLButtonElement
    expect(busy.disabled).toBe(true)
    await act(async () => { finish() })
    expect((screen.getByRole('button', { name: 'Reconnect' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it.each(LOOKS)('%s: close and Reconnect are real buttons reachable with Tab', (look) => {
    setLook(look)
    render(<ToastContainer />)
    addMessages()
    const buttons = [...screen.getAllByRole('button', { name: 'Dismiss' }), screen.getByRole('button', { name: 'Reconnect' })]
    for (const b of buttons) {
      expect(b.tagName).toBe('BUTTON')
      expect(b.tabIndex).toBe(0)
      b.focus()
      expect(document.activeElement).toBe(b)
    }
  })

  it('new look: close and Reconnect have a visible focus', () => {
    setLook('new')
    render(<ToastContainer />)
    addMessages()
    for (const b of [...screen.getAllByRole('button', { name: 'Dismiss' }), screen.getByRole('button', { name: 'Reconnect' })]) {
      expect(b.className).toContain('focus-visible:outline-2')
      expect(b.className).toContain('focus-visible:outline-[var(--nl-accent)]')
    }
  })
})

describe('the idle warning on other pages (GlobalIdleBanner)', () => {
  function production(overrides: Partial<Production> = {}): Production {
    return {
      id: 'p1', name: 'Evening show', status: 'active',
      sources: [], graphicAssignments: [], outputAssignments: [],
      subscriberCount: 0, idleExpiresAt: Date.now() + 42_000,
      ...overrides,
    } as Production
  }

  function Where() {
    const loc = useLocation()
    return <div data-testid="where">{loc.pathname + loc.search}</div>
  }

  function renderBanner(look: Look, p: Production = production()) {
    setLook(look)
    useProductionStore.setState({ activeProductionId: p.id })
    useProductionsStore.setState({ productions: [p], fetchAll: () => Promise.resolve() } as never)
    render(
      <MemoryRouter initialEntries={['/setup']}>
        <GlobalIdleBanner />
        <Routes>
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    )
    return screen.queryByRole('alert') as HTMLElement
  }

  afterEach(() => {
    useProductionStore.setState({ activeProductionId: null })
    useProductionsStore.setState({ productions: [] })
  })

  it('new look: warning colour with an icon, no orange, monospace or capital letters', () => {
    const alert = renderBanner('new')
    expect(alert.className).toContain('bg-[var(--nl-warning)]')
    expect(alert.className).toContain('font-[family-name:var(--nl-font-sans)]')
    expect(alert.querySelector('svg')).toBeTruthy()
    expect(allClassNames(alert)).not.toMatch(CLASSIC_STYLE)
    expect(alert.textContent).not.toMatch(/IDLE/)
    expect(alert.textContent).toMatch(/“Evening show” will go idle in 0:4\d — open the mixer to keep it active\./)
  })

  it('new look: says when it is de-activating now, in sentence case', () => {
    const alert = renderBanner('new', production({ idleExpiresAt: Date.now() - 1000 }))
    expect(alert.textContent).toBe('“Evening show” is going idle — de-activating now.Open mixer')
  })

  it('Classic renders as before', () => {
    const alert = renderBanner('classic')
    expect(alert.className).toContain('bg-amber-600')
    expect(alert.textContent).toMatch(/will go IDLE in/)
    expect(within(alert).getByRole('link', { name: 'Open mixer' }).className).toContain('text-amber-700')
  })

  it.each(LOOKS)('%s: "Open mixer" opens the mixer for that production', (look) => {
    const alert = renderBanner(look)
    const link = within(alert).getByRole('link', { name: 'Open mixer' })
    expect(link.getAttribute('href')).toBe('/studio?production=p1')
    fireEvent.click(link)
    expect(screen.getByTestId('where').textContent).toBe('/studio?production=p1')
  })

  it.each(LOOKS)('%s: no warning when the production is not near idle', (look) => {
    expect(renderBanner(look, production({ idleExpiresAt: Date.now() + 5 * 60_000 }))).toBeNull()
  })

  it('new look: "Open mixer" is reachable with Tab and has a visible focus', () => {
    const alert = renderBanner('new')
    const link = within(alert).getByRole('link', { name: 'Open mixer' })
    expect(link.tabIndex).toBe(0)
    link.focus()
    expect(document.activeElement).toBe(link)
    expect(link.className).toContain('focus-visible:outline-2')
  })
})
