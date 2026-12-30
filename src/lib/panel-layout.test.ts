import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PANELS,
  DEFAULT_SIZES,
  MIN_SIZES,
  dividerRange,
  NEW_LOOK_LAYOUT_KEY,
  READY_LAYOUTS,
  applyReadyLayout,
  clampDelta,
  defaultLayout,
  layoutSizes,
  loadLayout,
  moveDivider,
  parseLayout,
  readyLayout,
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

    it('uses larger minimums when a split passes them (the bottom row with the PGM row on, OL-134 #399)', () => {
      const rows = [{ id: 'videoRow' as const, px: 400 }, { id: 'bottomRow' as const, px: 300 }]
      const mins = { ...MIN_SIZES, bottomRow: 371 }
      // Without the override the bottom row may shrink to 270; with it, not below 371 (here it is already lower).
      expect(dividerRange(rows[0]!, rows[1]!)).toEqual([-170, 30])
      expect(dividerRange(rows[0]!, rows[1]!, mins)).toEqual([-170, 0])
      expect(moveDivider(rows, 1, 20, mins)).toBeNull()
      expect(moveDivider(rows, 1, -20, mins)).toEqual({ videoRow: 380, bottomRow: 320 })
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

describe('ready-made layouts (OL-108b, #326)', () => {
  const on = (id: Parameters<typeof readyLayout>[0]) =>
    Object.entries(readyLayout(id).panels).filter(([, v]) => v).map(([k]) => k).sort()

  it('offers Solo operator, Vision, Audio and All panels under stable ids', () => {
    expect(READY_LAYOUTS.map((l) => [l.id, l.label])).toEqual([
      ['solo', 'Solo operator'], ['vision', 'Vision'], ['audio', 'Audio'], ['all', 'All panels'],
    ])
  })

  it('shows the panels listed in #311', () => {
    expect(on('solo')).toEqual(['audio', 'clip', 'controller', 'guests', 'multiviewer'])
    expect(on('vision')).toEqual(['clip', 'controller', 'multiviewer', 'pgm', 'pip'])
    expect(on('audio')).toEqual(['audio', 'controller', 'multiviewer', 'pgm'])
    expect(on('all')).toEqual(['audio', 'clip', 'controller', 'fx', 'guests', 'multiviewer', 'pgm', 'pip'])
  })

  it('Solo operator, Vision and Audio fit a 1440 px window without sideways scrolling', () => {
    // 60 px nav bar, 12 px padding each side of the bottom row, 8 px per divider.
    const available = 1440 - 60 - 24
    for (const id of ['solo', 'vision', 'audio'] as const) {
      const shown = (['controller', 'fx', 'clip', 'guests', 'pip', 'audio'] as const).filter((k) => readyLayout(id).panels[k])
      const needed = shown.reduce((sum, k) => sum + MIN_SIZES[k], 0) + 8 * (shown.length - 1)
      expect(needed, id).toBeLessThanOrEqual(available)
    }
  })

  it('choosing a layout sets its panels and sizes and keeps the lock', () => {
    const next = applyReadyLayout({ ...defaultLayout(), locked: true }, 'vision')
    expect(next).toEqual({ panels: readyLayout('vision').panels, sizes: readyLayout('vision').sizes, locked: true, layoutId: 'vision' })
  })

  it('Reset sizes are the chosen layout\'s, or the starting sizes before one is chosen', () => {
    expect(layoutSizes(null)).toEqual(DEFAULT_SIZES)
    expect(layoutSizes('audio')).toEqual(readyLayout('audio').sizes)
  })

  it('saves the chosen layout, and ignores an unknown one', () => {
    expect(defaultLayout().layoutId).toBeNull()
    expect(parseLayout(JSON.stringify({ layoutId: 'audio' })).layoutId).toBe('audio')
    expect(parseLayout(JSON.stringify({ layoutId: 'broadcast' })).layoutId).toBeNull()
    expect(parseLayout(JSON.stringify({ layoutId: 7 })).layoutId).toBeNull()
  })
})
