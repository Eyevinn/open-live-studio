import { describe, expect, it } from 'vitest'
import { isStoppedOnError, parseOutputErrors, parseProductionDeactivated, parseProductionStatus, readActivationError } from './production-ended'

describe('parseProductionDeactivated', () => {
  it("maps endedReason 'flow-error' to kind 'error' with the error detail", () => {
    expect(parseProductionDeactivated({ type: 'PRODUCTION_DEACTIVATED', endedReason: 'flow-error', error: 'qtdemux: not-negotiated' }))
      .toEqual({ kind: 'error', endedReason: 'flow-error', error: 'qtdemux: not-negotiated' })
  })

  it('leaves the error out when it is missing, blank or not a string', () => {
    expect(parseProductionDeactivated({ endedReason: 'flow-error' }).error).toBeUndefined()
    expect(parseProductionDeactivated({ endedReason: 'flow-error', error: '  ' }).error).toBeUndefined()
    expect(parseProductionDeactivated({ endedReason: 'flow-error', error: 42 }).error).toBeUndefined()
  })

  it("maps endedReason 'flow-lost' to kind 'error'", () => {
    expect(parseProductionDeactivated({ type: 'PRODUCTION_DEACTIVATED', endedReason: 'flow-lost' }))
      .toEqual({ kind: 'error', endedReason: 'flow-lost', error: undefined })
  })

  it('keeps idle deactivations idle, by endedReason, reason or autoDeactivated', () => {
    expect(parseProductionDeactivated({ endedReason: 'idle' })).toEqual({ kind: 'idle', endedReason: 'idle' })
    expect(parseProductionDeactivated({ reason: 'idle' }).kind).toBe('idle')
    expect(parseProductionDeactivated({ autoDeactivated: true }).kind).toBe('idle')
  })

  it('treats an explicit or unknown deactivation as external, never as an error', () => {
    expect(parseProductionDeactivated({ endedReason: 'deactivated' })).toEqual({ kind: 'external', endedReason: 'deactivated' })
    expect(parseProductionDeactivated({})).toEqual({ kind: 'external', endedReason: undefined })
    expect(parseProductionDeactivated({ error: 'ignored without flow-error' })).toEqual({ kind: 'external', endedReason: undefined })
  })
})

describe('parseProductionStatus', () => {
  it('reads a known status for this production', () => {
    expect(parseProductionStatus({ productionId: 'p1', status: 'ended' }, 'p1')).toBe('ended')
    expect(parseProductionStatus({ status: 'active' }, 'p1')).toBe('active')
  })

  it('ignores another production and unknown statuses', () => {
    expect(parseProductionStatus({ productionId: 'p2', status: 'ended' }, 'p1')).toBeNull()
    expect(parseProductionStatus({ productionId: 'p1', status: 'exploded' }, 'p1')).toBeNull()
  })
})

describe('isStoppedOnError', () => {
  it('is true for an ended production with endedReason flow-error or flow-lost', () => {
    expect(isStoppedOnError({ status: 'ended', endedReason: 'flow-error' })).toBe(true)
    expect(isStoppedOnError({ status: 'ended', endedReason: 'flow-lost' })).toBe(true)
  })

  it('is false while running or for other end reasons', () => {
    expect(isStoppedOnError({ status: 'active', endedReason: 'flow-error' })).toBe(false)
    expect(isStoppedOnError({ status: 'activating', endedReason: 'flow-error' })).toBe(false)
    expect(isStoppedOnError({ status: 'ended', endedReason: 'idle' })).toBe(false)
    expect(isStoppedOnError({ status: 'ended' })).toBe(false)
    expect(isStoppedOnError(undefined)).toBe(false)
  })
})

describe('parseOutputErrors', () => {
  const ENTRY = {
    outputId: 'output-1f', outputType: 'rtmp', outputName: 'YouTube',
    mixerInput: null, sourceId: null, sourceName: null,
    state: 'error', firstAt: '2026-12-17T14:32:05.120Z', lastAt: '2026-12-17T14:32:09.870Z', count: 3,
    error: 'Could not write to resource. (rtmp://a.rtmp.youtube.com/[REDACTED])',
  }

  it('reads a well-formed entry as sent', () => {
    expect(parseOutputErrors({ type: 'PRODUCTION_STATUS', outputErrors: [ENTRY] })).toEqual([ENTRY])
  })

  it('is null when the field is absent or not an array, [] when empty', () => {
    expect(parseOutputErrors({ type: 'PRODUCTION_STATUS', status: 'active' })).toBeNull()
    expect(parseOutputErrors({ outputErrors: 'nope' })).toBeNull()
    expect(parseOutputErrors({ outputErrors: [] })).toEqual([])
  })

  it('skips malformed entries and keeps the good ones', () => {
    const bad = [
      null, 42, 'x', [],
      { ...ENTRY, outputId: '' },
      { ...ENTRY, outputId: 7 },
      { ...ENTRY, outputType: 'carrier-pigeon' },
      { ...ENTRY, outputName: undefined },
      { ...ENTRY, firstAt: 'yesterday' },
      { ...ENTRY, firstAt: undefined },
      { ...ENTRY, mixerInput: 3 },
      { ...ENTRY, sourceName: {} },
    ]
    const good = { ...ENTRY, outputId: 'output-2', outputType: 'recording', mixerInput: 'video_in_3', sourceId: 's3', sourceName: 'Cam 3' }
    expect(parseOutputErrors({ outputErrors: [...bad, good] })).toEqual([good])
  })

  it("reads an unknown state as 'error' and fills optional fields", () => {
    const [e] = parseOutputErrors({ outputErrors: [{
      outputId: 'o', outputType: 'whep', outputName: 'Web', firstAt: ENTRY.firstAt, state: 'exploded',
    }] }) ?? []
    expect(e).toEqual({
      outputId: 'o', outputType: 'whep', outputName: 'Web', mixerInput: null, sourceId: null, sourceName: null,
      state: 'error', firstAt: ENTRY.firstAt, lastAt: ENTRY.firstAt, count: 1, error: '',
    })
  })

  it("keeps 'stopped'", () => {
    expect(parseOutputErrors({ outputErrors: [{ ...ENTRY, state: 'stopped' }] })?.[0]?.state).toBe('stopped')
  })

  it('keeps one entry per (outputId, mixerInput)', () => {
    const again = { ...ENTRY, error: 'later' }
    const input = { ...ENTRY, mixerInput: 'video_in_1', sourceId: 's1', sourceName: 'Cam 1' }
    expect(parseOutputErrors({ outputErrors: [ENTRY, again, input] })).toEqual([ENTRY, input])
  })
})

describe('readActivationError (studio#394)', () => {
  it('reads a trimmed activationError string', () => {
    expect(readActivationError({ activationError: '  cefsrc missing ' })).toBe('cefsrc missing')
  })

  it('is undefined when the backend does not send one, or sends a blank or non-string value', () => {
    expect(readActivationError({})).toBeUndefined()
    expect(readActivationError({ activationError: '   ' })).toBeUndefined()
    expect(readActivationError({ activationError: 42 })).toBeUndefined()
    expect(readActivationError(null)).toBeUndefined()
  })
})
