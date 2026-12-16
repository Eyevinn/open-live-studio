import { describe, expect, it, vi } from 'vitest'

// Stub the browser-only modules api.ts imports so the real ApiError class can
// be loaded in the node test environment (as in srt.test.ts).
vi.mock('./base.js', () => ({ BASE: 'http://test' }))
vi.mock('./sat.js', () => ({ authenticateWithOpenLive: vi.fn(), getApiToken: vi.fn() }))

import { ApiError } from './api'
import {
  AUDIO_TRACKS_LIVE_MESSAGE,
  audioStreamLabel,
  MAX_AUDIO_TRACKS,
  audioTracksConflictMessage,
  editAudioTracksPatch,
  effectiveAudioTracks,
  initialAudioTrackRows,
  moveAudioTrackRow,
  newAudioTracksBody,
  nextAudioTrackRow,
  parseAudioTrackRows,
  type AudioTrackRow,
} from './audio-tracks'

const row = (stream: string | number, label = ''): AudioTrackRow => ({ stream: String(stream), label })

/** The backend 400s on these combinations (open-live#681 §9.1); no body may carry them. */
function expectValidShape(body: Record<string, unknown>) {
  if ('audioTracks' in body || 'audioTrackLabels' in body) expect(body).not.toHaveProperty('audioStreamIndex')
  if ('audioTrackLabels' in body) {
    expect(body).toHaveProperty('audioTracks')
    expect((body.audioTrackLabels as string[]).length).toBe((body.audioTracks as number[]).length)
  }
}

describe('effectiveAudioTracks / initialAudioTrackRows', () => {
  it('resolves audioTracks ?? [audioStreamIndex ?? 0]', () => {
    expect(effectiveAudioTracks({})).toEqual([0])
    expect(effectiveAudioTracks({ audioStreamIndex: 2 })).toEqual([2])
    expect(effectiveAudioTracks({ audioStreamIndex: 1, audioTracks: [1, 3] })).toEqual([1, 3])
  })

  it('starts with one row per stored track, labels included', () => {
    expect(initialAudioTrackRows({ audioStreamIndex: 2 })).toEqual([row(2)])
    expect(initialAudioTrackRows({ audioTracks: [0, 2], audioTrackLabels: ['Commentary', ''] }))
      .toEqual([row(0, 'Commentary'), row(2)])
    expect(initialAudioTrackRows({ audioTracks: [0, 2] })).toEqual([row(0), row(2)])
  })
})

describe('parseAudioTrackRows', () => {
  it('accepts 1–8 unique non-negative integers and trims labels', () => {
    expect(parseAudioTrackRows([row(' 1 ', ' English '), row(3)])).toEqual({ ok: true, tracks: [1, 3], labels: ['English', ''] })
  })

  it('rejects an empty list, more than 8, bad numbers, repeats and long labels', () => {
    expect(parseAudioTrackRows([]).ok).toBe(false)
    expect(parseAudioTrackRows(Array.from({ length: MAX_AUDIO_TRACKS + 1 }, (_, i) => row(i))).ok).toBe(false)
    for (const bad of ['', '-1', '1.5', 'abc']) expect(parseAudioTrackRows([row(bad)]).ok).toBe(false)
    expect(parseAudioTrackRows([row(1), row(1)])).toEqual({ ok: false, error: 'Each audio stream can be chosen only once.' })
    expect(parseAudioTrackRows([row(1, 'x'.repeat(65))]).ok).toBe(false)
    expect(parseAudioTrackRows([row(1, 'x'.repeat(64))]).ok).toBe(true)
  })

  it('accepts exactly 8 tracks', () => {
    expect(parseAudioTrackRows(Array.from({ length: 8 }, (_, i) => row(i))).ok).toBe(true)
  })
})

describe('editAudioTracksPatch (studio#286)', () => {
  it('sends nothing for an untouched single-stream source', () => {
    expect(editAudioTracksPatch([row(0)], {})).toEqual({ ok: true, body: {} })
    expect(editAudioTracksPatch([row(2)], { audioStreamIndex: 2 })).toEqual({ ok: true, body: {} })
  })

  it('keeps a single unlabelled track on audioStreamIndex, as before OL-91', () => {
    expect(editAudioTracksPatch([row(1)], { audioStreamIndex: 0 })).toEqual({ ok: true, body: { audioStreamIndex: 1 } })
    expect(editAudioTracksPatch([row(0)], { audioStreamIndex: 2 })).toEqual({ ok: true, body: { audioStreamIndex: 0 } })
  })

  it('sends audioTracks (and no audioStreamIndex) for several streams', () => {
    const r = editAudioTracksPatch([row(0), row(2)], { audioStreamIndex: 0 })
    expect(r).toEqual({ ok: true, body: { audioTracks: [0, 2] } })
    if (r.ok) expectValidShape(r.body)
  })

  it('sends the labels with the list, in strip order, empty ones included', () => {
    const r = editAudioTracksPatch([row(2, 'English'), row(0)], {})
    expect(r).toEqual({ ok: true, body: { audioTracks: [2, 0], audioTrackLabels: ['English', ''] } })
    if (r.ok) expectValidShape(r.body)
  })

  it('sends audioTracks for a single labelled track', () => {
    expect(editAudioTracksPatch([row(1, 'Commentary')], {})).toEqual({ ok: true, body: { audioTracks: [1], audioTrackLabels: ['Commentary'] } })
  })

  it('sends nothing when the stored list and labels are unchanged', () => {
    const stored = { audioStreamIndex: 0, audioTracks: [0, 2], audioTrackLabels: ['A', 'B'] }
    expect(editAudioTracksPatch([row(0, 'A'), row(2, 'B')], stored)).toEqual({ ok: true, body: {} })
    expect(editAudioTracksPatch([row(0), row(2)], { audioTracks: [0, 2] })).toEqual({ ok: true, body: {} })
  })

  it('resends the same list with new labels for a labels-only edit (allowed while live)', () => {
    const stored = { audioStreamIndex: 0, audioTracks: [0, 2], audioTrackLabels: ['A', 'B'] }
    expect(editAudioTracksPatch([row(0, 'A'), row(2, 'Crowd')], stored))
      .toEqual({ ok: true, body: { audioTracks: [0, 2], audioTrackLabels: ['A', 'Crowd'] } })
  })

  it('clears stored labels by sending the list without audioTrackLabels', () => {
    const stored = { audioTracks: [0, 2], audioTrackLabels: ['A', 'B'] }
    expect(editAudioTracksPatch([row(0), row(2)], stored)).toEqual({ ok: true, body: { audioTracks: [0, 2] } })
  })

  it('goes back to a single stream with audioStreamIndex alone (clears the stored list)', () => {
    const stored = { audioStreamIndex: 0, audioTracks: [0, 2], audioTrackLabels: ['A', 'B'] }
    expect(editAudioTracksPatch([row(2)], stored)).toEqual({ ok: true, body: { audioStreamIndex: 2 } })
  })

  it('reorders by sending the new order', () => {
    expect(editAudioTracksPatch([row(2), row(0)], { audioTracks: [0, 2] })).toEqual({ ok: true, body: { audioTracks: [2, 0] } })
  })

  it('returns the validation error instead of a body', () => {
    expect(editAudioTracksPatch([row(1), row(1)], {}).ok).toBe(false)
    expect(editAudioTracksPatch([row('')], {}).ok).toBe(false)
  })

  it('never produces a body the backend 400s on', () => {
    const cases: [AudioTrackRow[], Parameters<typeof editAudioTracksPatch>[1]][] = [
      [[row(0)], {}], [[row(3)], {}], [[row(0), row(1)], {}], [[row(1, 'x')], { audioStreamIndex: 1 }],
      [[row(1)], { audioTracks: [1, 2] }], [[row(1), row(2)], { audioTracks: [1, 2], audioTrackLabels: ['a', 'b'] }],
    ]
    for (const [rows, stored] of cases) {
      const r = editAudioTracksPatch(rows, stored)
      expect(r.ok).toBe(true)
      if (r.ok) expectValidShape(r.body)
    }
  })
})

describe('newAudioTracksBody (studio#244, studio#286)', () => {
  it('sends nothing for stream 0 or a blank field (absent means 0)', () => {
    expect(newAudioTracksBody('srt', [row(0)])).toEqual({ ok: true, body: {} })
    expect(newAudioTracksBody('srt', [row('')])).toEqual({ ok: true, body: {} })
    expect(newAudioTracksBody('srt', [row('  ')])).toEqual({ ok: true, body: {} })
  })

  it('sends audioStreamIndex for one other unlabelled stream', () => {
    expect(newAudioTracksBody('srt', [row(' 3 ')])).toEqual({ ok: true, body: { audioStreamIndex: 3 } })
  })

  it('sends audioTracks and labels for several streams', () => {
    expect(newAudioTracksBody('srt', [row(0, 'Program'), row(1, 'Commentary')]))
      .toEqual({ ok: true, body: { audioTracks: [0, 1], audioTrackLabels: ['Program', 'Commentary'] } })
    expect(newAudioTracksBody('srt', [row(0), row(1)])).toEqual({ ok: true, body: { audioTracks: [0, 1] } })
  })

  it('rejects an invalid stream', () => {
    expect(newAudioTracksBody('srt', [row('-1')]).ok).toBe(false)
    expect(newAudioTracksBody('srt', [row('1.5')]).ok).toBe(false)
    expect(newAudioTracksBody('srt', [row(0), row('')]).ok).toBe(false)
  })

  it('never sends audio fields for types without stream selection', () => {
    for (const t of ['efp', 'whip', 'test1', 'test2', 'html', 'clip'] as const) {
      expect(newAudioTracksBody(t, [row(2), row(3)])).toEqual({ ok: true, body: {} })
    }
  })
})

describe('row helpers', () => {
  it('nextAudioTrackRow picks the first unused discovered stream, else the lowest unused index', () => {
    expect(nextAudioTrackRow([row(0), row(1)])).toEqual(row(2))
    expect(nextAudioTrackRow([row(1)])).toEqual(row(0))
    expect(nextAudioTrackRow([row(0)], [0, 3, 5])).toEqual(row(3))
    expect(nextAudioTrackRow([row(0), row(3)], [0, 3])).toEqual(row(1))
  })

  it('moveAudioTrackRow moves within bounds only', () => {
    const rows = [row(0, 'a'), row(1, 'b'), row(2, 'c')]
    expect(moveAudioTrackRow(rows, 2, -1).map((r) => r.label)).toEqual(['a', 'c', 'b'])
    expect(moveAudioTrackRow(rows, 0, 1).map((r) => r.label)).toEqual(['b', 'a', 'c'])
    expect(moveAudioTrackRow(rows, 0, -1)).toEqual(rows)
    expect(moveAudioTrackRow(rows, 2, 1)).toEqual(rows)
  })
})

describe('audioTracksConflictMessage', () => {
  it('maps the backend track-list 409 to "stop the production first"', () => {
    const err = new ApiError(
      'Source audio tracks cannot be changed while in use by active production "Live"; deactivate it first', 409, {},
    )
    expect(audioTracksConflictMessage(err)).toBe(AUDIO_TRACKS_LIVE_MESSAGE)
    expect(AUDIO_TRACKS_LIVE_MESSAGE).toMatch(/stop the production first/i)
    // Edit Source cannot open for a live non-clip source, so no "labels can still be changed" (studio#290).
    expect(AUDIO_TRACKS_LIVE_MESSAGE).not.toMatch(/labels/i)
  })

  it('leaves other 409s and other errors alone', () => {
    expect(audioTracksConflictMessage(new ApiError('Source auth cannot be changed while in use by active production "Live"', 409, {}))).toBeNull()
    expect(audioTracksConflictMessage(new ApiError('Port 9000 is already held', 409, {}))).toBeNull()
    expect(audioTracksConflictMessage(new ApiError('audioTracks must not list an audio stream twice', 400, {}))).toBeNull()
    expect(audioTracksConflictMessage(new Error('network'))).toBeNull()
  })
})

describe('audioStreamLabel', () => {
  it('shows the stream number, codec, channel count and language, leaving out missing parts', () => {
    expect(audioStreamLabel({ index: 1, codec: 'aac', channels: 2, language: 'eng' })).toBe('Stream 1 · aac · 2 ch · eng')
    expect(audioStreamLabel({ index: 0 })).toBe('Stream 0')
    expect(audioStreamLabel({ index: 3, channels: 6 })).toBe('Stream 3 · 6 ch')
  })
})
