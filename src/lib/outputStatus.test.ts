import { describe, expect, it } from 'vitest'
import type { OutputError } from '@/lib/api'
import type { Production } from '@/store/productions.store'
import { outputErrorPart, plainOutputStatus } from './outputStatus'

const TS = '2026-12-29T10:00:00.000Z'
function production(id: string, outputIds: string[], status: Production['status'], outputErrors?: OutputError[]): Production {
  return { id, name: id, status, sources: [], graphicAssignments: [], outputAssignments: outputIds.map((outputId) => ({ outputId })), outputErrors } as Production
}
function err(outputId: string, error = 'boom'): OutputError {
  return { outputId, outputType: 'mpegtssrt', outputName: 'x', mixerInput: null, sourceId: null, sourceName: null, state: 'error', firstAt: TS, lastAt: TS, count: 1, error }
}

describe('plainOutputStatus (OL-117b)', () => {
  it('is Not used when no production uses the output', () => {
    expect(plainOutputStatus({ id: 'o1' }, [production('p1', ['o2'], 'active')]).status).toBe('not-used')
  })

  it('is Not running when the productions that use it are not running (activating included)', () => {
    expect(plainOutputStatus({ id: 'o1' }, [production('p1', ['o1'], 'inactive'), production('p2', ['o1'], 'activating')]).status).toBe('not-running')
    // `down` is what every output of a stopped production reads: not a Problem.
    expect(plainOutputStatus({ id: 'o1', status: 'down' }, [production('p1', ['o1'], 'ended')]).status).toBe('not-running')
  })

  it('is Running in a running production without errors', () => {
    expect(plainOutputStatus({ id: 'o1', status: 'healthy' }, [production('p1', ['o1'], 'active')])).toEqual({ status: 'running', errors: [] })
  })

  it('is a Problem with the errors of this output only, from running productions only', () => {
    const view = plainOutputStatus({ id: 'o1' }, [
      production('p1', ['o1', 'o2'], 'active', [err('o1', 'a'), err('o2', 'b')]),
      production('p2', ['o1'], 'inactive', [err('o1', 'stale')]),
    ])
    expect(view.status).toBe('problem')
    expect(view.errors.map((e) => e.error)).toEqual(['a'])
  })

  it('is a Problem when the backend says degraded, even before the error text arrives', () => {
    expect(plainOutputStatus({ id: 'o1', status: 'degraded' }, [production('p1', ['o1'], 'active')])).toEqual({ status: 'problem', errors: [] })
  })

  it('names the failed part: the program feed or the input', () => {
    expect(outputErrorPart({ mixerInput: null, sourceName: null })).toBe('Program')
    expect(outputErrorPart({ mixerInput: 'video_in_2', sourceName: 'Cam 2' })).toBe('Cam 2')
    expect(outputErrorPart({ mixerInput: 'video_in_2', sourceName: null })).toBe('video_in_2')
  })
})
