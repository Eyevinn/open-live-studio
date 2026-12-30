import { useId, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { NlButton } from '@/components/new-look/NlButton'
import { LOOK_TOGGLE_VISIBLE, MISSING_QUESTION, missingFeatureIssueUrl } from '@/lib/look'
import { useLookStore } from '@/store/look.store'

/**
 * "Try the new look" / "Back to Classic" (OL-107, #310). Switching only changes
 * this browser's screen — it sends nothing to the production, so it is safe at
 * any time, also while live.
 *
 * "Back to Classic" switches at once and only then asks one optional question,
 * what was missing (OL-118a, #371). An answer opens a pre-filled GitHub issue
 * for the user to send; Studio sends nothing by itself.
 *
 * Shown since OL-118b (#372): in every page header, the production screen's
 * top bar and every pop-out window's bar. `visible={false}` hides it.
 *
 * Renders only the button. The question is `WhatWasMissingBar`, which each
 * bar that holds the toggle in Classic (PageHeader, the pop-out PaneBar)
 * renders in the page flow under itself (OL-133, #398), so the question never
 * covers a control.
 */
interface LookToggleProps {
  visible?: boolean
}

export function LookToggle({ visible = LOOK_TOGGLE_VISIBLE }: LookToggleProps) {
  const look = useLookStore((s) => s.look)
  const setLook = useLookStore((s) => s.setLook)
  const backToClassic = useLookStore((s) => s.backToClassic)
  const closeQuestion = useLookStore((s) => s.closeMissingQuestion)
  if (!visible) return null

  if (look === 'new') {
    return (
      <NlButton size="sm" onClick={backToClassic}>
        Back to Classic
      </NlButton>
    )
  }
  return (
    <Button
      variant="ghost"
      size="sm"
      className="shrink-0"
      onClick={() => {
        closeQuestion()
        setLook('new')
      }}
    >
      Try the new look
    </Button>
  )
}

/**
 * The slot for "What was missing in the new look?" (OL-118a, #371): a
 * full-width bar in the page flow, rendered by a bar right under itself. It
 * shows only in Classic while the question is open (state in `look.store`),
 * and pushes the content down rather than covering it (OL-133, #398).
 */
export function WhatWasMissingBar({ visible = LOOK_TOGGLE_VISIBLE }: LookToggleProps) {
  const look = useLookStore((s) => s.look)
  const asking = useLookStore((s) => s.askingWhatWasMissing)
  const closeQuestion = useLookStore((s) => s.closeMissingQuestion)
  if (!visible || look !== 'classic' || !asking) return null
  return <WhatWasMissing onClose={closeQuestion} />
}

/**
 * Not a modal and not floating: it sits in the page flow and covers nothing, so
 * the operator can keep working in Classic and simply ignore it.
 */
function WhatWasMissing({ onClose }: { onClose: () => void }) {
  const [answer, setAnswer] = useState('')
  const titleId = useId()
  const url = missingFeatureIssueUrl(answer)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (url === null) return
    window.open(url, '_blank', 'noopener')
    onClose()
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
    }
  }

  return (
    <form
      role="dialog"
      aria-labelledby={titleId}
      onSubmit={submit}
      onKeyDown={onKeyDown}
      data-testid="what-was-missing"
      className="shrink-0 w-full flex flex-wrap items-end gap-x-3 gap-y-2 px-3 py-2 bg-[#1e1e1e] border-b border-[var(--color-border-strong)] normal-case tracking-normal"
    >
      <div className="flex flex-col gap-0.5 min-w-[12rem] max-w-sm">
        <label id={titleId} htmlFor={`${titleId}-answer`} className="text-sm font-bold text-[--color-text-primary]">
          {MISSING_QUESTION}
        </label>
        <p className="m-0 text-xs text-[--color-text-muted]">
          Optional. Your answer opens a new issue on GitHub, filled in for you to send. Studio sends nothing by itself.
        </p>
      </div>
      <textarea
        id={`${titleId}-answer`}
        autoFocus
        rows={2}
        value={answer}
        onChange={(e) => setAnswer(e.target.value)}
        className="flex-1 min-w-[12rem] resize-y rounded border border-[var(--color-border-strong)] bg-zinc-900 px-2 py-1 text-sm text-[--color-text-primary] focus:outline-none focus:border-orange-500"
      />
      <div className="flex justify-end gap-2 shrink-0">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          No thanks
        </Button>
        <Button type="submit" variant="active" size="sm" disabled={url === null}>
          Open a GitHub issue
        </Button>
      </div>
    </form>
  )
}
