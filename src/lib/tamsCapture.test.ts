// @vitest-environment jsdom
/**
 * Replay capture helpers (studio#272, OL-81 §3.2, §3.3, §4.3, §4.5, §8.2, §8.3).
 */
import { describe, expect, it } from 'vitest'
import { ApiError, type TamsCaptureFlowStatus, type TamsCaptureSettings, type TamsCaptureView } from '@/lib/api'
import {
  buildTamsCaptureInput,
  captureTags,
  capturedVia,
  capturedViaNote,
  expectedDelayMs,
  expectedDelayText,
  flowIndicator,
  formFromTamsCapture,
  inputFlow,
  pgmFlow,
  sourceCaptureErrorMessage,
  validateTamsCaptureForm,
} from './tamsCapture'

const SETTINGS: TamsCaptureSettings = {
  enabled: true, connectionId: 'tamsconn-1', program: true, segmentMs: 1000, retentionS: 0, container: 'mpegts', videoBitrateKbps: 4000,
}

function view(overrides: Partial<TamsCaptureView> = {}): TamsCaptureView {
  return {
    settings: SETTINGS,
    defaults: { segmentMs: 1000, retentionS: 0, videoBitrateKbps: 4000, maxInputs: 4 },
    expectedDelayMs: { low: 2500, high: 3700 },
    capability: { state: 'ok' },
    status: { state: 'off', reason: null, segmentMs: null, connectionId: null, flows: [] },
    ...overrides,
  }
}

function flow(overrides: Partial<TamsCaptureFlowStatus> = {}): TamsCaptureFlowStatus {
  return {
    role: 'iso', sourceId: 'src-1', mixerInput: 'video_in_1', tamsKey: 'prod-1/src/src-1', label: 'Show – Cam',
    tamsFlowId: null, lastSegmentEnd: null, lastSegmentAt: null, state: 'writing', lastError: null, ...overrides,
  }
}

describe('captureTags (A12 / A14)', () => {
  it('uses the dot-free tag names, production plus iso role', () => {
    expect(captureTags('prod-1a2b')).toEqual({ production: 'openlive-production=prod-1a2b', role: 'openlive-role=iso' })
    const { production, role } = captureTags('prod-1a2b')
    for (const tag of [production, role]) expect(tag.split('=')[0]).not.toContain('.')
  })
})

describe('form', () => {
  it('seeds from the effective settings', () => {
    expect(formFromTamsCapture({ ...SETTINGS, retentionS: 14400, connectionId: null })).toEqual({
      enabled: true, connectionId: '', program: true, segmentMs: '1000', rollingBuffer: true, retentionS: '14400',
      container: 'mpegts', videoBitrateKbps: '4000',
    })
    expect(formFromTamsCapture(SETTINGS).rollingBuffer).toBe(false)
  })

  it('validates the documented ranges', () => {
    const ok = formFromTamsCapture(SETTINGS)
    expect(validateTamsCaptureForm(ok)).toBeNull()
    expect(validateTamsCaptureForm({ ...ok, connectionId: '' })).toMatch(/connection/)
    expect(validateTamsCaptureForm({ ...ok, enabled: false, connectionId: '' })).toBeNull()
    expect(validateTamsCaptureForm({ ...ok, segmentMs: '199' })).toMatch(/Segment length/)
    expect(validateTamsCaptureForm({ ...ok, segmentMs: '10001' })).toMatch(/Segment length/)
    expect(validateTamsCaptureForm({ ...ok, segmentMs: '500.5' })).toMatch(/Segment length/)
    expect(validateTamsCaptureForm({ ...ok, segmentMs: '' })).toBeNull()
    expect(validateTamsCaptureForm({ ...ok, rollingBuffer: true, retentionS: '29' })).toMatch(/Rolling buffer/)
    expect(validateTamsCaptureForm({ ...ok, rollingBuffer: true, retentionS: '2592001' })).toMatch(/Rolling buffer/)
    expect(validateTamsCaptureForm({ ...ok, rollingBuffer: true, retentionS: '30' })).toBeNull()
    expect(validateTamsCaptureForm({ ...ok, videoBitrateKbps: '499' })).toMatch(/bitrate/)
    expect(validateTamsCaptureForm({ ...ok, videoBitrateKbps: '50000' })).toBeNull()
  })

  it('sends only enabled when nothing changed, so defaults are not pinned', () => {
    expect(buildTamsCaptureInput(formFromTamsCapture(SETTINGS), SETTINGS)).toEqual({ enabled: true })
  })

  it('sends changed fields, null for a cleared number, 0 for rolling buffer off', () => {
    const stored = { ...SETTINGS, retentionS: 14400 }
    const form = { ...formFromTamsCapture(stored), enabled: false, connectionId: 'tamsconn-2', program: false,
      segmentMs: '500', rollingBuffer: false, container: 'mp4' as const, videoBitrateKbps: '' }
    expect(buildTamsCaptureInput(form, stored)).toEqual({
      enabled: false, connectionId: 'tamsconn-2', program: false, segmentMs: 500, retentionS: 0, container: 'mp4', videoBitrateKbps: null,
    })
  })

  it('sends the rolling buffer seconds when turned on', () => {
    const form = { ...formFromTamsCapture(SETTINGS), rollingBuffer: true, retentionS: '3600' }
    expect(buildTamsCaptureInput(form, SETTINGS)).toEqual({ enabled: true, retentionS: 3600 })
  })
})

describe('expected replay delay (ADR-015 budget)', () => {
  it('matches the spec example and clamps the margin', () => {
    expect(expectedDelayMs(1000)).toEqual({ low: 2500, high: 3700 })
    expect(expectedDelayMs(200)).toEqual({ low: 1100, high: 1500 }) // M clamped up to 800
    expect(expectedDelayMs(10000)).toEqual({ low: 13100, high: 23300 }) // M clamped down to 3000
  })

  it('uses the backend value for the saved segment length and computes it for a typed one', () => {
    const v = view({ expectedDelayMs: { low: 2600, high: 3800 } })
    const form = formFromTamsCapture(SETTINGS)
    expect(expectedDelayText(form, v)).toBe('Expected replay delay ≈ 2.6 to 3.8 s')
    expect(expectedDelayText({ ...form, segmentMs: '500' }, v)).toBe('Expected replay delay ≈ 1.5 to 2.2 s')
    expect(expectedDelayText({ ...form, segmentMs: '' }, v)).toBe('Expected replay delay ≈ 2.6 to 3.8 s')
    expect(expectedDelayText({ ...form, segmentMs: '50' }, v)).toBeNull()
  })
})

describe('flow indicators', () => {
  it('green writing, amber starting/stalled, red error with lastError', () => {
    expect(flowIndicator(flow({ state: 'writing' })).tone).toBe('green')
    expect(flowIndicator(flow({ state: 'starting' })).tone).toBe('amber')
    expect(flowIndicator(flow({ state: 'stalled' })).tone).toBe('amber')
    const err = flowIndicator(flow({ state: 'error', lastError: 'gateway refused write' }))
    expect(err.tone).toBe('red')
    expect(err.title).toContain('gateway refused write')
  })

  it('finds the PGM flow and the flow of one stored pad', () => {
    const flows = [flow({ role: 'pgm', sourceId: null, mixerInput: null }), flow({ mixerInput: 'video_in_2' })]
    expect(pgmFlow(flows)?.role).toBe('pgm')
    expect(inputFlow(flows, 'video_in_2')?.mixerInput).toBe('video_in_2')
    expect(inputFlow(flows, 'video_in_1')).toBeUndefined()
    expect(pgmFlow(undefined)).toBeUndefined()
  })
})

describe('capturedVia (§4.3 de-duplication)', () => {
  const sources = [
    { sourceId: 'cam', mixerInput: 'video_in_10', capture: true as const },
    { sourceId: 'cam', mixerInput: 'video_in_2', capture: true as const },
    { sourceId: 'cam', mixerInput: 'video_in_1' },
    { sourceId: 'other', mixerInput: 'video_in_3', capture: true as const },
  ]
  it('is the lowest flagged stored pad of the same source', () => {
    expect(capturedVia(sources, 'video_in_10')).toBe('video_in_2')
    expect(capturedVia(sources, 'video_in_2')).toBe('video_in_2')
    expect(capturedVia(sources, 'video_in_3')).toBe('video_in_3')
  })
  it('is null for an unflagged or unknown pad', () => {
    expect(capturedVia(sources, 'video_in_1')).toBeNull()
    expect(capturedVia(sources, 'video_in_9')).toBeNull()
  })
  it('notes only when another pad captures', () => {
    expect(capturedViaNote('video_in_2', 'video_in_10')).toBe('captured via video_in_2')
    expect(capturedViaNote('video_in_2', 'video_in_2')).toBeNull()
    expect(capturedViaNote(null, 'video_in_2')).toBeNull()
  })
})

describe('sourceCaptureErrorMessage', () => {
  it('explains a missing assignment and passes other messages through', () => {
    expect(sourceCaptureErrorMessage(new ApiError('Source assignment not found', 404))).toMatch(/no longer assigned/)
    expect(sourceCaptureErrorMessage(new ApiError('Database unavailable', 503))).toBe('Could not save Replay: Database unavailable')
    expect(sourceCaptureErrorMessage(new Error('x'))).toBe('Could not save Replay: request failed.')
  })
})
