// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { LOOK_ATTRIBUTE, LOOK_STORAGE_KEY, missingFeatureIssueUrl } from '@/lib/look'
import { useLookStore } from '@/store/look.store'
import { NavBar } from '@/components/layout/NavBar'
import { PageHeader } from '@/components/layout/PageHeader'
import { ByLook } from './ByLook'
import { LookToggle, WhatWasMissingBar } from './LookToggle'

// NavBar renders ConnectionStatus, which fetches /status on mount. A real fetch can settle after the
// test environment is torn down and call setState with no window, so the status request never settles here.
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, statusApi: { ...actual.statusApi, get: vi.fn(() => new Promise<never>(() => {})) } }
})

function reset() {
  localStorage.clear()
  document.documentElement.removeAttribute(LOOK_ATTRIBUTE)
  useLookStore.setState({ look: 'classic', askingWhatWasMissing: false })
}

beforeEach(reset)
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  reset()
})

describe('LookToggle', () => {
  it('is shown by default since OL-118b (#372), and Classic is still the look', () => {
    render(<LookToggle />)
    expect(useLookStore.getState().look).toBe('classic')
    expect(screen.getByRole('button', { name: 'Try the new look' })).toBeTruthy()
  })

  it('can still be hidden', () => {
    const { container } = render(<LookToggle visible={false} />)
    expect(container.innerHTML).toBe('')
  })

  it('is in the page header, in both looks', () => {
    render(<PageHeader title="Productions" />)
    fireEvent.click(screen.getByRole('button', { name: 'Try the new look' }))
    expect(screen.getByRole('button', { name: 'Back to Classic' })).toBeTruthy()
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

describe('Back to Classic: what was missing? (OL-118a, #371)', () => {
  /** Every way Studio could send something by itself. */
  function spyOnNetwork() {
    const sendBeacon = vi.fn(() => true)
    Object.defineProperty(navigator, 'sendBeacon', { value: sendBeacon, configurable: true })
    return {
      fetch: vi.spyOn(globalThis, 'fetch'),
      xhr: vi.spyOn(XMLHttpRequest.prototype, 'send'),
      sendBeacon,
    }
  }
  function expectNoNetwork(net: ReturnType<typeof spyOnNetwork>) {
    expect(net.fetch).not.toHaveBeenCalled()
    expect(net.xhr).not.toHaveBeenCalled()
    expect(net.sendBeacon).not.toHaveBeenCalled()
  }

  function goBack() {
    useLookStore.setState({ look: 'new' })
    render(<><LookToggle visible /><WhatWasMissingBar visible /></>)
    fireEvent.click(screen.getByRole('button', { name: 'Back to Classic' }))
  }

  it('switches to Classic at once, then asks', () => {
    goBack()
    expect(useLookStore.getState().look).toBe('classic')
    expect(localStorage.getItem(LOOK_STORAGE_KEY)).toBe('classic')
    expect(screen.getByRole('dialog', { name: 'What was missing in the new look?' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Try the new look' })).toBeTruthy()
  })

  it('goes back without an answer: No thanks closes the question and opens nothing', () => {
    const net = spyOnNetwork()
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    goBack()
    fireEvent.click(screen.getByRole('button', { name: 'No thanks' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(useLookStore.getState().look).toBe('classic')
    expect(open).not.toHaveBeenCalled()
    expectNoNetwork(net)
  })

  it('goes back without an answer: Escape closes the question', () => {
    goBack()
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(useLookStore.getState().look).toBe('classic')
  })

  it('goes back without an answer: an unanswered question does not block anything', () => {
    goBack()
    expect((screen.getByRole('button', { name: 'Open a GitHub issue' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Try the new look' }))
    expect(useLookStore.getState().look).toBe('new')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens a pre-filled new issue for the user to send, and sends nothing itself', () => {
    const net = spyOnNetwork()
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    goBack()
    const answer = 'The clip list & cue #2\nwas not there'
    fireEvent.change(screen.getByRole('textbox'), { target: { value: answer } })
    fireEvent.click(screen.getByRole('button', { name: 'Open a GitHub issue' }))

    const expectedTitle = 'New look: The clip list & cue #2'
    const expectedBody = [
      '**What was missing in the new look?**',
      '',
      answer,
      '',
      '---',
      '_Written in the question after "Back to Classic" in Open Live Studio._',
    ].join('\n')
    const expectedUrl = 'https://github.com/Eyevinn/open-live-studio/issues/new'
      + `?title=${encodeURIComponent(expectedTitle)}&body=${encodeURIComponent(expectedBody)}`
    expect(open).toHaveBeenCalledOnce()
    expect(open).toHaveBeenCalledWith(expectedUrl, '_blank', 'noopener')

    const url = new URL(open.mock.calls[0]![0] as string)
    expect([...url.searchParams.keys()]).toEqual(['title', 'body'])
    expect(url.searchParams.get('title')).toBe(expectedTitle)
    expect(url.searchParams.get('body')).toBe(expectedBody)

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(useLookStore.getState().look).toBe('classic')
    expectNoNetwork(net)
  })

  it('does not ask when switching to the new look', () => {
    render(<LookToggle visible />)
    fireEvent.click(screen.getByRole('button', { name: 'Try the new look' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('what was missing? sits in the page flow (OL-133, #398)', () => {
  const FLOATING = /(^|\s)(absolute|fixed|sticky)(\s|$)|top-full|z-\[?\d/

  it('the toggle renders only the button; the question is in its own slot', () => {
    useLookStore.setState({ look: 'classic', askingWhatWasMissing: true })
    render(<LookToggle visible />)
    expect(screen.getByRole('button', { name: 'Try the new look' })).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows as a full-width bar under the page header, not as a card over the controls', () => {
    useLookStore.setState({ look: 'new' })
    const { container } = render(<div><PageHeader title="Studio" actions={<button type="button">AUTO</button>} /><main>page</main></div>)
    fireEvent.click(screen.getByRole('button', { name: 'Back to Classic' }))

    const question = screen.getByRole('dialog', { name: 'What was missing in the new look?' })
    const [header, bar, page] = Array.from(container.firstElementChild!.children)
    // Its own row between the header and the page: it pushes the page down.
    expect(bar).toBe(question)
    expect(header!.contains(screen.getByRole('button', { name: 'AUTO' }))).toBe(true)
    expect(page!.tagName).toBe('MAIN')
    expect(question.className).toContain('w-full')
    expect(question.className).not.toMatch(FLOATING)
    // Not a modal: the header's buttons stay outside it and usable.
    expect(question.contains(screen.getByRole('button', { name: 'AUTO' }))).toBe(false)
  })

  it('is not shown in the new look, even while the store still asks', () => {
    useLookStore.setState({ look: 'new', askingWhatWasMissing: true })
    render(<WhatWasMissingBar visible />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('missingFeatureIssueUrl', () => {
  it('builds nothing for an empty answer', () => {
    expect(missingFeatureIssueUrl('')).toBeNull()
    expect(missingFeatureIssueUrl('  \n ')).toBeNull()
  })

  it('keeps the title short', () => {
    const url = new URL(missingFeatureIssueUrl('x'.repeat(200))!)
    const title = url.searchParams.get('title')!
    expect(title.startsWith('New look: ')).toBe(true)
    expect(title.length).toBeLessThanOrEqual('New look: '.length + 60)
    expect(url.searchParams.get('body')).toContain('x'.repeat(200))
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
