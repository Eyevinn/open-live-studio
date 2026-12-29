import { describe, expect, it } from 'vitest'
import {
  POP_OUT_AUTO_HIDE_KEY,
  POP_OUT_PANELS,
  POP_OUT_TIMEOUT_MS,
  applyPopOutMessage,
  isPopOutPanel,
  loadPopOutAutoHide,
  parsePopOutMessage,
  popOutUrl,
  poppedOutPanels,
  prunePopOuts,
  savePopOutAutoHide,
  visiblePanels,
  type PopOutPresence,
} from './pop-out'

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v) },
    data,
  }
}

describe('pop-out panels and address (OL-114, #317)', () => {
  it('offers all eight panels, Clips, Guests and Looks included', () => {
    expect([...POP_OUT_PANELS].sort()).toEqual(['audio', 'clip', 'controller', 'fx', 'guests', 'multiviewer', 'pgm', 'pip'])
    expect(isPopOutPanel('clip')).toBe(true)
    expect(isPopOutPanel('nope')).toBe(false)
    expect(isPopOutPanel(undefined)).toBe(false)
  })

  it('opens in the new look', () => {
    expect(popOutUrl('fx', 'p1')).toBe('/pane/fx?production=p1&look=new')
  })
})

describe('pop-out messages', () => {
  it('accepts only well-formed messages', () => {
    expect(parsePopOutMessage({ type: 'query' })).toEqual({ type: 'query' })
    expect(parsePopOutMessage({ type: 'opened', windowId: 'w', panel: 'audio' })).toEqual({ type: 'opened', windowId: 'w', panel: 'audio' })
    expect(parsePopOutMessage({ type: 'opened', windowId: 'w', panel: 'mixer' })).toBeNull()
    expect(parsePopOutMessage({ type: 'opened', panel: 'audio' })).toBeNull()
    expect(parsePopOutMessage('opened')).toBeNull()
    expect(parsePopOutMessage(null)).toBeNull()
  })

  it('tracks open windows, forgets closed ones, and drops those that stop answering', () => {
    let p: PopOutPresence = {}
    p = applyPopOutMessage(p, { type: 'opened', windowId: 'a', panel: 'audio' }, 0)
    p = applyPopOutMessage(p, { type: 'opened', windowId: 'b', panel: 'controller' }, 0)
    expect([...poppedOutPanels(p)].sort()).toEqual(['audio', 'controller'])

    p = applyPopOutMessage(p, { type: 'closed', windowId: 'b', panel: 'controller' }, 1000)
    expect([...poppedOutPanels(p)]).toEqual(['audio'])
    expect(applyPopOutMessage(p, { type: 'closed', windowId: 'zzz', panel: 'pgm' }, 1000)).toBe(p)

    p = applyPopOutMessage(p, { type: 'heartbeat', windowId: 'a', panel: 'audio' }, 5000)
    expect(prunePopOuts(p, 5000 + POP_OUT_TIMEOUT_MS)).toBe(p)
    expect(poppedOutPanels(prunePopOuts(p, 5001 + POP_OUT_TIMEOUT_MS)).size).toBe(0)
  })
})

describe('auto-hide setting', () => {
  it('is on unless turned off, and is remembered', () => {
    const storage = memoryStorage()
    expect(loadPopOutAutoHide(storage)).toBe(true)
    savePopOutAutoHide(storage, false)
    expect(storage.data.get(POP_OUT_AUTO_HIDE_KEY)).toBe('false')
    expect(loadPopOutAutoHide(storage)).toBe(false)
    expect(loadPopOutAutoHide(undefined)).toBe(true)
  })
})

describe('panels shown in the main window', () => {
  const layout = { multiviewer: true, pgm: true, controller: true, fx: false, clip: false, guests: false, pip: true, audio: true }

  it('hides a popped-out panel unless it was turned on again by hand, and never changes the layout', () => {
    const before = { ...layout }
    const out = visiblePanels(layout, new Set(['audio', 'controller', 'fx'] as const), new Set(['controller'] as const))
    expect(out.audio).toBe(false)
    expect(out.controller).toBe(true)
    // Off in the layout stays off, popped out or not.
    expect(out.fx).toBe(false)
    expect(out.pgm).toBe(true)
    expect(layout).toEqual(before)
  })

  it('is the layout when nothing is popped out (or automatic hiding is off)', () => {
    expect(visiblePanels(layout, new Set(), new Set(['audio'] as const))).toEqual(layout)
  })
})
