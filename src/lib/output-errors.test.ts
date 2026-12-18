import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OutputError } from '@/lib/api'
import { useToastStore } from '@/store/toast.store'
import {
  outputErrorNotice,
  outputErrorTag,
  removeOutputErrorNotices,
  syncOutputErrorNotices,
} from './output-errors'

// Local 14:32, whatever the test machine's time zone.
const FIRST_AT = new Date(2026, 11, 17, 14, 32, 5).toISOString()

function entry(overrides: Partial<OutputError> = {}): OutputError {
  return {
    outputId: 'output-yt', outputType: 'rtmp', outputName: 'YouTube',
    mixerInput: null, sourceId: null, sourceName: null,
    state: 'error', firstAt: FIRST_AT, lastAt: FIRST_AT, count: 1,
    error: 'Could not write to resource.',
    ...overrides,
  }
}

class MemoryStorage {
  private items = new Map<string, string>()
  getItem(key: string): string | null { return this.items.get(key) ?? null }
  setItem(key: string, value: string): void { this.items.set(key, value) }
  removeItem(key: string): void { this.items.delete(key) }
  clear(): void { this.items.clear() }
}

const outputErrorToasts = () => useToastStore.getState().toasts.filter((t) => t.tag?.startsWith('output-error:'))

beforeEach(() => {
  vi.stubGlobal('sessionStorage', new MemoryStorage())
  useToastStore.setState({ toasts: [] })
})

afterEach(() => { vi.unstubAllGlobals() })

describe('outputErrorTag', () => {
  it("is output-error:<outputId>:<mixerInput ?? 'program'>:<firstAt>", () => {
    expect(outputErrorTag(entry())).toBe(`output-error:output-yt:program:${FIRST_AT}`)
    expect(outputErrorTag(entry({ mixerInput: 'video_in_3' }))).toBe(`output-error:output-yt:video_in_3:${FIRST_AT}`)
  })
})

describe('outputErrorNotice', () => {
  it('words each kind of part per spec §7 with local HH:MM', () => {
    expect(outputErrorNotice(entry()))
      .toBe("Output 'YouTube' reported an error at 14:32. The production is still running.")
    expect(outputErrorNotice(entry({ outputType: 'recording', outputName: 'Archive' })))
      .toBe("Recording 'Archive' reported an error at 14:32. The production is still running.")
    expect(outputErrorNotice(entry({ outputType: 'recording', outputName: 'Archive', mixerInput: 'video_in_2', sourceId: 's2', sourceName: 'Cam 2' })))
      .toBe("Recording of 'Cam 2' ('Archive') reported an error at 14:32. The production is still running.")
    expect(outputErrorNotice(entry({ outputType: 'tams', outputName: 'Replay' })))
      .toBe("TAMS capture 'Replay' (program) reported an error at 14:32. The production is still running.")
    expect(outputErrorNotice(entry({ outputType: 'tams', outputName: 'Replay', mixerInput: 'video_in_1', sourceId: 's1', sourceName: 'Cam 1' })))
      .toBe("TAMS capture 'Replay' (Cam 1) reported an error at 14:32. The production is still running.")
  })

  it("never says stopped, failed or lost for state 'error'", () => {
    for (const outputType of ['whep', 'mpegtssrt', 'efpsrt', 'rtmp', 'recording', 'tams'] as const) {
      for (const mixerInput of [null, 'video_in_1']) {
        expect(outputErrorNotice(entry({ outputType, mixerInput }))).not.toMatch(/stopped|failed|lost/i)
      }
    }
  })

  it("says 'has stopped' only for the reserved state 'stopped'", () => {
    expect(outputErrorNotice(entry({ state: 'stopped' })))
      .toBe("Output 'YouTube' has stopped. It stays off until the production is restarted.")
    expect(outputErrorNotice(entry({ state: 'stopped', outputType: 'recording', mixerInput: 'video_in_2', sourceName: 'Cam 2' })))
      .toBe("Recording of 'Cam 2' has stopped. It stays off until the production is restarted.")
  })
})

describe('syncOutputErrorNotices', () => {
  it('shows one persistent notice per failed part, with the error as detail', () => {
    syncOutputErrorNotices([entry(), entry({ outputId: 'output-rec', outputType: 'recording', outputName: 'Archive' })])
    const toasts = outputErrorToasts()
    expect(toasts).toHaveLength(2)
    expect(toasts[0]).toMatchObject({ persistent: true, variant: 'error', detail: 'Could not write to resource.' })
    expect(toasts.map((t) => t.message)).toEqual([
      "Output 'YouTube' reported an error at 14:32. The production is still running.",
      "Recording 'Archive' reported an error at 14:32. The production is still running.",
    ])
  })

  it('does not add a second notice for the snapshot or repeated frames', () => {
    syncOutputErrorNotices([entry()])
    syncOutputErrorNotices([entry({ count: 4, error: 'newer text' })])
    syncOutputErrorNotices([entry({ count: 9 })])
    expect(outputErrorToasts()).toHaveLength(1)
  })

  it('removes a notice whose entry left the list, and all of them on []', () => {
    const other = entry({ outputId: 'output-srt', outputType: 'mpegtssrt', outputName: 'SRT' })
    syncOutputErrorNotices([entry(), other])
    syncOutputErrorNotices([other])
    expect(outputErrorToasts().map((t) => t.tag)).toEqual([outputErrorTag(other)])
    syncOutputErrorNotices([])
    expect(outputErrorToasts()).toHaveLength(0)
  })

  it('keeps a notice the operator closed closed for this tab, but shows a new activation', () => {
    syncOutputErrorNotices([entry()])
    useToastStore.getState().dismissToast(outputErrorToasts()[0]!.id)
    expect(outputErrorToasts()).toHaveLength(0)
    syncOutputErrorNotices([entry()])
    expect(outputErrorToasts()).toHaveLength(0)
    const nextRun = new Date(2026, 11, 17, 15, 0, 0).toISOString()
    syncOutputErrorNotices([entry({ firstAt: nextRun, lastAt: nextRun })])
    expect(outputErrorToasts()).toHaveLength(1)
  })

  it('leaves other toasts alone', () => {
    useToastStore.getState().upsertToastByTag('guest-health:video_in_1', 'Guest 1: no audio', 'error', { persistent: true })
    syncOutputErrorNotices([entry()])
    syncOutputErrorNotices([])
    removeOutputErrorNotices()
    expect(useToastStore.getState().toasts.map((t) => t.tag)).toEqual(['guest-health:video_in_1'])
  })

  it('works without sessionStorage', () => {
    vi.stubGlobal('sessionStorage', undefined)
    syncOutputErrorNotices([entry()])
    useToastStore.getState().dismissToast(outputErrorToasts()[0]!.id)
    expect(outputErrorToasts()).toHaveLength(0)
  })
})
