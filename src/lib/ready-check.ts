// ─── Ready check (OL-116b, studio#328; design OL-116 #319) ───────────────────
// What stands between a production and a good start, in three groups:
//
//   cannot-start  only what open-live refuses today on POST .../activate
//                 (routes/productions.ts): a non-WHEP, non-TAMS output that is
//                 already used by another running production (409). The other
//                 refusals (already running, a zero workspace balance) are not
//                 known from the production's settings.
//   check         things that start but probably not as intended: fewer than
//                 two sources, the program not sent anywhere, a source or an
//                 output without an address, a recording with nothing to record.
//                 A source that was checked and is not sending (OL-120, #323:
//                 it has a `lastCheck` whose result is not `sending`).
//   note          nothing will be recorded.
//
// Pure and store-free so the Production options page (#328) and the control
// room (#318, OL-115) give the same answer from the same data. Each item names
// the options section that fixes it.
import type { ApiOutput, ApiSource, ProductionOutputAssignment, ProductionSourceAssignment, StreamType } from '@/lib/api'
import { isRecordingOutput, recordsProgram } from '@/lib/recordingOutput'
import { isTamsOutput, tamsFeedsOf } from '@/lib/tamsOutput'
import { checkedNotSending, lastCheckText } from '@/lib/source-check'

export type ReadyLevel = 'cannot-start' | 'check' | 'note'

/** The Production options section that fixes an item (a subset of its section ids). */
export type ReadyTarget = 'sources' | 'outputs'

export interface ReadyItem {
  /** Stable key, e.g. `output-no-address:out-1`. */
  key: string
  level: ReadyLevel
  message: string
  target: ReadyTarget
  /** Text of the button that opens `target`. */
  action: string
}

export interface ReadyCheckInput {
  production: {
    id: string
    sources: readonly Pick<ProductionSourceAssignment, 'sourceId' | 'mixerInput' | 'returnFeed' | 'record'>[]
    outputAssignments: readonly ProductionOutputAssignment[]
  }
  /** The source catalogue. */
  sources: readonly Pick<ApiSource, 'id' | 'name' | 'address' | 'streamType' | 'lastCheck'>[]
  /** The output catalogue. */
  outputs: readonly Pick<ApiOutput, 'id' | 'name' | 'outputType' | 'url' | 'rtmp'>[]
  /** All productions, to find outputs another running production already uses. */
  productions: readonly {
    id: string
    name: string
    status: string
    outputAssignments: readonly Pick<ProductionOutputAssignment, 'outputId'>[]
  }[]
}

/** Sources that exist without a catalogue entry (WHIP and the two test patterns). */
const BUILT_IN_SOURCE_IDS: ReadonlySet<string> = new Set(['Whip', '__test1__', '__test2__'])

/** Source types that take an address someone types in (as in the Sources tab). */
const SOURCE_TYPE_HAS_ADDRESS: Record<StreamType, boolean> = {
  srt: true, efp: true, html: true, whip: false, test1: false, test2: false, clip: false,
}

/** The production's own WHEP output: no catalogue entry, always a stream. */
const VIRTUAL_WHEP_OUTPUT_ID = '__whep__'

const MIN_SOURCES = 2

export const NOTHING_RECORDED = 'Nothing will be recorded'
export const PROGRAM_NOT_SENT = 'The program is not sent anywhere'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function readyCheck({ production, sources, outputs, productions }: ReadyCheckInput): ReadyItem[] {
  const items: ReadyItem[] = []
  const sourceById = new Map(sources.map((s) => [s.id, s]))
  const outputById = new Map(outputs.map((o) => [o.id, o]))
  const assigned = production.outputAssignments
    .map((a) => ({ assignment: a, output: outputById.get(a.outputId) }))

  // ── Cannot start: an output already used by another running production ──
  const running = productions.filter((p) => p.id !== production.id && (p.status === 'active' || p.status === 'activating'))
  for (const { output } of assigned) {
    if (!output || output.outputType === 'whep' || output.outputType === 'tams') continue
    const other = running.find((p) => p.outputAssignments.some((a) => a.outputId === output.id))
    if (other) {
      items.push({
        key: `output-in-use:${output.id}`,
        level: 'cannot-start',
        message: `${output.name} is already used by ${other.name}, which is running`,
        target: 'outputs',
        action: 'Change output',
      })
    }
  }

  // ── Things to check ──
  const slotSources = production.sources.filter((s) => !s.returnFeed)
  const sourceCount = slotSources.filter((s) => sourceById.has(s.sourceId) || BUILT_IN_SOURCE_IDS.has(s.sourceId)).length
  if (sourceCount < MIN_SOURCES) {
    items.push({
      key: 'too-few-sources',
      level: 'check',
      message: `${sourceCount === 0 ? 'No sources yet.' : 'Only 1 source.'} At least two are needed.`,
      target: 'sources',
      action: 'Add source',
    })
  }

  const seenSources = new Set<string>()
  for (const { sourceId } of production.sources) {
    if (seenSources.has(sourceId)) continue
    seenSources.add(sourceId)
    const source = sourceById.get(sourceId)
    if (source && SOURCE_TYPE_HAS_ADDRESS[source.streamType] && !source.address?.trim()) {
      items.push({
        key: `source-no-address:${source.id}`,
        level: 'check',
        message: `${source.name} has no address`,
        target: 'sources',
        action: 'Check sources',
      })
    } else if (source?.lastCheck && checkedNotSending(source)) {
      const { title } = lastCheckText(source.lastCheck)
      items.push({
        key: `source-not-sending:${source.id}`,
        level: 'check',
        message: `${source.name} was checked and is not sending: ${title.toLowerCase()}`,
        target: 'sources',
        action: 'Check sources',
      })
    }
  }

  const streams = assigned.filter(({ assignment, output }) =>
    assignment.outputId === VIRTUAL_WHEP_OUTPUT_ID || (!!output && !isRecordingOutput(output) && !isTamsOutput(output)))
  if (streams.length === 0) {
    items.push({ key: 'no-stream-output', level: 'check', message: PROGRAM_NOT_SENT, target: 'outputs', action: 'Add output' })
  }
  for (const { output } of streams) {
    if (!output) continue
    const missing = outputMissing(output)
    if (missing) {
      items.push({
        key: `output-no-${missing === 'address' ? 'address' : 'stream-key'}:${output.id}`,
        level: 'check',
        message: `${output.name} has no ${missing}`,
        target: 'outputs',
        action: 'Check outputs',
      })
    }
  }

  const onPads = new Set(production.sources.map((s) => s.sourceId))
  const recordings = assigned.filter(({ output }) => isRecordingOutput(output) || isTamsOutput(output))
  for (const { assignment, output } of recordings) {
    if (!output) continue
    const recordsSomething = isTamsOutput(output)
      ? (() => { const feeds = tamsFeedsOf(assignment.feeds); return feeds.program || feeds.sources.some((id) => onPads.has(id)) })()
      : recordsProgram(assignment) || production.sources.some((s) => s.record === 'transcode')
    if (!recordsSomething) {
      items.push({
        key: `recording-empty:${output.id}`,
        level: 'check',
        message: `${output.name} has nothing to record`,
        target: 'sources',
        action: 'Choose sources',
      })
    }
  }

  // ── Note ──
  if (recordings.length === 0) {
    items.push({ key: 'nothing-recorded', level: 'note', message: NOTHING_RECORDED, target: 'outputs', action: 'Add recording' })
  }

  return items
}

/** What a stream output lacks before it can send: its address, or an RTMP stream key. */
function outputMissing(output: Pick<ApiOutput, 'outputType' | 'url' | 'rtmp'>): 'address' | 'stream key' | null {
  switch (output.outputType) {
    case 'mpegtssrt':
    case 'efpsrt':
      return output.url?.trim() ? null : 'address'
    case 'rtmp':
      if (!output.rtmp || (output.rtmp.platform === 'custom' && !output.rtmp.ingestUrl?.trim())) return 'address'
      return output.rtmp.streamKeySet ? null : 'stream key'
    default:
      return null
  }
}

export type ReadyVerdict = 'cannot-start' | 'check' | 'ready'

/** The headline of a ready check: a note alone still means ready. */
export function readyVerdict(items: readonly ReadyItem[]): { verdict: ReadyVerdict; text: string } {
  if (items.some((i) => i.level === 'cannot-start')) return { verdict: 'cannot-start', text: 'Cannot start yet' }
  const checks = items.filter((i) => i.level === 'check').length
  if (checks > 0) return { verdict: 'check', text: `${plural(checks, 'thing')} to check` }
  return { verdict: 'ready', text: 'Ready to start' }
}
