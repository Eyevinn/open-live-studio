import { describe, expect, it } from 'vitest'
import { PRODUCTION_PROPERTIES } from '@/lib/production-schema'
import { defaultSettingValues, savedSettingsSummary } from './savedSettings'

describe('savedSettingsSummary (OL-117d)', () => {
  it('says the picture, frame rate, AUX and PiP in words', () => {
    expect(savedSettingsSummary({ pgm_resolution: '1920x1080', pgm_framerate: '50/1', num_aux_buses: '4', num_pips: '1' }))
      .toBe('1080p, 50 fps, 4 AUX, 1 PiP')
  })

  it('leaves out AUX and PiP when there are none', () => {
    expect(savedSettingsSummary({ pgm_resolution: '1920x1080', pgm_framerate: '25/1', num_aux_buses: '0', num_pips: '0' }))
      .toBe('1080p, 25 fps')
  })

  it('calls 3840×2160 4K and uses the defaults for values that are not saved', () => {
    expect(savedSettingsSummary({ pgm_resolution: '3840x2160' })).toBe('4K, 25 fps, 2 AUX')
    expect(savedSettingsSummary({})).toBe('720p, 25 fps, 2 AUX')
  })

  it('shows a value it does not know as it is', () => {
    expect(savedSettingsSummary({ pgm_resolution: 'odd', pgm_framerate: '12/1' })).toBe('odd, 12/1, 2 AUX')
  })
})

describe('defaultSettingValues (OL-117d)', () => {
  it('has every configuration value at its default, as Classic', () => {
    const values = defaultSettingValues()
    expect(Object.keys(values).sort()).toEqual(PRODUCTION_PROPERTIES.map((p) => p.id).sort())
    for (const p of PRODUCTION_PROPERTIES) expect(values[p.id]).toBe(p.default)
  })
})
