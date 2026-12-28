import { useEffect, useState } from 'react'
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
}

export function MonitorStatus({ connectionState, retryCountdown, hasVideo, hasSource }: MonitorStatusProps) {
  // Remember a loss until the picture is back, so the retry's own "connecting"
  // phase still reads as "Connection lost" rather than a first connect.
  const [lost, setLost] = useState(false)
  const failing = connectionState === 'disconnected' || connectionState === 'error' || connectionState === 'failed'
  useEffect(() => {
    if (!hasSource || hasVideo) setLost(false)
    else if (failing) setLost(true)
  }, [hasSource, hasVideo, failing])

  if (hasSource && hasVideo && connectionState === 'connected') return null

  let title: string
  let detail: string | null = null
  if (!hasSource) {
    title = 'No picture'
    detail = 'This production has no stream to show here.'
  } else if (failing || lost) {
    title = 'Connection lost'
    detail = connectionState === 'error' && retryCountdown != null
      ? `Trying again in ${retryCountdown} s`
      : connectionState === 'failed'
        ? 'Trying again automatically'
        : 'Reconnecting'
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
      <NlStatus state={title === 'Connection lost' ? 'warning' : 'off'} label={title} className="text-[13px]" />
      {detail && <p className="m-0 text-xs text-[var(--nl-text-muted)]">{detail}</p>}
    </div>
  )
}
