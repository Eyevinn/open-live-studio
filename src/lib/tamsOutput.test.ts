import { describe, expect, it, vi } from 'vitest'

// api.ts reads `window._env_` and the SAT auth on import; stub both so the real
// ApiError class can be loaded in the node test environment.
vi.mock('./base.js', () => ({ BASE: 'http://test' }))
vi.mock('./sat.js', () => ({ authenticateWithOpenLive: vi.fn(), getApiToken: vi.fn() }))

import { ApiError, type ApiOutput, type ApiStorageConnection, type TamsCaptureFlowStatus, type TamsDefaultsView } from './api'
import {
  ONE_TAMS_PER_PRODUCTION,
  emptyTamsOutputForm,
  expectedDelayMs,
  expectedDelayText,
  feedSourceCapped,
  feedSourceOptions,
  flowForFeed,
  flowIndicator,
  formFromTamsOutput,
  assignErrorMessage,
  segmentForDelay,
  tamsCreateInput,
  tamsPatchInput,
  tamsPickerConnections,
  tamsSettingsSummary,
  tamsSlotConflict,
  toggleFeedSource,
  validateTamsOutputForm,
  type TamsOutputForm,
} from './tamsOutput'

const TS = '2026-12-02T00:00:00.000Z'

function form(overrides: Partial<TamsOutputForm> = {}): TamsOutputForm {
  return { ...emptyTamsOutputForm, connectionId: 'stconn-t', ...overrides }
}

function output(overrides: Partial<ApiOutput> = {}): ApiOutput {
  return { id: 'out-t', name: 'Replay', outputType: 'tams', connectionId: 'stconn-t', tams: {}, createdAt: TS, updatedAt: TS, ...overrides }
}

describe('expectedDelayMs (spec §3.2 formula)', () => {
  it('matches the spec example: 1000 ms segments give 2.5 to 3.7 s', () => {
    // M = clamp(1000 + 400, 800, 3000) = 1400; low = 1000 + 100 + 1400; high = 2000 + 300 + 1400.
    expect(expectedDelayMs(1000)).toEqual({ low: 2500, high: 3700 })
  })

  it('changes at 500 ms (M = 900)', () => {
    expect(expectedDelayMs(500)).toEqual({ low: 1500, high: 2200 })
  })

  it('clamps M to 800 for short segments and to 3000 for long ones', () => {
    // 200 + 400 = 600 → 800.
    expect(expectedDelayMs(200)).toEqual({ low: 1100, high: 1500 })
    // 400 + 400 = 800, exactly the floor.
    expect(expectedDelayMs(400)).toEqual({ low: 1300, high: 1900 })
    // 2600 + 400 = 3000, exactly the ceiling.
    expect(expectedDelayMs(2600)).toEqual({ low: 5700, high: 8500 })
    // 10 000 + 400 → 3000.
    expect(expectedDelayMs(10_000)).toEqual({ low: 13_100, high: 23_300 })
  })

  it('formats the range in seconds with one decimal', () => {
    expect(expectedDelayText(expectedDelayMs(1000))).toBe('Expected replay delay ≈ 2.5 to 3.7 s')
    expect(expectedDelayText({ low: 1100, high: 1500 })).toBe('Expected replay delay ≈ 1.1 to 1.5 s')
  })

  it('uses the typed segment, else the instance default, and nothing while out of range', () => {
    expect(segmentForDelay({ segmentMs: '500' }, 1000)).toBe(500)
    expect(segmentForDelay({ segmentMs: '' }, 1000)).toBe(1000)
    expect(segmentForDelay({ segmentMs: '' }, undefined)).toBeNull()
    expect(segmentForDelay({ segmentMs: '150' }, 1000)).toBeNull()
    expect(segmentForDelay({ segmentMs: '1.5' }, 1000)).toBeNull()
  })
})

describe('TAMS output form', () => {
  const defaults: TamsDefaultsView = {
    defaults: { segmentMs: 1000, retentionS: 0, container: 'mpegts', videoBitrateKbps: 4000, maxInputs: 4 },
    ranges: { segmentMs: [200, 10000], retentionS: [30, 2592000], videoBitrateKbps: [500, 50000] },
    capability: { state: 'ok' },
  }

  it('needs a TAMS storage connection and values in range', () => {
    expect(validateTamsOutputForm(form({ connectionId: '' }), defaults)).toBe('Choose a TAMS storage connection')
    expect(validateTamsOutputForm(form(), defaults)).toBeNull()
    expect(validateTamsOutputForm(form({ segmentMs: '100' }), defaults)).toMatch(/^Segment length/)
    expect(validateTamsOutputForm(form({ retention: 'seconds', retentionS: '10' }), defaults)).toMatch(/^Rolling buffer/)
    expect(validateTamsOutputForm(form({ retention: 'seconds', retentionS: '14400' }), defaults)).toBeNull()
    expect(validateTamsOutputForm(form({ videoBitrateKbps: '60000' }), null)).toMatch(/^Video bitrate .* 500 to 50000/)
  })

  it('omits empty fields on create', () => {
    expect(tamsCreateInput(' Replay ', form())).toEqual({ name: 'Replay', outputType: 'tams', connectionId: 'stconn-t' })
    expect(tamsCreateInput('Replay', form({ segmentMs: '500', retention: 'all', container: 'mp4', videoBitrateKbps: '6000' }))).toEqual({
      name: 'Replay',
      outputType: 'tams',
      connectionId: 'stconn-t',
      tams: { segmentMs: 500, retentionS: 0, container: 'mp4', videoBitrateKbps: 6000 },
    })
    expect(tamsCreateInput('Replay', form({ retention: 'seconds', retentionS: '14400' })).tams).toEqual({ retentionS: 14400 })
  })

  it('seeds the edit form from the stored settings, so a default stays empty', () => {
    expect(formFromTamsOutput(output({ tams: {} }))).toEqual(form())
    expect(formFromTamsOutput(output({ tams: { segmentMs: 500, retentionS: 0 } }))).toEqual(form({ segmentMs: '500', retention: 'all' }))
    expect(formFromTamsOutput(output({ tams: { retentionS: 3600, container: 'mp4' } }))).toEqual(
      form({ retention: 'seconds', retentionS: '3600', container: 'mp4' }),
    )
  })

  it('sends only what changed on patch, and an emptied field as null', () => {
    const stored = output({ tams: { segmentMs: 500, container: 'mp4' } })
    expect(tamsPatchInput('Replay', stored, formFromTamsOutput(stored))).toEqual({})
    expect(tamsPatchInput('Replay', stored, { ...formFromTamsOutput(stored), segmentMs: '' })).toEqual({ tams: { segmentMs: null } })
    expect(tamsPatchInput('Replay', stored, { ...formFromTamsOutput(stored), container: '', videoBitrateKbps: '8000' })).toEqual({
      tams: { container: null, videoBitrateKbps: 8000 },
    })
    expect(tamsPatchInput('Replay 2', stored, { ...formFromTamsOutput(stored), connectionId: 'stconn-u' })).toEqual({
      name: 'Replay 2',
      connectionId: 'stconn-u',
    })
  })

  it('summarises the effective settings for the row', () => {
    expect(tamsSettingsSummary(output({ tamsEffective: { segmentMs: 1000, retentionS: 0, container: 'mpegts', videoBitrateKbps: 4000 } })))
      .toBe('1000 ms segments · keep all · MPEG-TS · 4000 kbps')
    expect(tamsSettingsSummary(output())).toBeNull()
  })

  it('offers only kind tams connections in the picker', () => {
    const all: ApiStorageConnection[] = [
      { id: 'default', kind: 's3', name: 'Default', endpoint: 'minio', region: '', useSsl: true, role: 'both', accessKey: 'AK', secretKeySet: true, isDefault: true, createdAt: null, updatedAt: null },
      { id: 'stconn-t', kind: 'tams', name: 'Replay store', gatewayUrl: 'https://g.example.com', authMode: 'static', modeOverridden: false, tokenSet: false, createdAt: TS, updatedAt: TS },
    ]
    expect(tamsPickerConnections(all).map((c) => c.id)).toEqual(['stconn-t'])
  })
})

describe('tamsSlotConflict (one TAMS output per production)', () => {
  const outputs = [
    output({ id: 'out-t1', name: 'Replay A' }),
    output({ id: 'out-t2', name: 'Replay B' }),
    output({ id: 'out-srt', name: 'SRT', outputType: 'mpegtssrt', connectionId: undefined, tams: undefined }),
  ]

  it('refuses a second TAMS output with the shared message', () => {
    expect(tamsSlotConflict(['out-t1', ''], 1, 'out-t2', outputs)).toBe(`${ONE_TAMS_PER_PRODUCTION} "Replay A" is already assigned.`)
  })

  it('allows replacing the TAMS output in its own slot, and other types', () => {
    expect(tamsSlotConflict(['out-t1'], 0, 'out-t2', outputs)).toBeNull()
    expect(tamsSlotConflict(['out-t1', ''], 1, 'out-srt', outputs)).toBeNull()
  })

  it("shows the server's message for a refused assignment", () => {
    const err = new ApiError('Only one TAMS output can be assigned to a production', 409)
    expect(assignErrorMessage(err)).toBe('Only one TAMS output can be assigned to a production')
  })
})

describe('feeds', () => {
  const names: Record<string, string> = { 'cam-1': 'Camera 1', 'cam-2': 'Camera 2', __test1__: 'Test pattern 1' }
  const nameOf = (id: string) => names[id] ?? id

  it('offers one checkbox per distinct assigned source, in pad order', () => {
    const options = feedSourceOptions(
      [
        { mixerInput: 'video_in_2', sourceId: 'cam-2' },
        { mixerInput: 'video_in_0', sourceId: 'cam-1' },
        { mixerInput: 'video_in_3', sourceId: '__test1__' },
        { mixerInput: 'video_in_1', sourceId: '__test1__' },
      ],
      nameOf,
    )
    expect(options).toEqual([
      { sourceId: 'cam-1', label: 'Camera 1 (input 1)', note: null },
      { sourceId: '__test1__', label: 'Test pattern 1 (inputs 2, 4)', note: 'lowest input is captured' },
      { sourceId: 'cam-2', label: 'Camera 2 (input 3)', note: null },
    ])
  })

  it('ticks and unticks a source without duplicates', () => {
    expect(toggleFeedSource(['a'], 'b', true)).toEqual(['a', 'b'])
    expect(toggleFeedSource(['a', 'b'], 'b', true)).toEqual(['a', 'b'])
    expect(toggleFeedSource(['a', 'b'], 'a', false)).toEqual(['b'])
  })

  it('disables the remaining sources once maxInputs are ticked', () => {
    const feeds = { program: true, sources: ['a', 'b'] }
    expect(feedSourceCapped(feeds, 'c', 2)).toBe(true)
    expect(feedSourceCapped(feeds, 'a', 2)).toBe(false)
    expect(feedSourceCapped(feeds, 'c', 3)).toBe(false)
    expect(feedSourceCapped(feeds, 'c', undefined)).toBe(false)
  })
})

describe('per-feed status (§8.5)', () => {
  function flow(overrides: Partial<TamsCaptureFlowStatus>): TamsCaptureFlowStatus {
    return {
      role: 'iso', sourceId: 'cam-1', mixerInput: 'video_in_0', tamsKey: 'k', label: 'Cam', tamsFlowId: null,
      lastSegmentEnd: null, lastSegmentAt: null, state: 'writing', lastError: null, ...overrides,
    }
  }
  const flows = [
    flow({ role: 'pgm', sourceId: null, mixerInput: null, state: 'starting' }),
    flow({ sourceId: 'cam-1', mixerInput: 'video_in_2', state: 'error', lastError: 'HTTP 503' }),
  ]

  it('matches pgm by role and a source by sourceId, not by pad', () => {
    expect(flowForFeed(flows, { role: 'pgm' })?.state).toBe('starting')
    expect(flowForFeed(flows, { role: 'iso', sourceId: 'cam-1' })?.mixerInput).toBe('video_in_2')
    expect(flowForFeed(flows, { role: 'iso', sourceId: 'cam-2' })).toBeUndefined()
    expect(flowForFeed(undefined, { role: 'pgm' })).toBeUndefined()
  })

  it('is green writing, amber starting/stalled, red error with lastError as tooltip', () => {
    expect(flowIndicator(flow({ state: 'writing' })).tone).toBe('green')
    expect(flowIndicator(flow({ state: 'starting' })).tone).toBe('amber')
    expect(flowIndicator(flow({ state: 'stalled' })).tone).toBe('amber')
    expect(flowIndicator(flow({ state: 'error', lastError: 'HTTP 503' }))).toEqual({
      tone: 'red', label: 'Error', title: 'Replay capture error: HTTP 503',
    })
  })
})
