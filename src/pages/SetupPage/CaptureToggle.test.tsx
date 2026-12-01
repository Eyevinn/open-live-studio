// @vitest-environment jsdom
/**
 * Per-source Replay toggle (studio#272, OL-81 §3.3 / §8.3). The store action
 * is stubbed with the PUT's documented result and failures.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApiError, type SourceCaptureResult, type TamsCaptureFlowStatus } from '@/lib/api'
import { CAPTURE_DISABLED_NOTE, TAMS_CAPTURE_NEXT_ACTIVATION } from '@/lib/tamsCapture'
import { useProductionsStore } from '@/store/productions.store'
import { CaptureToggle } from './CaptureToggle'

const setSourceCapture = vi.fn<(id: string, mixerInput: string, capture: boolean) => Promise<SourceCaptureResult>>()

function result(overrides: Partial<SourceCaptureResult> = {}): SourceCaptureResult {
  return {
    mixerInput: 'video_in_1', sourceId: 'cam', capture: true, appliesFrom: 'next-activation',
    currentlyCapturing: false, captureEnabled: true, capturedVia: 'video_in_1', _rev: '3-a', ...overrides,
  }
}

function flow(overrides: Partial<TamsCaptureFlowStatus> = {}): TamsCaptureFlowStatus {
  return {
    role: 'iso', sourceId: 'cam', mixerInput: 'video_in_1', tamsKey: 'p1/src/cam', label: 'Show – Cam 2',
    tamsFlowId: null, lastSegmentEnd: null, lastSegmentAt: null, state: 'writing', lastError: null, ...overrides,
  }
}

type Props = Parameters<typeof CaptureToggle>[0]
function renderToggle(overrides: Partial<Props> = {}) {
  const props: Props = {
    productionId: 'p1', mixerInput: 'video_in_1', sourceLabel: 'Cam 2', capture: false, capturedVia: null,
    captureEnabled: true, isLive: false, flow: undefined, ...overrides,
  }
  return render(<CaptureToggle {...props} />)
}

function checkbox(): HTMLInputElement {
  return screen.getByRole('checkbox', { name: 'Replay Cam 2' }) as HTMLInputElement
}

beforeEach(() => {
  setSourceCapture.mockReset()
  useProductionsStore.setState({ setSourceCapture })
})

afterEach(() => cleanup())

describe('CaptureToggle', () => {
  it('PUTs capture true and says it applies from the next activation', async () => {
    setSourceCapture.mockResolvedValueOnce(result())
    renderToggle()
    fireEvent.click(checkbox())
    expect(setSourceCapture).toHaveBeenCalledWith('p1', 'video_in_1', true)
    expect(await screen.findByText(TAMS_CAPTURE_NEXT_ACTIVATION)).toBeTruthy()
  })

  it('PUTs capture false when turned off', async () => {
    setSourceCapture.mockResolvedValueOnce(result({ capture: false, capturedVia: null }))
    renderToggle({ capture: true, capturedVia: 'video_in_1' })
    fireEvent.click(checkbox())
    expect(setSourceCapture).toHaveBeenCalledWith('p1', 'video_in_1', false)
    await screen.findByText(TAMS_CAPTURE_NEXT_ACTIVATION)
  })

  it('shows "captured via" when another pad captures the source', () => {
    renderToggle({ capture: true, mixerInput: 'video_in_3', capturedVia: 'video_in_1' })
    expect(screen.getByText('captured via video_in_1')).toBeTruthy()
  })

  it('does not show "captured via" for its own pad', () => {
    renderToggle({ capture: true, capturedVia: 'video_in_1' })
    expect(screen.queryByText(/captured via/)).toBeNull()
  })

  it('warns when the source is flagged but the production capture is off', () => {
    renderToggle({ capture: true, captureEnabled: false })
    expect(screen.getByText(CAPTURE_DISABLED_NOTE)).toBeTruthy()
  })

  it('is disabled until the assignment is stored', () => {
    renderToggle({ capture: null })
    expect(checkbox().disabled).toBe(true)
  })

  it('shows a failure inline and re-enables', async () => {
    setSourceCapture.mockRejectedValueOnce(new ApiError('Source assignment not found', 404))
    renderToggle()
    fireEvent.click(checkbox())
    expect((await screen.findByRole('alert')).textContent).toMatch(/no longer assigned/)
    await waitFor(() => expect(checkbox().disabled).toBe(false))
  })

  it('shows the live flow state while live: green writing, red error with lastError tooltip', () => {
    const { rerender } = renderToggle({ capture: true, isLive: true, flow: flow() })
    const writing = screen.getByRole('status', { name: 'Cam 2 replay capture: Writing' })
    expect(writing.getAttribute('data-tone')).toBe('green')
    rerender(
      <CaptureToggle productionId="p1" mixerInput="video_in_1" sourceLabel="Cam 2" capture capturedVia="video_in_1"
        captureEnabled isLive flow={flow({ state: 'error', lastError: 'storage refused write' })} />,
    )
    const error = screen.getByRole('status', { name: 'Cam 2 replay capture: Error' })
    expect(error.getAttribute('data-tone')).toBe('red')
    expect(error.getAttribute('title')).toContain('storage refused write')
  })

  it('shows amber for a stalled flow and no indicator when not live', () => {
    const { rerender } = renderToggle({ capture: true, isLive: true, flow: flow({ state: 'stalled' }) })
    expect(screen.getByRole('status').getAttribute('data-tone')).toBe('amber')
    rerender(<CaptureToggle productionId="p1" mixerInput="video_in_1" sourceLabel="Cam 2" capture capturedVia={null} captureEnabled isLive={false} flow={flow()} />)
    expect(screen.queryByRole('status')).toBeNull()
  })
})
