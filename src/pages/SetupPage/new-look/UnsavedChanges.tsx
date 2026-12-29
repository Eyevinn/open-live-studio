import { createContext, useContext, useEffect, useState } from 'react'
import { useBlocker } from 'react-router'
import { NlButton, NlDialog } from '@/components/new-look'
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
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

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
    <NlDialog
      title={UNSAVED_TITLE}
      onCancel={choice.onStay}
      error={error}
      actions={<>
        <NlButton autoFocus onClick={choice.onStay} disabled={saving}>Keep editing</NlButton>
        <NlButton variant="ghost" onClick={choice.onLeave} disabled={saving}>Leave without saving</NlButton>
        {choice.onSave && <NlButton variant="primary" onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : 'Save and leave'}</NlButton>}
      </>}
    >
      <p className="m-0">{message}</p>
    </NlDialog>
  )
}
