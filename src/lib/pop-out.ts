/**
 * New-look pop-out windows (OL-114, #317).
 *
 * A pop-out opened from the new look shows one panel in its own window. The
 * windows of one production in this browser tell each other which panels are
 * popped out over a `BroadcastChannel` keyed by the production: the pop-out
 * says `opened` when it starts, sends a `heartbeat` while it is open and
 * `closed` on `pagehide`. The main window uses that to hide the panel there,
 * mark its top-bar button, and bring it back when the pop-out closes.
 *
 * Local UI state only: nothing here is sent to the API or the controller WS.
 * Classic's pop-outs do not use any of this.
 */
import type { PanelKey } from '@/lib/panel-layout'

/** Every new-look panel can be popped out, Clips, Guests and Looks included. */
export const POP_OUT_PANELS: readonly PanelKey[] = ['multiviewer', 'pgm', 'controller', 'fx', 'clip', 'guests', 'pip', 'audio']

/** What the pop-out window's bar calls each panel. */
export const POP_OUT_LABELS: Readonly<Record<PanelKey, string>> = {
  multiviewer: 'Multiviewer',
  pgm: 'PGM',
  controller: 'Controller',
  fx: 'Looks',
  clip: 'Clips',
  guests: 'Guests',
  pip: 'PiP Editor',
  audio: 'Audio',
}

export function isPopOutPanel(value: unknown): value is PanelKey {
  return typeof value === 'string' && (POP_OUT_PANELS as readonly string[]).includes(value)
}

/**
 * The address of a new-look pop-out. `look=new` keeps the pop-out in the look
 * of the window it came from. Note that `look=new` is also saved as the
 * browser's look (`resolveStartupLook`); that is fine here because the window
 * opening it is already in the new look, but Classic's pop-outs must never use
 * this address (they keep their own `/pane/<x>?production=` URLs).
 */
export function popOutUrl(panel: PanelKey, productionId: string): string {
  return `/pane/${panel}?production=${encodeURIComponent(productionId)}&look=new`
}

/** How often a pop-out says it is still open, and how long the main window waits before it counts it as gone. */
export const POP_OUT_HEARTBEAT_MS = 2000
export const POP_OUT_TIMEOUT_MS = 6000

export function popOutChannelName(productionId: string): string {
  return `ol-studio-pop-outs:${productionId}`
}

export type PopOutMessage =
  | { type: 'opened' | 'heartbeat' | 'closed'; windowId: string; panel: PanelKey }
  /** Sent by a main window when it starts: every open pop-out answers with a heartbeat. */
  | { type: 'query' }

export function parsePopOutMessage(data: unknown): PopOutMessage | null {
  if (data === null || typeof data !== 'object') return null
  const m = data as Record<string, unknown>
  if (m.type === 'query') return { type: 'query' }
  if ((m.type === 'opened' || m.type === 'heartbeat' || m.type === 'closed') && typeof m.windowId === 'string' && isPopOutPanel(m.panel)) {
    return { type: m.type, windowId: m.windowId, panel: m.panel }
  }
  return null
}

/** The pop-outs a main window knows of: window id → its panel and when it was last heard from. */
export type PopOutPresence = Readonly<Record<string, { panel: PanelKey; lastSeen: number }>>

export function applyPopOutMessage(presence: PopOutPresence, msg: PopOutMessage, now: number): PopOutPresence {
  if (msg.type === 'query') return presence
  if (msg.type === 'closed') {
    if (!(msg.windowId in presence)) return presence
    const next = { ...presence }
    delete next[msg.windowId]
    return next
  }
  return { ...presence, [msg.windowId]: { panel: msg.panel, lastSeen: now } }
}

/** Drop pop-outs not heard from for `timeoutMs` (a window that crashed never says `closed`). */
export function prunePopOuts(presence: PopOutPresence, now: number, timeoutMs = POP_OUT_TIMEOUT_MS): PopOutPresence {
  const stale = Object.keys(presence).filter((id) => now - presence[id]!.lastSeen > timeoutMs)
  if (stale.length === 0) return presence
  const next = { ...presence }
  for (const id of stale) delete next[id]
  return next
}

export function poppedOutPanels(presence: PopOutPresence): ReadonlySet<PanelKey> {
  return new Set(Object.values(presence).map((p) => p.panel))
}

// ─── Auto-hide setting ────────────────────────────────────────────────────────

/** Whether a panel hides in the main window when it is popped out. On unless turned off. */
export const POP_OUT_AUTO_HIDE_KEY = 'ol-studio-pop-out-auto-hide'

export function loadPopOutAutoHide(storage: Pick<Storage, 'getItem'> | undefined): boolean {
  try {
    return storage?.getItem(POP_OUT_AUTO_HIDE_KEY) !== 'false'
  } catch {
    return true
  }
}

export function savePopOutAutoHide(storage: Pick<Storage, 'setItem'> | undefined, on: boolean): void {
  try {
    storage?.setItem(POP_OUT_AUTO_HIDE_KEY, on ? 'true' : 'false')
  } catch {
    // intentionally empty — the setting still applies in this window, it just isn't remembered
  }
}

// ─── Panels hidden by a pop-out ───────────────────────────────────────────────

/**
 * The panels the main window shows: those turned on in its saved layout,
 * minus those open in a pop-out, unless turned on again by hand in this window.
 * Worked out at render time and never saved, so a pop-out never changes the
 * saved layout, and closing it brings the panel back by construction — in
 * this tab, after a reload, or in a tab opened while the pop-out was open.
 * Pass an empty `poppedOut` when automatic hiding is off.
 */
export function visiblePanels(
  layoutPanels: Readonly<Record<PanelKey, boolean>>,
  poppedOut: ReadonlySet<PanelKey>,
  shownByHand: ReadonlySet<PanelKey>,
): Record<PanelKey, boolean> {
  const out = { ...layoutPanels }
  for (const panel of poppedOut) {
    if (!shownByHand.has(panel)) out[panel] = false
  }
  return out
}
