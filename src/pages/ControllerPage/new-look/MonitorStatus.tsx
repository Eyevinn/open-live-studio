import { useState } from 'react'
import { NlStatus } from '@/components/new-look'
import type { MonitorStatusInfo } from '../ProgramPreview'

/**
 * New-look picture state for the multiviewer and PGM panels (OL-110, #313).
 * Covers the picture whenever it is not live, so a panel that has lost its
 * connection says so instead of leaving an old picture that looks live. The
 * previews already reconnect by themselves; once frames arrive again this
 * cover goes away.
 */
interface MonitorStatusProps extends MonitorStatusInfo {
  /** False when the production has no stream for this panel (e.g. not active). */
  hasSource: boolean
  /**
   * Identifies the stream shown (its URL). A new stream starts over as a first
   * connect, so picking another output reads "Connecting", not "Connection lost".
   */
  sourceKey?: string
}

export function MonitorStatus({ connectionState, retryCountdown, hasVideo, hasSource, sourceKey }: MonitorStatusProps) {
  const live = hasVideo || connectionState === 'connected' || connectionState === 'mock'
  const failing = connectionState === 'disconnected' || connectionState === 'error' || connectionState === 'failed'

  // Both previews start out 'disconnected' before their first connect, so that
  // state only means a loss once this stream has actually been live (#332 review).
  const [wasLive, setWasLive] = useState(false)
  // Remember a loss until the picture is back, so the retry's own "connecting"
  // phase still reads as "Connection lost" rather than a first connect.
  const [lost, setLost] = useState(false)
  const [shownKey, setShownKey] = useState(sourceKey)

  // Derived during render (not in an effect) so no frame shows a stale state.
  const restart = shownKey !== sourceKey || !hasSource
  let nowWasLive = restart ? false : wasLive
  let nowLost = restart ? false : lost
  if (hasSource) {
    if (live) nowWasLive = true
    if (hasVideo) nowLost = false
    else if (failing && nowWasLive) nowLost = true
  }
  if (shownKey !== sourceKey) setShownKey(sourceKey)
  if (nowWasLive !== wasLive) setWasLive(nowWasLive)
  if (nowLost !== lost) setLost(nowLost)

  if (hasSource && hasVideo && connectionState === 'connected') return null

  const retryDetail = connectionState === 'error' && retryCountdown != null
    ? `Trying again in ${retryCountdown} s`
    : connectionState === 'failed'
      ? 'Trying again automatically'
      : 'Reconnecting'

  let title: string
  let warning = false
  let detail: string | null = null
  if (!hasSource) {
    title = 'No picture'
    detail = 'This production has no stream to show here.'
  } else if (nowLost) {
    title = 'Connection lost'
    warning = true
    detail = retryDetail
  } else if (connectionState === 'error' || connectionState === 'failed') {
    // The first connect itself failed: nothing was lost, but it is not coming up.
    title = 'Cannot connect'
    warning = true
    detail = retryDetail
  } else {
    title = 'Connecting'
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="monitor-status"
      className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-[var(--nl-panel)] text-[var(--nl-text)] font-[family-name:var(--nl-font-sans)] normal-case tracking-normal"
      style={{ zIndex: 3 }}
    >
      <NlStatus state={warning ? 'warning' : 'off'} label={title} className="text-[13px]" />
      {detail && <p className="m-0 text-xs text-[var(--nl-text-muted)]">{detail}</p>}
    </div>
  )
}
