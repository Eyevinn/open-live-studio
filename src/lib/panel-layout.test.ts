import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PANELS,
  DEFAULT_SIZES,
  MIN_SIZES,
  NEW_LOOK_LAYOUT_KEY,
  clampDelta,
  defaultLayout,
  loadLayout,
  moveDivider,
  parseLayout,
  resetPair,
  saveLayout,
} from './panel-layout'

describe('new-look panel layout (OL-108a, #325)', () => {
  it('uses the minimum sizes from #311', () => {
    expect(MIN_SIZES).toEqual({
      multiviewer: 320, pgm: 320, controller: 360, pip: 280, audio: 250, clip: 210, guests: 210, fx: 190,
      videoRow: 230, bottomRow: 270,
    })
  })

  it('is saved under its own key, not Classic\'s ol-studio-panels', () => {
    expect(NEW_LOOK_LAYOUT_KEY).not.toBe('ol-studio-panels')
    const store = new Map<string, string>()
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) } }
    const layout = { ...defaultLayout(), locked: true, sizes: { ...DEFAULT_SIZES, controller: 777 } }
    saveLayout(storage, layout)
    expect([...store.keys()]).toEqual([NEW_LOOK_LAYOUT_KEY])
    expect(loadLayout(storage)).toEqual(layout)
  })

  it('falls back to the defaults for missing, malformed or out-of-range values', () => {
    expect(parseLayout(null)).toEqual(defaultLayout())
    expect(parseLayout('not json')).toEqual(defaultLayout())
    expect(parseLayout('[1,2]')).toEqual(defaultLayout())
    const parsed = parseLayout(JSON.stringify({
      panels: { pip: true, audio: 'yes' },
      sizes: { controller: -5, audio: 'wide', pgm: 1e12, multiviewer: 640 },
      locked: 'true',
    }))
    expect(parsed.panels).toEqual({ ...DEFAULT_PANELS, pip: true })
    expect(parsed.sizes.controller).toBe(1)
    expect(parsed.sizes.audio).toBe(DEFAULT_SIZES.audio)
    expect(parsed.sizes.pgm).toBe(100_000)
    expect(parsed.sizes.multiviewer).toBe(640)
    expect(parsed.locked).toBe(false)
  })

  it('survives storage that throws', () => {
    const storage = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } }
    expect(loadLayout(storage)).toEqual(defaultLayout())
    expect(() => saveLayout(storage, defaultLayout())).not.toThrow()
  })

  describe('moveDivider', () => {
    const areas = [
      { id: 'controller' as const, px: 600 },
      { id: 'clip' as const, px: 320 },
      { id: 'audio' as const, px: 500 },
    ]

    it('moves the two neighbours and keeps the other areas at their current size', () => {
      expect(moveDivider(areas, 1, 50)).toEqual({ controller: 650, clip: 270, audio: 500 })
      expect(moveDivider(areas, 2, -20)).toEqual({ controller: 600, clip: 300, audio: 520 })
    })

    it('stops at the minimum sizes', () => {
      // clip may shrink to 210 → controller grows at most 110
      expect(moveDivider(areas, 1, 500)).toEqual({ controller: 710, clip: 210, audio: 500 })
      // controller may shrink to 360 → at most -240
      expect(moveDivider(areas, 1, -1000)).toEqual({ controller: 360, clip: 560, audio: 500 })
    })

    it('does nothing when neither side can give anything', () => {
      const atMin = [{ id: 'controller' as const, px: 360 }, { id: 'clip' as const, px: 210 }]
      expect(clampDelta(atMin[0]!, atMin[1]!, 40)).toBe(0)
      expect(moveDivider(atMin, 1, 40)).toBeNull()
      expect(moveDivider(atMin, 1, -40)).toBeNull()
      expect(moveDivider(areas, 1, 0)).toBeNull()
      expect(moveDivider(areas, 5, 10)).toBeNull()
    })
  })

  it('resetPair restores the default proportion of the two neighbours without changing their total', () => {
    const sizes = { ...DEFAULT_SIZES, multiviewer: 1500, pgm: 300, controller: 123 }
    const next = resetPair(sizes, 'multiviewer', 'pgm')
    expect(next.multiviewer).toBe(900)
    expect(next.pgm).toBe(900)
    expect(next.controller).toBe(123)
  })
})
