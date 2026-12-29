import { describe, expect, it, vi } from 'vitest'

// api.ts reads `window._env_` and the SAT auth on import; stub both for the node test environment.
vi.mock('./base.js', () => ({ BASE: 'http://test' }))
vi.mock('./sat.js', () => ({ authenticateWithOpenLive: vi.fn(), getApiToken: vi.fn().mockResolvedValue(null) }))
import { ApiError, type SourceCheckResult } from '@/lib/api'
import {
  canCheckSource, checkErrorText, checkResultText, checkSummaryOf, checkedNotSending, formatFramerate, formatVideo,
  lastCheckText,
} from '@/lib/source-check'

const BASE = { sourceId: 'cam-1', checkedAt: '2026-12-29T10:00:00.000Z', durationMs: 2400 }

describe('formatFramerate', () => {
  it('reads GStreamer fractions', () => {
    expect(formatFramerate('50/1')).toBe('50 fps')
    expect(formatFramerate('30000/1001')).toBe('29.97 fps')
    expect(formatFramerate('25/1')).toBe('25 fps')
  })
  it('null when the caps give no rate', () => {
    expect(formatFramerate(null)).toBeNull()
    expect(formatFramerate('0/1')).toBeNull()
    expect(formatFramerate('nonsense')).toBeNull()
  })
})

describe('formatVideo', () => {
  it('picture size, frame rate and interlace', () => {
    expect(formatVideo({ width: 1920, height: 1080, framerate: '50/1', interlaced: false })).toBe('1920×1080, 50 fps')
    expect(formatVideo({ width: 1920, height: 1080, framerate: '25/1', interlaced: true })).toBe('1920×1080, 25 fps, interlaced')
    expect(formatVideo({ width: 1280, height: 720, framerate: null, interlaced: false })).toBe('1280×720, frame rate not known')
    expect(formatVideo(null)).toBe('No picture (sound only)')
  })
})

describe('canCheckSource', () => {
  it('SRT and EFP camera feeds only', () => {
    expect(canCheckSource('srt')).toBe(true)
    expect(canCheckSource('efp')).toBe(true)
    for (const t of ['whip', 'html', 'clip', 'test1', 'test2'] as const) expect(canCheckSource(t)).toBe(false)
  })
})

describe('checkResultText', () => {
  it('sending: picture size, frame rate and every audio track', () => {
    const r: SourceCheckResult = {
      ...BASE, result: 'sending', mode: 'caller', cleanup: 'done',
      video: { width: 1920, height: 1080, framerate: '50/1', interlaced: false },
      audioStreams: [{ index: 0, channels: 2 }, { index: 1, channels: 2 }],
    }
    expect(checkResultText(r)).toEqual({
      tone: 'on', title: 'Sending',
      detail: '1920×1080, 50 fps; 2 audio tracks: Stream 0 · 2 ch, Stream 1 · 2 ch.',
    })
  })

  it('sending sound only, and picture without sound', () => {
    const base = { ...BASE, result: 'sending' as const, mode: 'listener' as const, cleanup: 'done' as const }
    expect(checkResultText({ ...base, video: null, audioStreams: [{ index: 0 }] }).detail).toBe('No picture (sound only); 1 audio track: Stream 0.')
    expect(checkResultText({ ...base, video: { width: 1280, height: 720, framerate: '30000/1001', interlaced: false }, audioStreams: [] }).detail)
      .toBe('1280×720, 29.97 fps; no sound.')
  })

  it('waiting for the camera', () => {
    const t = checkResultText({ ...BASE, result: 'waiting-for-connection', mode: 'listener', cleanup: 'done' })
    expect(t.tone).toBe('warning')
    expect(t.title).toBe('Waiting for the camera')
    expect(t.detail).toMatch(/nothing arrived/)
  })

  it.each([
    ['no-connection', /Nothing came back from the camera/],
    ['no-media', /no picture or sound could be read/],
    ['flow-failed', /could not run the check/],
    ['strom-cannot-receive', /cannot receive this kind of address/],
    ['address-not-allowed', /address is not allowed/],
    ['passphrase-unreadable', /passphrase cannot be read/],
  ] as const)('cannot be reached, %s, with the reason', (reason, text) => {
    const t = checkResultText({ ...BASE, result: 'unreachable', mode: 'caller', reason, cleanup: 'done' })
    expect(t.tone).toBe('warning')
    expect(t.title).toBe('Cannot be reached')
    expect(t.detail).toMatch(text)
  })

  it('cannot be reached carries the media server detail', () => {
    const t = checkResultText({ ...BASE, result: 'unreachable', mode: 'listener', reason: 'strom-cannot-receive', detail: 'srt-listener-unsupported', cleanup: 'done' })
    expect(t.detail).toContain('(srt-listener-unsupported)')
  })

  it('not supported', () => {
    expect(checkResultText({ ...BASE, result: 'unsupported-type', streamType: 'efp' })).toEqual({
      tone: 'off', title: 'Not supported', detail: 'This type of source cannot be checked yet. Only SRT sources can.',
    })
  })

  it.each([
    ['live', 'The source is in Evening News, which is running, so it was not checked.'],
    ['address-in-use', 'Another source with the same address is in Evening News, which is running, so this one was not checked.'],
    ['checking', 'This source is already being checked. Try again in a moment.'],
    ['check-limit', 'Too many sources are being checked right now. Try again in a moment.'],
    ['production-starting', 'Evening News started with this source, so the check was stopped.'],
  ] as const)('busy, %s', (reason, detail) => {
    const t = checkResultText({ ...BASE, result: 'busy', reason, productionId: 'p1' }, (id) => (id === 'p1' ? 'Evening News' : undefined))
    expect(t).toEqual({ tone: 'off', title: 'Busy', detail })
  })

  it('busy names "a production" when it is not known', () => {
    expect(checkResultText({ ...BASE, result: 'busy', reason: 'live', productionId: 'gone' }).detail).toBe('The source is in a production, which is running, so it was not checked.')
  })
})

describe('lastCheck', () => {
  it('is kept for sending, waiting and unreachable only (spec §3)', () => {
    expect(checkSummaryOf({ ...BASE, result: 'sending', mode: 'caller', cleanup: 'done', video: null, audioStreams: [] }))
      .toEqual({ result: 'sending', video: null, checkedAt: BASE.checkedAt })
    expect(checkSummaryOf({ ...BASE, result: 'waiting-for-connection', mode: 'listener', cleanup: 'pending' }))
      .toEqual({ result: 'waiting-for-connection', checkedAt: BASE.checkedAt })
    expect(checkSummaryOf({ ...BASE, result: 'unreachable', mode: 'caller', reason: 'no-media', cleanup: 'done' }))
      .toEqual({ result: 'unreachable', reason: 'no-media', checkedAt: BASE.checkedAt })
    expect(checkSummaryOf({ ...BASE, result: 'busy', reason: 'live' })).toBeNull()
    expect(checkSummaryOf({ ...BASE, result: 'unsupported-type', streamType: 'efp' })).toBeNull()
  })

  it('is said in plain words', () => {
    expect(lastCheckText({ result: 'sending', video: { width: 1920, height: 1080, framerate: '50/1', interlaced: false }, checkedAt: BASE.checkedAt }))
      .toEqual({ tone: 'on', title: 'Sending', detail: '1920×1080, 50 fps.' })
    expect(lastCheckText({ result: 'waiting-for-connection', checkedAt: BASE.checkedAt }).title).toBe('Waiting for the camera')
    expect(lastCheckText({ result: 'unreachable', reason: 'no-connection', checkedAt: BASE.checkedAt }).detail).toMatch(/Nothing came back/)
  })

  it('a source is "checked and not sending" when it has a lastCheck that is not sending', () => {
    expect(checkedNotSending({})).toBe(false)
    expect(checkedNotSending({ lastCheck: { result: 'sending', checkedAt: BASE.checkedAt } })).toBe(false)
    expect(checkedNotSending({ lastCheck: { result: 'waiting-for-connection', checkedAt: BASE.checkedAt } })).toBe(true)
    expect(checkedNotSending({ lastCheck: { result: 'unreachable', reason: 'no-connection', checkedAt: BASE.checkedAt } })).toBe(true)
  })
})

describe('checkErrorText', () => {
  it('says what a failed request means', () => {
    expect(checkErrorText(new ApiError('Not found', 404))).toBe('This source no longer exists. Reload the page.')
    expect(checkErrorText(new ApiError('Too Many Requests', 429))).toBe('Too many checks in a short time. Wait a minute and try again.')
    expect(checkErrorText(new ApiError('Strom unavailable', 503))).toBe('The check could not run: Strom unavailable. Try again later.')
    expect(checkErrorText(new Error('Failed to fetch'))).toBe('The check could not run: Failed to fetch.')
  })
})
