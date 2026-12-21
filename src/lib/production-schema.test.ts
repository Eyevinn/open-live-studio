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
