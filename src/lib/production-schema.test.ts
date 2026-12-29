import { describe, expect, it } from 'vitest'
import { PRODUCTION_PROPERTIES } from './production-schema'

function prop(id: string) {
  const p = PRODUCTION_PROPERTIES.find((x) => x.id === id)
  if (!p) throw new Error(`missing production property ${id}`)
  return p
}

// open-live runs the program at 25/1 when no frame rate is stored
// (open-live#711, PM decision in open-live#710), so the editor's fallback must
// match or it shows a frame rate the program is not running at.
describe('production-schema frame-rate defaults', () => {
  it.each(['pgm_framerate', 'multiview_framerate'])('%s defaults to 25/1', (id) => {
    expect(prop(id).default).toBe('25/1')
  })

  it.each(['pgm_framerate', 'multiview_framerate'])('%s default is one of its options', (id) => {
    const p = prop(id)
    expect(p.options?.map((o) => o.value)).toContain(p.default)
  })
})

// Strom's WHEP output carries at most PGM + MON + 6 AUX audio tracks
// (studio#303), so the AUX Buses setting must not offer a value whose buses
// cannot all be monitored on the multiviewer / PGM panel.
describe('production-schema num_aux_buses options', () => {
  it('offers None, 1, 2, 4 and 6 only', () => {
    expect(prop('num_aux_buses').options).toEqual([
      { value: '0', label: 'None' },
      { value: '1', label: '1' },
      { value: '2', label: '2' },
      { value: '4', label: '4' },
      { value: '6', label: '6' },
    ])
  })

  it('default is one of its options', () => {
    const p = prop('num_aux_buses')
    expect(p.options?.map((o) => o.value)).toContain(p.default)
  })

  it('every option fits within the WHEP audio track limit (PGM + MON + AUX)', async () => {
    const { MAX_WHEP_AUDIO_TRACKS } = await import('./whep')
    for (const opt of prop('num_aux_buses').options ?? []) {
      expect(2 + Number(opt.value)).toBeLessThanOrEqual(MAX_WHEP_AUDIO_TRACKS)
    }
  })
})

// Multiviewer tiles (OL-116e, #331): open-live accepts only these two values
// (400 otherwise) and treats an absent value as standard (OL-121 spec §2.2).
describe('production-schema multiview_layout', () => {
  it('offers Standard and Large, Standard by default', () => {
    const p = prop('multiview_layout')
    expect(p.type).toBe('select')
    expect(p.options).toEqual([
      { value: 'standard', label: 'Standard' },
      { value: 'large', label: 'Large' },
    ])
    expect(p.default).toBe('standard')
  })
})
