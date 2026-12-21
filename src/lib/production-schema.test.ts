import { describe, expect, it } from 'vitest'
import { PRODUCTION_PROPERTIES } from './production-schema'

function prop(id: string) {
  const p = PRODUCTION_PROPERTIES.find((x) => x.id === id)
  if (!p) throw new Error(`missing production property ${id}`)
  return p
}

// open-live leaves the Strom mixer at its 30 fps default when no frame rate is
// stored (and tams-flow parseFramerate() assumes 30), so the editor's fallback
// must match or it shows a frame rate the program is not running at (open-live#709).
describe('production-schema frame-rate defaults', () => {
  it.each(['pgm_framerate', 'multiview_framerate'])('%s defaults to 30/1', (id) => {
    expect(prop(id).default).toBe('30/1')
  })

  it.each(['pgm_framerate', 'multiview_framerate'])('%s default is one of its options', (id) => {
    const p = prop(id)
    expect(p.options?.map((o) => o.value)).toContain(p.default)
  })
})
