import { useCallback, useState } from 'react'
import {
  applyReadyLayout,
  layoutSizes,
  loadLayout,
  resetPair as resetPairSizes,
  saveLayout,
  type AreaKey,
  type LayoutId,
  type NewLookLayout,
  type PanelKey,
  type Sizes,
} from '@/lib/panel-layout'

function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

export interface NewLookLayoutControls {
  layout: NewLookLayout
  togglePanel: (key: PanelKey) => void
  /** Show or hide one panel by hand (the top-bar button while it is popped out, OL-114 #317). A pop-out itself never changes the saved layout. */
  setPanelVisible: (key: PanelKey, visible: boolean) => void
  /** Apply new weights from a moved divider. Ignored while locked. */
  setSizes: (sizes: Partial<Sizes>) => void
  /** Double-click on a divider. Ignored while locked. */
  resetPair: (a: AreaKey, b: AreaKey) => void
  /** Reset button: every size back to the chosen layout's. Visible panels and lock stay. */
  resetSizes: () => void
  /** Pick a ready-made layout (OL-108b, #326): its panels and sizes. Works while locked. */
  chooseLayout: (id: LayoutId) => void
  setLocked: (locked: boolean) => void
}

/**
 * The new-look production screen layout (OL-108a #325, ready-made layouts
 * OL-108b #326), saved in this
 * browser on every change. Local UI state only: nothing here is sent to the
 * API or the controller WebSocket.
 */
export function useNewLookLayout(): NewLookLayoutControls {
  const [layout, setLayout] = useState<NewLookLayout>(() => loadLayout(browserStorage()))

  const update = useCallback((fn: (prev: NewLookLayout) => NewLookLayout) => {
    setLayout((prev) => {
      const next = fn(prev)
      if (next !== prev) saveLayout(browserStorage(), next)
      return next
    })
  }, [])

  const togglePanel = useCallback((key: PanelKey) => {
    update((prev) => ({ ...prev, panels: { ...prev.panels, [key]: !prev.panels[key] } }))
  }, [update])

  const setPanelVisible = useCallback((key: PanelKey, visible: boolean) => {
    update((prev) => (prev.panels[key] === visible ? prev : { ...prev, panels: { ...prev.panels, [key]: visible } }))
  }, [update])

  const setSizes = useCallback((sizes: Partial<Sizes>) => {
    update((prev) => (prev.locked ? prev : { ...prev, sizes: { ...prev.sizes, ...sizes } }))
  }, [update])

  const resetPair = useCallback((a: AreaKey, b: AreaKey) => {
    update((prev) => (prev.locked ? prev : { ...prev, sizes: resetPairSizes(prev.sizes, a, b) }))
  }, [update])

  const resetSizes = useCallback(() => {
    update((prev) => ({ ...prev, sizes: layoutSizes(prev.layoutId) }))
  }, [update])

  const chooseLayout = useCallback((id: LayoutId) => {
    update((prev) => applyReadyLayout(prev, id))
  }, [update])

  const setLocked = useCallback((locked: boolean) => {
    update((prev) => (prev.locked === locked ? prev : { ...prev, locked }))
  }, [update])

  return { layout, togglePanel, setPanelVisible, setSizes, resetPair, resetSizes, chooseLayout, setLocked }
}
