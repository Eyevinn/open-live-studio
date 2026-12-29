import { useCallback, useEffect, useRef, useState } from 'react'
import { NlButton, NlStatus } from '@/components/new-look'
import type { SourceCheckResult } from '@/lib/api'
import { cn } from '@/lib/cn'
import {
  CHECKING_TEXT, canCheckSource, checkErrorText, checkResultText, formatCheckTime, lastCheckText, type CheckText,
  type ProductionNameOf,
} from '@/lib/source-check'
import { useProductionsStore } from '@/store/productions.store'
import { useSourcesStore, type Source } from '@/store/sources.store'

/**
 * The Check button of a source in the new look (OL-120, studio#323): on the
 * Inputs and outputs page and in Production options. It calls
 * `POST /api/v1/sources/:id/check` (open-live#738), which answers within 15 s,
 * and says the answer in plain words. Without a fresh answer it shows what the
 * source kept of its last check (`lastCheck`), so the result is the same after
 * a reload and in another browser.
 */

export type SourceCheckState =
  | { kind: 'checking' }
  | { kind: 'done'; result: SourceCheckResult }
  | { kind: 'error'; message: string }

/** Check state per source id, for a list of sources. */
export function useSourceChecks() {
  const checkSource = useSourcesStore((s) => s.checkSource)
  const [states, setStates] = useState<Record<string, SourceCheckState>>({})
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const run = useCallback(async (id: string) => {
    setStates((s) => ({ ...s, [id]: { kind: 'checking' } }))
    let next: SourceCheckState
    try {
      next = { kind: 'done', result: await checkSource(id) }
    } catch (err) {
      next = { kind: 'error', message: checkErrorText(err) }
    }
    if (mounted.current) setStates((s) => ({ ...s, [id]: next }))
  }, [checkSource])

  return { states, run }
}

function useProductionName(): ProductionNameOf {
  const productions = useProductionsStore((s) => s.productions)
  return (id) => productions.find((p) => p.id === id)?.name
}

function Line({ text, when }: { text: CheckText; when?: string }) {
  return (
    <span className="flex flex-col gap-0.5 min-w-0">
      <NlStatus state={text.tone} label={text.title} />
      {text.detail && <span className="text-[11px] text-[var(--nl-text-muted)] break-words">{text.detail}</span>}
      {when && <span className="text-[11px] text-[var(--nl-text-muted)]">{when}</span>}
    </span>
  )
}

/** The result of a source's check: the fresh answer, or else its `lastCheck`. A live region, so the answer is read out. */
export function SourceCheckStatus({ source, state, className }: {
  source: Pick<Source, 'id' | 'name' | 'lastCheck'>
  state?: SourceCheckState
  className?: string
}) {
  const productionName = useProductionName()
  let content = null
  if (state?.kind === 'checking') {
    content = <span className="text-[11px] text-[var(--nl-text-muted)]">{CHECKING_TEXT}</span>
  } else if (state?.kind === 'error') {
    content = <span className="text-[11px] text-[var(--nl-warning)]">{state.message}</span>
  } else if (state?.kind === 'done') {
    content = <Line text={checkResultText(state.result, productionName)} when={`Checked ${formatCheckTime(state.result.checkedAt)}`} />
  } else if (source.lastCheck) {
    content = <Line text={lastCheckText(source.lastCheck)} when={`Last checked ${formatCheckTime(source.lastCheck.checkedAt)}`} />
  }
  return (
    <div role="status" aria-label={`Check of ${source.name}`} className={cn('min-w-0', className)} data-testid="source-check-status">
      {content}
    </div>
  )
}

/** The Check button. Disabled while the check runs. */
export function SourceCheckButton({ source, state, onCheck, size = 'sm' }: {
  source: Pick<Source, 'name'>
  state?: SourceCheckState
  onCheck: () => void
  size?: 'sm' | 'md'
}) {
  const checking = state?.kind === 'checking'
  return (
    <NlButton
      size={size}
      variant="ghost"
      disabled={checking}
      aria-busy={checking || undefined}
      aria-label={`Check ${source.name}`}
      title="See if the source is sending: picture size, frame rate and audio tracks"
      onClick={onCheck}
    >
      {checking ? 'Checking…' : 'Check'}
    </NlButton>
  )
}

/** Button and result together, for one source (a Production options input row). */
export function NlSourceCheck({ sourceId }: { sourceId: string }) {
  const source = useSourcesStore((s) => s.sources.find((x) => x.id === sourceId))
  const { states, run } = useSourceChecks()
  if (!source || !canCheckSource(source.streamType)) return null
  const state = states[source.id]
  return (
    <div className="flex items-start gap-2 min-w-0 pl-1">
      <SourceCheckButton source={source} state={state} onCheck={() => void run(source.id)} />
      <SourceCheckStatus source={source} state={state} className="pt-1" />
    </div>
  )
}
