import { useState } from 'react'
import { useToastStore, getReconnectCallback } from '@/store/toast.store'
import { useLook } from '@/store/look.store'
import { NlButton } from '@/components/new-look/NlButton'

/**
 * Studio's own messages, in a strip in the page flow (OL-133, #398).
 *
 * The strip takes its own room above the page and pushes the content down, so
 * a message never lies on top of a button that controls the program (it used
 * to float over the bottom-right corner, where Take, the transition button and
 * Fade to black are). It grows with the messages up to a limit and then
 * scrolls. Each message keeps its close button, issue list, hover detail and
 * Reconnect.
 *
 * Render it once per window: Shell does it for every page in the menu, the
 * new-look pop-out windows (which have no Shell) do it themselves.
 *
 * In the new look (OL-137 part 3, #405) the same strip and messages get the
 * new style: sans font, sentence case, no red or orange. An error uses the
 * warning colour (a bar and a warning icon, with "Error" for screen readers),
 * an info message a neutral bar and icon. Position, order, lifetime, close and
 * Reconnect are the same in both looks.
 */
export function ToastContainer() {
  const isNewLook = useLook() === 'new'
  const { toasts, dismissToast } = useToastStore()
  const [reconnecting, setReconnecting] = useState<Set<number>>(new Set())

  if (toasts.length === 0) return null

  async function handleReconnect(id: number) {
    const cb = getReconnectCallback(id)
    if (!cb) return
    setReconnecting((s) => new Set(s).add(id))
    try {
      await cb()
    } finally {
      setReconnecting((s) => { const next = new Set(s); next.delete(id); return next })
    }
  }

  if (isNewLook) {
    return (
      <section
        role="region"
        aria-label="Messages"
        data-testid="message-strip"
        className="shrink-0 max-h-40 overflow-y-auto flex flex-col gap-1 px-2 py-1 bg-[var(--nl-page)] border-b border-[var(--nl-line)] font-[family-name:var(--nl-font-sans)] normal-case tracking-normal"
      >
        {toasts.map((t) => {
          const isReconnecting = reconnecting.has(t.id)
          const isError = t.variant === 'error'
          return (
            <div
              key={t.id}
              data-testid="message"
              data-variant={t.variant}
              className={
                'flex flex-wrap items-start gap-x-3 gap-y-1 rounded-[var(--nl-radius-control)] bg-[var(--nl-popover)] px-3 py-1.5 text-xs text-[var(--nl-text)] ' +
                (isError ? 'shadow-[inset_3px_0_0_var(--nl-warning)]' : 'shadow-[inset_3px_0_0_var(--nl-text-muted)]')
              }
            >
              <div className="flex-1 min-w-[12rem] flex items-start gap-2">
                {isError ? <NlWarningIcon /> : <NlInfoIcon />}
                <span className="sr-only">{isError ? 'Error:' : 'Note:'}</span>
                <div className="flex-1 min-w-0 flex flex-col gap-1">
                  <span className="text-[13px] font-semibold text-[var(--nl-text)]" title={t.detail}>{t.message}</span>

                  {t.issues && t.issues.length > 0 && (
                    <ul className="flex flex-col gap-0.5">
                      {t.issues.map((issue) => (
                        <li key={issue} className="flex items-center gap-1.5 text-[var(--nl-text-muted)]">
                          <span aria-hidden="true" className={'w-1 h-1 rounded-full shrink-0 ' + (isError ? 'bg-[var(--nl-warning)]' : 'bg-[var(--nl-text-muted)]')} />
                          {issue}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {t.hasReconnect && (
                  <NlButton size="sm" variant="primary" onClick={() => handleReconnect(t.id)} disabled={isReconnecting}>
                    {isReconnecting && (
                      <svg className="animate-spin h-3 w-3" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z"/>
                      </svg>
                    )}
                    {isReconnecting ? 'Reconnecting…' : 'Reconnect'}
                  </NlButton>
                )}
                <NlButton
                  size="sm"
                  variant="ghost"
                  onClick={() => dismissToast(t.id)}
                  aria-label="Dismiss"
                  className="w-7 px-0 text-sm leading-none"
                >
                  ✕
                </NlButton>
              </div>
            </div>
          )
        })}
      </section>
    )
  }

  return (
    <section
      role="region"
      aria-label="Messages"
      data-testid="message-strip"
      className="shrink-0 max-h-40 overflow-y-auto flex flex-col gap-1 px-2 py-1 bg-zinc-950 border-b border-red-900"
    >
      {toasts.map((t) => {
        const isReconnecting = reconnecting.has(t.id)
        return (
          <div
            key={t.id}
            data-testid="message"
            className="flex flex-wrap items-start gap-x-3 gap-y-1 rounded border px-3 py-1.5 text-xs font-mono bg-zinc-900 border-red-700 text-red-300"
          >
            <div className="flex-1 min-w-[12rem] flex flex-col gap-1">
              <span className="font-semibold text-red-200" title={t.detail}>{t.message}</span>

              {t.issues && t.issues.length > 0 && (
                <ul className="flex flex-col gap-0.5">
                  {t.issues.map((issue) => (
                    <li key={issue} className="flex items-center gap-1.5 text-red-400">
                      <span className="w-1 h-1 rounded-full bg-red-500 shrink-0" />
                      {issue}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {t.hasReconnect && (
                <button
                  onClick={() => handleReconnect(t.id)}
                  disabled={isReconnecting}
                  className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-red-900 hover:bg-red-800 disabled:opacity-50 disabled:cursor-not-allowed text-red-200 text-xs font-mono cursor-pointer transition-colors"
                >
                  {isReconnecting && (
                    <svg className="animate-spin h-3 w-3 text-red-300" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z"/>
                    </svg>
                  )}
                  {isReconnecting ? 'Reconnecting…' : 'Reconnect'}
                </button>
              )}
              <button
                onClick={() => dismissToast(t.id)}
                className="px-1 text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer leading-none"
                aria-label="Dismiss"
              >
                ✕
              </button>
            </div>
          </div>
        )
      })}
    </section>
  )
}

/** Warning triangle in the new look's warning colour: this message is an error. */
function NlWarningIcon() {
  return (
    <svg data-testid="message-icon-warning" width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0 mt-0.5 text-[var(--nl-warning)]">
      <path d="M12 3 2 21h20L12 3Z" fill="currentColor" />
      <path d="M12 10v5" stroke="var(--nl-warning-ink)" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="12" cy="18" r="1.2" fill="var(--nl-warning-ink)" />
    </svg>
  )
}

/** Neutral "i" mark: this message only tells something. */
function NlInfoIcon() {
  return (
    <svg data-testid="message-icon-info" width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0 mt-0.5 text-[var(--nl-text-muted)]">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" />
      <path d="M12 11v6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="12" cy="7.5" r="1.2" fill="currentColor" />
    </svg>
  )
}
