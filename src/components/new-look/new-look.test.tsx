// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NlButton, NlDialog, NlPanel, NlSelectField, NlStatus, NlSurface, NlTextField } from '.'
import { Modal } from '@/components/ui/Modal'
import { useLookStore } from '@/store/look.store'

afterEach(() => { cleanup(); useLookStore.setState({ look: 'classic' }) })

describe('NlButton', () => {
  it('is a non-submitting button with a visible keyboard focus style', () => {
    const onClick = vi.fn()
    render(<NlButton onClick={onClick}>Cut</NlButton>)
    const button = screen.getByRole('button', { name: 'Cut' })
    expect(button.getAttribute('type')).toBe('button')
    expect(button.className).toContain('focus-visible:outline-2')
    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledOnce()
  })

  it('shows selection with aria-pressed and an accent bar, not only a colour', () => {
    render(<NlButton selected>Cam 1</NlButton>)
    const button = screen.getByRole('button', { name: 'Cam 1' })
    expect(button.getAttribute('aria-pressed')).toBe('true')
    expect(button.className).toContain('shadow-[inset_0_-3px_0_var(--nl-accent)]')
  })

  it('leaves aria-pressed off when not a toggle', () => {
    render(<NlButton>Auto</NlButton>)
    expect(screen.getByRole('button', { name: 'Auto' }).hasAttribute('aria-pressed')).toBe(false)
  })

  it('uses the new-look colours for each variant', () => {
    render(
      <>
        <NlButton variant="primary">Save</NlButton>
        <NlButton variant="onAir">On air</NlButton>
        <NlButton variant="next">Next</NlButton>
      </>,
    )
    expect(screen.getByRole('button', { name: 'Save' }).className).toContain('bg-[var(--nl-accent-fill)]')
    expect(screen.getByRole('button', { name: 'On air' }).className).toContain('bg-[var(--nl-on-air)]')
    expect(screen.getByRole('button', { name: 'Next' }).className).toContain('bg-[var(--nl-next-fill)]')
  })

  it('darkens onAir and next on hover with tokens, not a brightness filter (AC6 contrast)', () => {
    render(
      <>
        <NlButton variant="onAir">On air</NlButton>
        <NlButton variant="next">Next</NlButton>
      </>,
    )
    const onAir = screen.getByRole('button', { name: 'On air' }).className
    const next = screen.getByRole('button', { name: 'Next' }).className
    expect(onAir).toContain('hover:bg-[var(--nl-on-air-hover)]')
    expect(next).toContain('hover:bg-[var(--nl-next-fill-hover)]')
    expect(onAir).not.toMatch(/brightness/)
    expect(next).not.toMatch(/brightness/)
  })

  it('does not fire when disabled', () => {
    const onClick = vi.fn()
    render(<NlButton disabled onClick={onClick}>Take</NlButton>)
    fireEvent.click(screen.getByRole('button', { name: 'Take' }))
    expect(onClick).not.toHaveBeenCalled()
  })
})

describe('NlPanel', () => {
  it('renders a sentence-case heading, actions and content with panel corners and no frame', () => {
    render(<NlPanel title="Audio" actions={<NlButton>More</NlButton>}><p>content</p></NlPanel>)
    const heading = screen.getByRole('heading', { name: 'Audio' })
    const panel = heading.closest('section')
    expect(panel?.className).toContain('rounded-[var(--nl-radius-panel)]')
    expect(panel?.className).toContain('border-0')
    expect(heading.className).toContain('normal-case')
    expect(screen.getByRole('button', { name: 'More' })).toBeTruthy()
    expect(screen.getByText('content')).toBeTruthy()
  })

  it('omits the header when there is no title or actions', () => {
    const { container } = render(<NlPanel><p>bare</p></NlPanel>)
    expect(container.querySelector('header')).toBeNull()
  })
})

describe('NlPanel help (#382)', () => {
  const helpButton = () => screen.getByRole('button', { name: 'About the Audio panel' })

  it('shows no help button without help', () => {
    render(<NlPanel title="Audio"><p>content</p></NlPanel>)
    expect(screen.queryByRole('button', { name: /^About/ })).toBeNull()
  })

  it('shows a focusable "i" button named after the panel, closed at first', () => {
    render(<NlPanel title="Audio" help="Drag a fader.">x</NlPanel>)
    const button = helpButton()
    expect(button.textContent).toBe('i')
    expect(button.getAttribute('type')).toBe('button')
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(button.className).toContain('focus-visible:outline-2')
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('uses a generic name when the title is not text', () => {
    render(<NlPanel title={<span>Audio</span>} help="Drag a fader.">x</NlPanel>)
    expect(screen.getByRole('button', { name: 'About this panel' })).toBeTruthy()
  })

  it('opens on keyboard focus, describes the button, and closes on Escape', () => {
    render(<NlPanel title="Audio" help="Drag a fader.">x</NlPanel>)
    fireEvent.focus(helpButton())
    const tip = screen.getByRole('tooltip')
    expect(tip.textContent).toBe('Drag a fader.')
    expect(helpButton().getAttribute('aria-expanded')).toBe('true')
    expect(helpButton().getAttribute('aria-describedby')).toBe(tip.id)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('opens on hover and closes when the pointer leaves', () => {
    render(<NlPanel title="Audio" help="Drag a fader.">x</NlPanel>)
    fireEvent.mouseEnter(helpButton())
    expect(screen.getByRole('tooltip').textContent).toBe('Drag a fader.')
    fireEvent.mouseLeave(helpButton())
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('a tap keeps it open, a second tap or a tap elsewhere closes it', () => {
    render(<NlPanel title="Audio" help="Drag a fader."><p>content</p></NlPanel>)
    fireEvent.click(helpButton())
    expect(screen.getByRole('tooltip').textContent).toBe('Drag a fader.')
    fireEvent.click(helpButton())
    expect(screen.queryByRole('tooltip')).toBeNull()
    fireEvent.click(helpButton())
    fireEvent.pointerDown(screen.getByText('content'))
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('keeps the help button out of the panel actions, right after the title, in its own slot that never shrinks (OL-139)', () => {
    render(<NlPanel title="Audio" help="Drag a fader." actions={<NlButton>More</NlButton>}>x</NlPanel>)
    const heading = screen.getByRole('heading', { name: 'Audio' })
    const slot = helpButton().closest('[data-panel-help]')
    const actions = screen.getByRole('button', { name: 'More' }).closest('[data-panel-actions]')
    expect(heading.contains(helpButton())).toBe(false)
    expect(slot?.parentElement).toBe(heading.parentElement)
    expect(heading.nextElementSibling).toBe(slot)
    expect(slot?.className).toContain('shrink-0')
    expect(slot?.contains(screen.getByRole('button', { name: 'More' }))).toBe(false)
    expect(actions?.parentElement).toBe(heading.parentElement)
  })
})

describe('NlPanel header at a narrow width (OL-139)', () => {
  // jsdom does no layout: give the heading the widths a narrow panel would.
  function sizeHeading(heading: HTMLElement, textWidth: number, boxWidth: number) {
    Object.defineProperty(heading, 'scrollWidth', { configurable: true, get: () => textWidth })
    heading.getBoundingClientRect = () => ({ width: boxWidth, height: 18, top: 0, left: 0, right: boxWidth, bottom: 18, x: 0, y: 0, toJSON: () => ({}) })
  }

  it('the title gives way before the actions, and the actions wrap rather than run under the "i"', () => {
    render(<NlPanel title="Clips" help="Play a clip." actions={<NlButton>More</NlButton>}>x</NlPanel>)
    const heading = screen.getByRole('heading', { name: 'Clips' })
    expect(heading.className).toContain('min-w-0')
    expect(heading.className).toContain('shrink-[1000]')
    expect(heading.className).toContain('whitespace-nowrap')
    expect(heading.className).not.toContain('truncate')
    const actions = screen.getByRole('button', { name: 'More' }).closest('[data-panel-actions]')
    expect(actions?.className).toContain('flex-wrap')
    expect(actions?.className).toContain('min-w-0')
  })

  it('pushes the actions to the end only while they fit, so one too-wide action never overflows back over the "i" (OL-139)', () => {
    render(<NlPanel title="Audio" help="Drag a fader." actions={<NlButton>More</NlButton>}>x</NlPanel>)
    const actions = screen.getByRole('button', { name: 'More' }).closest('[data-panel-actions]')
    expect(actions?.className).toContain('[justify-content:safe_flex-end]')
    // Plain justify-end would push an overflowing child out of the start edge.
    expect(actions?.className.split(/\s+/)).not.toContain('justify-end')
  })

  it('hides a title that is cut off (never "C."), keeps it for screen readers, and shows it again when it fits', () => {
    const callbacks: ResizeObserverCallback[] = []
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb: ResizeObserverCallback) { callbacks.push(cb) }
      observe() {}
      disconnect() {}
    })
    try {
      render(<NlPanel title="Clips" help="Play a clip.">x</NlPanel>)
      const heading = screen.getByRole('heading', { name: 'Clips' })
      expect(heading.className).not.toContain('opacity-0')
      const resize = () => act(() => { for (const cb of callbacks) cb([], {} as ResizeObserver) })

      sizeHeading(heading, 34, 9)
      resize()
      expect(heading.getAttribute('data-title-cut')).toBe('true')
      expect(heading.className).toContain('opacity-0')
      // Still the panel's accessible heading.
      expect(screen.getByRole('heading', { name: 'Clips' })).toBe(heading)
      expect(screen.getByRole('button', { name: 'About the Clips panel' })).toBeTruthy()

      sizeHeading(heading, 34, 34)
      resize()
      expect(heading.hasAttribute('data-title-cut')).toBe(false)
      expect(heading.className).not.toContain('opacity-0')

      // Sub-pixel rounding alone does not hide a name that fits.
      sizeHeading(heading, 35, 34.4)
      resize()
      expect(heading.hasAttribute('data-title-cut')).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('NlTextField / NlSelectField', () => {
  it('ties the label and hint to the input', () => {
    const onChange = vi.fn()
    render(<NlTextField label="Name" hint="Shown in the multiviewer" value="" onChange={onChange} />)
    const input = screen.getByLabelText('Name')
    expect(input.tagName).toBe('INPUT')
    const hintId = input.getAttribute('aria-describedby')
    expect(hintId && document.getElementById(hintId)?.textContent).toBe('Shown in the multiviewer')
    fireEvent.change(input, { target: { value: 'Cam 1' } })
    expect(onChange).toHaveBeenCalled()
  })

  it('ties the label to the select and passes options through', () => {
    render(
      <NlSelectField label="Layout" defaultValue="b">
        <option value="a">A</option>
        <option value="b">B</option>
      </NlSelectField>,
    )
    const select = screen.getByLabelText('Layout') as HTMLSelectElement
    expect(select.tagName).toBe('SELECT')
    expect(select.value).toBe('b')
    expect(select.hasAttribute('aria-describedby')).toBe(false)
  })
})

describe('NlStatus', () => {
  it.each([
    ['onAir', 'On air'],
    ['next', 'Next'],
    ['on', 'On'],
    ['off', 'Off'],
    ['warning', 'Warning'],
  ] as const)('shows %s with text, not colour alone', (state, text) => {
    render(<NlStatus state={state} />)
    const status = screen.getByText(text)
    expect(status.getAttribute('data-state')).toBe(state)
    expect(status.className).toContain('nl-mono')
  })

  it('accepts a custom label', () => {
    render(<NlStatus state="onAir" label="Recording" />)
    expect(screen.getByText('Recording')).toBeTruthy()
  })
})

describe('NlSurface', () => {
  it('applies the scoped new-look surface class', () => {
    render(<NlSurface data-testid="s">x</NlSurface>)
    expect(screen.getByTestId('s').className).toContain('nl-surface')
  })
})

describe('NlDialog (OL-124c)', () => {
  function renderDialog(onCancel = vi.fn(), onConfirm = vi.fn()) {
    render(
      <NlDialog
        title="Deactivate production"
        onCancel={onCancel}
        actions={<>
          <NlButton autoFocus onClick={onCancel}>Cancel</NlButton>
          <NlButton variant="primary" onClick={onConfirm}>Deactivate</NlButton>
        </>}
      >
        <p>Deactivate Evening News?</p>
      </NlDialog>,
    )
    return { onCancel, onConfirm }
  }

  it('is a modal alertdialog named by its title and described by its body', () => {
    renderDialog()
    const dialog = screen.getByRole('alertdialog', { name: 'Deactivate production' })
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    const desc = document.getElementById(dialog.getAttribute('aria-describedby')!)
    expect(desc?.textContent).toBe('Deactivate Evening News?')
  })

  it('uses the new-look popover, radius and a 15px semibold sentence-case title, with no frame line', () => {
    renderDialog()
    const dialog = screen.getByRole('alertdialog')
    expect(dialog.className).toContain('bg-[var(--nl-popover)]')
    expect(dialog.className).toContain('rounded-[var(--nl-radius-panel)]')
    expect(dialog.className).not.toMatch(/(^|\s)border(-|\s|$)/)
    const title = screen.getByRole('heading', { name: 'Deactivate production' })
    expect(title.className).toContain('text-[15px]')
    expect(title.className).toContain('font-semibold')
    expect(title.className).toContain('normal-case')
  })

  it('starts on the safe button, and Escape cancels without confirming', () => {
    const { onCancel, onConfirm } = renderDialog()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledOnce()
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('shows an error as an alert in the warning colour', () => {
    render(<NlDialog title="T" onCancel={() => {}} actions={null} error="Could not delete">body</NlDialog>)
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toBe('Could not delete')
    expect(alert.className).toContain('text-[var(--nl-warning)]')
  })
})

describe('Modal frame by look (OL-124c)', () => {
  it('renders the new-look frame in the new look: popover, no frame lines, sans title', () => {
    useLookStore.setState({ look: 'new' })
    const onClose = vi.fn()
    render(<Modal open title="Save to file" onClose={onClose} footer={<button type="button">Save</button>}>body</Modal>)
    const dialog = screen.getByRole('dialog', { name: 'Save to file' })
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.className).toContain('bg-[var(--nl-popover)]')
    for (const el of [dialog, ...Array.from(dialog.querySelectorAll('*'))]) {
      for (const token of (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)) {
        if (token !== 'border-0') expect(token).not.toMatch(/^border(-|$)/)
        expect(token).not.toMatch(/orange|^uppercase$/)
      }
    }
    expect(screen.getByRole('heading', { name: 'Save to file' }).className).toContain('text-[15px]')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('keeps the Classic frame in Classic', () => {
    render(<Modal open title="Save to file" onClose={() => {}} footer={<button type="button">Save</button>}>body</Modal>)
    expect(screen.queryByRole('dialog')).toBeNull()
    const frame = screen.getByRole('heading', { name: 'Save to file' }).parentElement!.parentElement!
    expect(frame.className).toContain('bg-[#1e1e1e]')
    expect(frame.className).toContain('border-[var(--color-border-strong)]')
  })
})
