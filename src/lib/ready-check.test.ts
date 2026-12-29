import { describe, expect, it, vi } from 'vitest'

// The helpers this module reuses import api.ts, which reads `window._env_` and
// the SAT auth on import; stub both for the node test environment.
vi.mock('./base.js', () => ({ BASE: 'http://test' }))
vi.mock('./sat.js', () => ({ authenticateWithOpenLive: vi.fn(), getApiToken: vi.fn().mockResolvedValue(null) }))
import type { ApiOutput } from '@/lib/api'
import { NOTHING_RECORDED, PROGRAM_NOT_SENT, readyCheck, readyVerdict, type ReadyCheckInput, type ReadyItem } from '@/lib/ready-check'

const TS = '2026-12-28T00:00:00.000Z'
const CAM1 = { id: 'cam-1', name: 'Cam 1', address: 'srt://cam1:9000?mode=caller', streamType: 'srt' as const }
const CAM2 = { id: 'cam-2', name: 'Cam 2', address: 'srt://cam2:9000?mode=caller', streamType: 'srt' as const }
const STREAM: ApiOutput = { id: 'out-srt', name: 'Main stream', outputType: 'mpegtssrt', url: 'srt://dest:9000', createdAt: TS, updatedAt: TS }
const ARCHIVE: ApiOutput = { id: 'out-rec', name: 'Archive', outputType: 'recording', createdAt: TS, updatedAt: TS }
const TAMS: ApiOutput = { id: 'out-tams', name: 'Media store', outputType: 'tams', createdAt: TS, updatedAt: TS }
const WHEP: ApiOutput = { id: 'out-whep', name: 'Viewer', outputType: 'whep', createdAt: TS, updatedAt: TS }

/** Ready apart from the recording note: two sources, one stream with an address. */
function input(over: { production?: Partial<ReadyCheckInput['production']> } & Partial<Omit<ReadyCheckInput, 'production'>> = {}): ReadyCheckInput {
  return {
    sources: [CAM1, CAM2],
    outputs: [STREAM, ARCHIVE, TAMS, WHEP],
    productions: [],
    ...over,
    production: {
      id: 'p1',
      sources: [{ sourceId: 'cam-1', mixerInput: 'video_in_0' }, { sourceId: 'cam-2', mixerInput: 'video_in_1' }],
      outputAssignments: [{ outputId: 'out-srt' }],
      ...over.production,
    },
  }
}

const keys = (items: ReadyItem[]) => items.map((i) => i.key)
const byKey = (items: ReadyItem[], key: string) => items.find((i) => i.key === key)

describe('readyCheck', () => {
  it('a complete production only has the recording note, and is ready', () => {
    const items = readyCheck(input())
    expect(items).toEqual([
      { key: 'nothing-recorded', level: 'note', message: NOTHING_RECORDED, target: 'outputs', action: 'Add recording' },
    ])
    expect(readyVerdict(items)).toEqual({ verdict: 'ready', text: 'Ready to start' })
  })

  describe('cannot start (what the backend refuses on activate)', () => {
    const running = { id: 'p2', name: 'Morning Show', status: 'active', outputAssignments: [{ outputId: 'out-srt' }] }

    it('an output already used by another running production', () => {
      const items = readyCheck(input({ productions: [running] }))
      expect(byKey(items, 'output-in-use:out-srt')).toEqual({
        key: 'output-in-use:out-srt', level: 'cannot-start', target: 'outputs', action: 'Change output',
        message: 'Main stream is already used by Morning Show, which is running',
      })
      expect(readyVerdict(items).verdict).toBe('cannot-start')
      expect(readyCheck(input({ productions: [{ ...running, status: 'activating' }] })).some((i) => i.level === 'cannot-start')).toBe(true)
    })

    it('not for a production that is not running, nor for this production itself', () => {
      expect(readyCheck(input({ productions: [{ ...running, status: 'inactive' }] })).some((i) => i.level === 'cannot-start')).toBe(false)
      expect(readyCheck(input({ productions: [{ ...running, id: 'p1' }] })).some((i) => i.level === 'cannot-start')).toBe(false)
    })

    it('not for WHEP and TAMS outputs, which the backend lets several productions share', () => {
      const shared = { ...running, outputAssignments: [{ outputId: 'out-whep' }, { outputId: 'out-tams' }] }
      const items = readyCheck(input({ productions: [shared], production: { outputAssignments: [{ outputId: 'out-srt' }, { outputId: 'out-whep' }, { outputId: 'out-tams' }] } }))
      expect(items.some((i) => i.level === 'cannot-start')).toBe(false)
    })

    it('fewer than two sources is a thing to check, not a refusal', () => {
      const items = readyCheck(input({ production: { sources: [] } }))
      expect(items.filter((i) => i.level === 'cannot-start')).toEqual([])
    })
  })

  describe('things to check', () => {
    it('no sources, or only one', () => {
      expect(byKey(readyCheck(input({ production: { sources: [] } })), 'too-few-sources')).toMatchObject({
        level: 'check', message: 'No sources yet. At least two are needed.', target: 'sources', action: 'Add source',
      })
      expect(byKey(readyCheck(input({ production: { sources: [{ sourceId: 'cam-1', mixerInput: 'video_in_0' }] } })), 'too-few-sources'))
        .toMatchObject({ message: 'Only 1 source. At least two are needed.' })
    })

    it('counts built-in sources, but not guest slots or deleted sources', () => {
      const builtIn = [{ sourceId: 'Whip', mixerInput: 'video_in_0' }, { sourceId: '__test1__', mixerInput: 'video_in_1' }]
      expect(keys(readyCheck(input({ production: { sources: builtIn } })))).not.toContain('too-few-sources')
      const guestAndDeleted = [
        { sourceId: 'cam-1', mixerInput: 'video_in_0' },
        { sourceId: 'gone', mixerInput: 'video_in_1' },
        { sourceId: 'Whip', mixerInput: 'video_in_15', returnFeed: { synced: 'program-minus' as const } },
      ]
      expect(keys(readyCheck(input({ production: { sources: guestAndDeleted } })))).toContain('too-few-sources')
    })

    it('a source without an address, once, only for types that take one', () => {
      const noAddress = { ...CAM2, address: ' ' }
      const html = { id: 'gfx', name: 'Scoreboard', address: '', streamType: 'html' as const }
      const clip = { id: 'clip', name: 'Intro', address: '', streamType: 'clip' as const }
      const items = readyCheck(input({
        sources: [CAM1, noAddress, html, clip],
        production: { sources: [
          { sourceId: 'cam-1', mixerInput: 'video_in_0' }, { sourceId: 'cam-2', mixerInput: 'video_in_1' },
          { sourceId: 'cam-2', mixerInput: 'video_in_2' }, { sourceId: 'gfx', mixerInput: 'video_in_3' }, { sourceId: 'clip', mixerInput: 'video_in_4' },
        ] },
      }))
      expect(items.filter((i) => i.key.startsWith('source-no-address'))).toEqual([
        { key: 'source-no-address:cam-2', level: 'check', message: 'Cam 2 has no address', target: 'sources', action: 'Check sources' },
        { key: 'source-no-address:gfx', level: 'check', message: 'Scoreboard has no address', target: 'sources', action: 'Check sources' },
      ])
    })

    it('the program is not sent anywhere: no outputs, or only recordings', () => {
      const expected = { key: 'no-stream-output', level: 'check', message: PROGRAM_NOT_SENT, target: 'outputs', action: 'Add output' }
      expect(byKey(readyCheck(input({ production: { outputAssignments: [] } })), 'no-stream-output')).toEqual(expected)
      expect(byKey(readyCheck(input({ production: { outputAssignments: [{ outputId: 'out-rec' }, { outputId: 'out-tams' }] } })), 'no-stream-output')).toEqual(expected)
      expect(keys(readyCheck(input({ production: { outputAssignments: [{ outputId: '__whep__' }] } })))).not.toContain('no-stream-output')
      expect(keys(readyCheck(input({ production: { outputAssignments: [{ outputId: 'out-whep' }] } })))).not.toContain('no-stream-output')
    })

    it('a stream output without an address or stream key', () => {
      const noUrl: ApiOutput = { ...STREAM, id: 'o1', name: 'Caller', url: '' }
      const noKey: ApiOutput = { ...STREAM, id: 'o2', name: 'YouTube', outputType: 'rtmp', url: undefined, rtmp: { platform: 'youtube', ingestUrl: 'rtmp://a', streamKeySet: false } }
      const custom: ApiOutput = { ...STREAM, id: 'o3', name: 'Custom', outputType: 'rtmp', url: undefined, rtmp: { platform: 'custom', ingestUrl: '', streamKeySet: true } }
      const fine: ApiOutput = { ...STREAM, id: 'o4', name: 'Twitch', outputType: 'rtmp', url: undefined, rtmp: { platform: 'twitch', ingestUrl: 'rtmp://t', streamKeySet: true } }
      const items = readyCheck(input({
        outputs: [noUrl, noKey, custom, fine],
        production: { outputAssignments: [{ outputId: 'o1' }, { outputId: 'o2' }, { outputId: 'o3' }, { outputId: 'o4' }] },
      }))
      expect(items.filter((i) => i.key.startsWith('output-no-')).map((i) => [i.key, i.message, i.target])).toEqual([
        ['output-no-address:o1', 'Caller has no address', 'outputs'],
        ['output-no-stream-key:o2', 'YouTube has no stream key', 'outputs'],
        ['output-no-address:o3', 'Custom has no address', 'outputs'],
      ])
    })

    it('a recording with nothing to record', () => {
      const off = { program: false }
      const empty = readyCheck(input({ production: { outputAssignments: [{ outputId: 'out-srt' }, { outputId: 'out-rec', feeds: off }] } }))
      expect(byKey(empty, 'recording-empty:out-rec')).toEqual({
        key: 'recording-empty:out-rec', level: 'check', message: 'Archive has nothing to record', target: 'sources', action: 'Choose sources',
      })
      // No feeds stored means the program is recorded.
      expect(keys(readyCheck(input({ production: { outputAssignments: [{ outputId: 'out-srt' }, { outputId: 'out-rec' }] } })))).not.toContain('recording-empty:out-rec')
      // A source recorded to S3 is something to record.
      expect(keys(readyCheck(input({ production: {
        outputAssignments: [{ outputId: 'out-srt' }, { outputId: 'out-rec', feeds: off }],
        sources: [{ sourceId: 'cam-1', mixerInput: 'video_in_0', record: 'transcode' }, { sourceId: 'cam-2', mixerInput: 'video_in_1' }],
      } })))).not.toContain('recording-empty:out-rec')
    })

    it('a TAMS output with nothing to record, counting only sources still on an input', () => {
      const tams = (feeds: { program: boolean; sources: string[] }) => readyCheck(input({ production: { outputAssignments: [{ outputId: 'out-srt' }, { outputId: 'out-tams', feeds }] } }))
      expect(keys(tams({ program: false, sources: [] }))).toContain('recording-empty:out-tams')
      expect(keys(tams({ program: false, sources: ['removed'] }))).toContain('recording-empty:out-tams')
      expect(keys(tams({ program: false, sources: ['cam-1'] }))).not.toContain('recording-empty:out-tams')
      expect(keys(tams({ program: true, sources: [] }))).not.toContain('recording-empty:out-tams')
    })
  })

  describe('note', () => {
    it('nothing will be recorded, only without a recording or TAMS output', () => {
      expect(keys(readyCheck(input()))).toContain('nothing-recorded')
      expect(keys(readyCheck(input({ production: { outputAssignments: [{ outputId: 'out-srt' }, { outputId: 'out-rec' }] } })))).not.toContain('nothing-recorded')
      expect(keys(readyCheck(input({ production: { outputAssignments: [{ outputId: 'out-srt' }, { outputId: 'out-tams' }] } })))).not.toContain('nothing-recorded')
    })
  })
})

describe('readyVerdict', () => {
  it('counts the things to check; a note alone is still ready', () => {
    expect(readyVerdict(readyCheck(input({ production: { outputAssignments: [] } })))).toEqual({ verdict: 'check', text: '1 thing to check' })
    expect(readyVerdict(readyCheck(input({ production: { outputAssignments: [], sources: [] } })))).toEqual({ verdict: 'check', text: '2 things to check' })
    expect(readyVerdict([])).toEqual({ verdict: 'ready', text: 'Ready to start' })
  })
})

describe('a source that was checked and is not sending (OL-120, #323)', () => {
  const at = '2026-12-29T10:00:00.000Z'
  it('is listed under Things to check, with what the check found', () => {
    const items = readyCheck(input({ sources: [{ ...CAM1, lastCheck: { result: 'waiting-for-connection', checkedAt: at } }, CAM2] }))
    expect(byKey(items, 'source-not-sending:cam-1')).toEqual({
      key: 'source-not-sending:cam-1', level: 'check', target: 'sources', action: 'Check sources',
      message: 'Cam 1 was checked and is not sending: waiting for the camera',
    })
    expect(readyVerdict(items)).toEqual({ verdict: 'check', text: '1 thing to check' })
    const unreachable = readyCheck(input({ sources: [CAM1, { ...CAM2, lastCheck: { result: 'unreachable', reason: 'no-connection', checkedAt: at } }] }))
    expect(byKey(unreachable, 'source-not-sending:cam-2')?.message).toBe('Cam 2 was checked and is not sending: cannot be reached')
  })

  it('not when the check found it sending, nor when it was never checked', () => {
    const items = readyCheck(input({ sources: [{ ...CAM1, lastCheck: { result: 'sending', video: null, checkedAt: at } }, CAM2] }))
    expect(keys(items).some((k) => k.startsWith('source-not-sending'))).toBe(false)
    expect(keys(readyCheck(input())).some((k) => k.startsWith('source-not-sending'))).toBe(false)
  })

  it('not for a source that is not in this production', () => {
    const other = { id: 'cam-9', name: 'Cam 9', address: 'srt://cam9', streamType: 'srt' as const, lastCheck: { result: 'unreachable' as const, checkedAt: at } }
    expect(keys(readyCheck(input({ sources: [CAM1, CAM2, other] }))).some((k) => k.startsWith('source-not-sending'))).toBe(false)
  })
})
