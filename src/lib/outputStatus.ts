import type { OutputError, OutputStatus } from '@/lib/api'
import type { Production } from '@/store/productions.store'
import { productionsUsingOutput } from '@/lib/usedIn'

/**
 * An output's status in plain words on the new-look Inputs and outputs page
 * (OL-117b, studio#347):
 *
 * - **Running**: a running (`active`) production uses it and nothing reports an error.
 * - **Problem**: a running production uses it and a part of it reported an
 *   error (`outputErrors`, open-live#701), or the backend's derived health is
 *   `degraded`.
 * - **Not running**: productions use it, but none of them is running yet.
 * - **Not used**: no production uses it.
 *
 * The backend's `down` is not read as a Problem: it is also what every output of
 * a production that is not running reads, and the outputs list is refreshed
 * less often than the productions list.
 */
export type PlainOutputStatus = 'running' | 'problem' | 'not-running' | 'not-used'

export const PLAIN_OUTPUT_STATUS_LABELS: Record<PlainOutputStatus, string> = {
  running: 'Running',
  problem: 'Problem',
  'not-running': 'Not running',
  'not-used': 'Not used',
}

/** Shown in the panel when the backend says `degraded` but sends no error text. */
export const PROBLEM_WITHOUT_DETAIL = 'A part of this output reported an error, but no error text was sent.'

export interface OutputStatusView {
  status: PlainOutputStatus
  /** The `outputErrors` entries of this output in its running productions; empty unless `problem`. */
  errors: OutputError[]
}

export function plainOutputStatus(
  output: { id: string; status?: OutputStatus },
  productions: readonly Production[],
): OutputStatusView {
  const usedIn = productionsUsingOutput(output.id, productions)
  if (usedIn.length === 0) return { status: 'not-used', errors: [] }
  const running = usedIn.filter((p) => p.status === 'active')
  if (running.length === 0) return { status: 'not-running', errors: [] }
  const errors = running.flatMap((p) => (p.outputErrors ?? []).filter((e) => e.outputId === output.id))
  if (errors.length > 0 || output.status === 'degraded') return { status: 'problem', errors }
  return { status: 'running', errors: [] }
}

/** Which part of the output an error belongs to: the program feed, or the input's source. */
export function outputErrorPart(e: Pick<OutputError, 'mixerInput' | 'sourceName'>): string {
  if (e.mixerInput === null) return 'Program'
  return e.sourceName ?? e.mixerInput
}
