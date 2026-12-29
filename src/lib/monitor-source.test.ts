import { describe, expect, it } from 'vitest'
import { monitorSource, monitorSourceText } from './monitor-source'

const ELS = [
  { elementId: 'main', label: 'MAIN' },
  { elementId: 'ch1', label: 'Cam 1' },
  { elementId: 'ch2', label: 'Cam 2' },
]

describe('monitorSource (OL-111b)', () => {
  it('is Main with no channel on PFL or AFL', () => {
    expect(monitorSourceText(monitorSource(ELS, {}, {}))).toBe('= Main')
    expect(monitorSourceText(monitorSource(ELS, { ch1: false }, { ch2: false }))).toBe('= Main')
  })

  it('names the one channel on PFL or AFL', () => {
    expect(monitorSourceText(monitorSource(ELS, { ch1: true }, {}))).toBe('Cam 1')
    expect(monitorSourceText(monitorSource(ELS, {}, { ch2: true }))).toBe('Cam 2')
  })

  it('counts several channels', () => {
    expect(monitorSourceText(monitorSource(ELS, { ch1: true }, { ch2: true }))).toBe('2 channels')
  })

  it('ignores PFL/AFL left on an element that is gone', () => {
    expect(monitorSourceText(monitorSource(ELS, { gone: true }, {}))).toBe('= Main')
  })
})
