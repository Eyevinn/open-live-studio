// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NlButton, NlPanel, NlSelectField, NlStatus, NlSurface, NlTextField } from '.'

afterEach(() => cleanup())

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
