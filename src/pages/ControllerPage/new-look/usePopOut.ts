import { useCallback, useEffect, useRef, useState } from 'react'
import type { PanelKey } from '@/lib/panel-layout'
import {
  POP_OUT_HEARTBEAT_MS,
  applyPopOutMessage,
  loadHiddenByPopOut,
  loadPopOutAutoHide,
  parsePopOutMessage,
  popOutChannelName,
  poppedOutPanels,
  prunePopOuts,
  saveHiddenByPopOut,
  savePopOutAutoHide,
  type PopOutMessage,
  type PopOutPresence,
} from '@/lib/pop-out'
import { useProductionStore } from '@/store/production.store'
import { TRANSITION_CHANNEL, parseTransitionSyncMessage, type TransitionSyncMessage } from './transition-sync'

function hasBroadcastChannel(): boolean {
  return typeof BroadcastChannel !== 'undefined'
}

function newWindowId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

/**
 * In a new-look pop-out window (OL-114, #317): tell the production's other
 * windows that `panel` is open here — `opened` at the start, a heartbeat while
 * open, and `closed` when the window goes away.
 */
export function usePopOutAnnounce(productionId: string | null, panel: PanelKey | null): void {
  useEffect(() => {
    if (!productionId || !panel || !hasBroadcastChannel()) return
    const channel = new BroadcastChannel(popOutChannelName(productionId))
    const windowId = newWindowId()
    let closed = false
    const post = (type: 'opened' | 'heartbeat' | 'closed') => {
      const msg: PopOutMessage = { type, windowId, panel }
      channel.postMessage(msg)
    }
    let active = true
    channel.onmessage = (event: MessageEvent) => {
      if (active && parsePopOutMessage(event.data)?.type === 'query') post('heartbeat')
    }
    post('opened')
    const heartbeat = setInterval(() => post('heartbeat'), POP_OUT_HEARTBEAT_MS)
    const onPageHide = () => {
      if (closed) return
      closed = true
      post('closed')
    }
    // A reload or a back-forward-cache return opens it again.
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      closed = false
      post('opened')
    }
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      clearInterval(heartbeat)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('pageshow', onPageShow)
      onPageHide()
      active = false
      channel.onmessage = null
      channel.close()
    }
  }, [productionId, panel])
}

interface PopOutPresenceCallbacks {
  /** A pop-out of `panel` has just been opened. */
  onOpened?: (panel: PanelKey) => void
  /** The last pop-out of `panel` has closed (or stopped answering). */
  onClosed?: (panel: PanelKey) => void
}

/**
 * In the new-look main window (OL-114, #317): the panels of this production
 * that are open in a pop-out window in this browser. `null` turns it off.
 */
export function usePopOutPresence(productionId: string | null, callbacks: PopOutPresenceCallbacks = {}): ReadonlySet<PanelKey> {
  const [presence, setPresence] = useState<PopOutPresence>({})
  const callbacksRef = useRef(callbacks)
  callbacksRef.current = callbacks
  const openRef = useRef<ReadonlySet<PanelKey>>(new Set())

  const update = useCallback((fn: (prev: PopOutPresence) => PopOutPresence, opened?: PanelKey) => {
    setPresence((prev) => fn(prev))
    if (opened) callbacksRef.current.onOpened?.(opened)
  }, [])

  useEffect(() => {
    setPresence({})
    if (!productionId || !hasBroadcastChannel()) return
    const channel = new BroadcastChannel(popOutChannelName(productionId))
    let active = true
    channel.onmessage = (event: MessageEvent) => {
      // A message already on its way when this closed is ignored.
      if (!active) return
      const msg = parsePopOutMessage(event.data)
      if (!msg || msg.type === 'query') return
      update((prev) => applyPopOutMessage(prev, msg, Date.now()), msg.type === 'opened' ? msg.panel : undefined)
    }
    const query: PopOutMessage = { type: 'query' }
    channel.postMessage(query)
    const prune = setInterval(() => update((prev) => prunePopOuts(prev, Date.now())), POP_OUT_HEARTBEAT_MS)
    return () => {
      active = false
      channel.onmessage = null
      clearInterval(prune)
      channel.close()
    }
  }, [productionId, update])

  const open = poppedOutPanels(presence)
  const openKey = [...open].sort().join(',')

  // A panel whose last pop-out has gone.
  useEffect(() => {
    const before = openRef.current
    openRef.current = open
    for (const panel of before) {
      if (!open.has(panel)) callbacksRef.current.onClosed?.(panel)
    }
    // `openKey` stands for `open`: run only when the set of panels changes.
  }, [openKey]) // eslint-disable-line react-hooks/exhaustive-deps

  return open
}

/** The "hide a panel when it is popped out" setting (OL-114, #317), saved in this browser. */
export function usePopOutAutoHide(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => loadPopOutAutoHide(browserStorage()))
  const update = useCallback((next: boolean) => {
    savePopOutAutoHide(browserStorage(), next)
    setOn(next)
  }, [])
  return [on, update]
}

function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

/**
 * The same transition and duration in every new-look window in this browser
 * (OL-114, #317). A change made here is sent to the other windows, and theirs
 * are applied here. Only the choice is shared: the views (Simple/Full and so
 * on) stay per window.
 */
export function useTransitionSync(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || !hasBroadcastChannel()) return
    const channel = new BroadcastChannel(TRANSITION_CHANNEL)
    let applying = false
    let active = true
    const postCurrent = () => {
      const s = useProductionStore.getState()
      const msg: TransitionSyncMessage = { type: 'transition', transitionType: s.transitionType, durationMs: s.transitionDurationMs }
      channel.postMessage(msg)
    }
    channel.onmessage = (event: MessageEvent) => {
      if (!active) return
      const msg = parseTransitionSyncMessage(event.data)
      if (!msg) return
      if (msg.type === 'query') {
        postCurrent()
        return
      }
      const s = useProductionStore.getState()
      applying = true
      try {
        if (s.transitionType !== msg.transitionType) s.setTransitionType(msg.transitionType)
        if (s.transitionDurationMs !== msg.durationMs) s.setTransitionDuration(msg.durationMs)
      } finally {
        applying = false
      }
    }
    const unsubscribe = useProductionStore.subscribe((s, prev) => {
      if (applying) return
      if (s.transitionType !== prev.transitionType || s.transitionDurationMs !== prev.transitionDurationMs) postCurrent()
    })
    const query: TransitionSyncMessage = { type: 'query' }
    channel.postMessage(query)
    return () => {
      active = false
      channel.onmessage = null
      unsubscribe()
      channel.close()
    }
  }, [enabled])
}

function tabStorage(): Storage | undefined {
  try {
    return globalThis.sessionStorage
  } catch {
    return undefined
  }
}

/**
 * The panels this main window hid because they were popped out (OL-114,
 * #317), kept across a reload of this tab.
 */
export function useHiddenByPopOut(): { add: (panel: PanelKey) => void; remove: (panel: PanelKey) => boolean } {
  const ref = useRef<Set<PanelKey> | null>(null)
  const get = useCallback(() => {
    ref.current ??= loadHiddenByPopOut(tabStorage())
    return ref.current
  }, [])
  const add = useCallback((panel: PanelKey) => {
    const set = get()
    set.add(panel)
    saveHiddenByPopOut(tabStorage(), set)
  }, [get])
  const remove = useCallback((panel: PanelKey) => {
    const set = get()
    if (!set.delete(panel)) return false
    saveHiddenByPopOut(tabStorage(), set)
    return true
  }, [get])
  return { add, remove }
}
