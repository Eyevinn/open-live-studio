// @vitest-environment jsdom
/**
 * Classic's FTB button (and the Classic controller pop-out, which renders the
 * same TransitionPanel) shows fade to black as the server reports it
 * (`FTB_STATE`, also sent on connect), falling back to the local toggle until
 * the server has said anything (OL-123b, studio#367).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { useProductionStore } from '@/store/production.store'
import { TransitionPanel } from './TransitionPanel'

const initialProduction = useProductionStore.getState()
const noop = () => {}

function renderPanel() {
  render(<TransitionPanel onCut={noop} onAuto={noop} onFtb={noop} onSelectPvw={noop} onSetOvl={noop} />)
}

const ftbButton = () => screen.getByRole('button', { name: 'FTB' })
const highlighted = () => ftbButton().getAttribute('aria-pressed') === 'true' && ftbButton().classList.contains('bg-zinc-700')

beforeEach(() => {
  useProductionStore.getState().setActiveProduction('p1')
})

afterEach(() => {
  cleanup()
  useProductionStore.setState(initialProduction, true)
})

describe('TransitionPanel FTB button', () => {
  it('is highlighted when the server reports black, even if this client never pressed it', () => {
    useProductionStore.setState({ isFtb: false, ftbActive: true })
    renderPanel()
    expect(highlighted()).toBe(true)
  })

  it('is not highlighted when the server reports the picture on air, whatever the local toggle says', () => {
    useProductionStore.setState({ isFtb: true, ftbActive: false })
    renderPanel()
    expect(highlighted()).toBe(false)
  })

  it('follows the local toggle until the server has reported a state', () => {
    renderPanel()
    expect(useProductionStore.getState().ftbActive).toBeNull()
    expect(highlighted()).toBe(false)
    act(() => { useProductionStore.getState().ftb() })
    expect(highlighted()).toBe(true)
  })

  it('follows FTB_STATE from the server after it renders', () => {
    renderPanel()
    act(() => { useProductionStore.getState().applyFtbState(true) })
    expect(highlighted()).toBe(true)
    act(() => { useProductionStore.getState().applyFtbState(false) })
    expect(highlighted()).toBe(false)
  })
})
