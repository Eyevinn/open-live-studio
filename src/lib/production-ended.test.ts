import { describe, expect, it } from 'vitest'
import { isStoppedOnError, parseProductionDeactivated, parseProductionStatus } from './production-ended'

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
  it('is true for an ended production with endedReason flow-error', () => {
    expect(isStoppedOnError({ status: 'ended', endedReason: 'flow-error' })).toBe(true)
  })

  it('is false while running or for other end reasons', () => {
    expect(isStoppedOnError({ status: 'active', endedReason: 'flow-error' })).toBe(false)
    expect(isStoppedOnError({ status: 'activating', endedReason: 'flow-error' })).toBe(false)
    expect(isStoppedOnError({ status: 'ended', endedReason: 'idle' })).toBe(false)
    expect(isStoppedOnError({ status: 'ended' })).toBe(false)
    expect(isStoppedOnError(undefined)).toBe(false)
  })
})
