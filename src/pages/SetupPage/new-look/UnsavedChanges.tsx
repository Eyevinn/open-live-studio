import { createContext, useContext, useEffect, useId, useState } from 'react'
import { useBlocker } from 'react-router'
import { NlButton } from '@/components/new-look'
import { isToControlRoomList } from '@/lib/controlRoomList'

/**
 * Unsaved changes on the new-look Production options page (OL-116a, #327):
 * they are never lost without a question first — not by Back, not by going to
 * another page in Studio, not by the tabs above the page, and not by closing
 * or reloading the tab.
 */

/** What the question offers. `onSave` is left out where there is nothing to save to yet (a new production). */
export interface LeaveChoice {
  onSave?: () => Promise<void>
  onLeave: () => void
  onStay: () => void
}

/**
 * A view switch that is not router navigation — ProductionsPage's
 * Productions | Configs tabs are local state, so neither `useBlocker` nor
 * `beforeunload` sees them. The parent provides `register`; while the page is
 * dirty it registers a request function, and the parent calls it with the
 * switch to make instead of switching straight away.
 */
export type InPageLeaveRequest = (proceed: () => void) => void
/** Registers the request; returns the function that unregisters it. */
export type RegisterInPageLeave = (request: InPageLeaveRequest) => () => void
export const InPageLeaveContext = createContext<RegisterInPageLeave | null>(null)

/**
 * Asks before leaving while `dirty`. Returns the question to show (or null)
 * and `requestLeave`, which the page's own Back button calls.
 */
export function useUnsavedChangesGuard(dirty: boolean, leave: () => void, save?: () => Promise<void>) {
  // Another page in Studio (the router; needs a data router, as in app.tsx),
  // or Control room in the menu, which goes back to the list on the same
  // route (OL-124a, #368).
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    dirty && (currentLocation.pathname !== nextLocation.pathname || isToControlRoomList(nextLocation.state)))
  // Closing or reloading the tab: the browser asks with its own words.
  useEffect(() => {
    if (!dirty) return
    function handler(e: BeforeUnloadEvent) { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  // Another view on the same page (ProductionsPage's tabs).
  const registerInPage = useContext(InPageLeaveContext)
  const [pendingInPage, setPendingInPage] = useState<(() => void) | null>(null)
  useEffect(() => {
    if (!registerInPage || !dirty) return
    return registerInPage((proceed) => setPendingInPage(() => proceed))
  }, [registerInPage, dirty])

  const [askingBack, setAskingBack] = useState(false)

  function requestLeave() {
    if (dirty) setAskingBack(true)
    else leave()
  }

  let question: LeaveChoice | null = null
  if (blocker.state === 'blocked') {
    question = {
      onSave: save && (async () => { await save(); blocker.proceed() }),
      onLeave: () => blocker.proceed(),
      onStay: () => blocker.reset(),
    }
  } else if (pendingInPage) {
    const proceed = pendingInPage
    question = {
      onSave: save && (async () => { await save(); setPendingInPage(null); proceed() }),
      onLeave: () => { setPendingInPage(null); proceed() },
      onStay: () => setPendingInPage(null),
    }
  } else if (askingBack) {
    question = {
      onSave: save && (async () => { await save(); setAskingBack(false); leave() }),
      onLeave: () => { setAskingBack(false); leave() },
      onStay: () => setAskingBack(false),
    }
  }
  return { question, requestLeave }
}

export const UNSAVED_TITLE = 'You have unsaved changes'

/** The question itself. "Keep editing" has focus, so Enter or Escape never throws changes away. */
export function UnsavedChangesDialog({ choice, message }: { choice: LeaveChoice; message: string }) {
  const titleId = useId()
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') choice.onStay() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [choice])

  async function save() {
    if (!choice.onSave) return
    setSaving(true)
    setError(null)
    try {
      await choice.onSave()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.')
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-sm flex flex-col gap-3 p-4 rounded-[var(--nl-radius-panel)] bg-[var(--nl-popover)] text-[var(--nl-text)] font-[family-name:var(--nl-font-sans)]"
      >
        <h2 id={titleId} className="m-0 text-[15px] font-semibold normal-case tracking-normal">{UNSAVED_TITLE}</h2>
        <p className="m-0 text-[13px] text-[var(--nl-text-muted)]">{message}</p>
        {error && <p role="alert" className="m-0 text-xs text-[var(--nl-warning)]">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <NlButton autoFocus onClick={choice.onStay} disabled={saving}>Keep editing</NlButton>
          <NlButton variant="ghost" onClick={choice.onLeave} disabled={saving}>Leave without saving</NlButton>
          {choice.onSave && <NlButton variant="primary" onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save and leave'}</NlButton>}
        </div>
      </div>
    </div>
  )
}
