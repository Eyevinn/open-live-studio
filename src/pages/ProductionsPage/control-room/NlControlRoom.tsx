import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { NlButton, NlDialog, NlPanel, NlStatus, NlSurface } from '@/components/new-look'
import { cn } from '@/lib/cn'
import type { ApiOutput } from '@/lib/api'
import { formatRunningFor, outputHealth, pickPlayingCard, type PictureState } from '@/lib/control-room'
import { readyCheck, readyVerdict, type ReadyItem, type ReadyTarget } from '@/lib/ready-check'
import { editLink, missingSecretsMessage, secretLabel, type MissingSecret } from '@/lib/configImport'
import { RECORD_NO_OUTPUT_WARNING, recordingOutputMissing } from '@/lib/input-recording'
import { getProgramMode } from '@/store/programClock.store'
import { useProductionStore } from '@/store/production.store'
import { useSourcesStore } from '@/store/sources.store'
import type { Production } from '@/store/productions.store'
import { ProductionEndpointPills, isGuestSlotAssignment } from '@/pages/SetupPage/ProductionsPanel'
import { PHONE_READ_ONLY_NOTE } from '@/pages/SetupPage/new-look/NlInputsOutputsPage'
import type { OptionsSectionId } from '@/pages/SetupPage/new-look/productionOptionsSections'
import { useControlRoomPicture } from './useControlRoomPicture'

/**
 * The new-look control room (OL-115, studio#318): what is running comes first,
 * in a card with the live program picture, and the rest is a calm list. The
 * page owns the one picture (`useControlRoomPicture`); a card never opens a
 * controller WebSocket, sends KEEP_ALIVE or changes the selected production,
 * so the picture never keeps a production alive (spec ol-115-control-room.md §4).
 */

export const CONTROL_ROOM_TITLE = 'Control room'

/** `/setup?tab=outputs&focus=<id>`: the Outputs tab with that output shown and its error. */
export function outputProblemLink(outputId: string): string {
  return `/setup?tab=outputs&focus=${encodeURIComponent(outputId)}`
}

interface StatusError { prodId: string; message: string }

export interface NlControlRoomProps {
  productions: readonly Production[]
  outputs: readonly ApiOutput[]
  pendingStatus: Readonly<Record<string, 'activate' | 'deactivate'>>
  isPhone: boolean
  isLoading?: boolean
  stromHost?: string
  statusError: StatusError | null
  /** Hides the production's activate/deactivate error (studio#394). */
  onDismissStatusError: (id: string) => void
  missingSecretsOf: (production: Production) => MissingSecret[]
  onNew: () => void
  onRestore: () => void
  onOptions: (id: string, section?: OptionsSectionId) => void
  /** Starts the production (after any question here). */
  onActivate: (id: string) => void
  /** Asks first and shows who is connected (the shared Deactivate dialog). */
  onDeactivate: (id: string) => void
  onSaveFile: (id: string) => void
  onDelete: (id: string) => void
}

const byName = (a: Production, b: Production) => a.name.localeCompare(b.name)
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function sourceCount(p: Production) {
  // Guest places are not camera inputs (as Classic counts them).
  return p.sources.filter((s) => !isGuestSlotAssignment(s)).length
}

function airTimeText(airTime: string | undefined): string {
  if (!airTime) return 'Not set'
  const d = new Date(airTime)
  if (Number.isNaN(d.getTime())) return 'Not set'
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

/** Ticks every second (duration, on-air mark and idle countdown). */
function useNow() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  return now
}

export function NlControlRoom(props: NlControlRoomProps) {
  const { productions, pendingStatus, isPhone, isLoading, onNew, onRestore, onOptions, onActivate } = props
  const now = useNow()
  const selectedId = useProductionStore((s) => s.activeProductionId)
  const catalogueSources = useSourcesStore((s) => s.sources)

  const running = [...productions].filter((p) => p.status === 'active').sort(byName)
  const others = [...productions].filter((p) => p.status !== 'active').sort(byName)

  // One picture at a time (spec §4.3).
  const [userChoice, setUserChoice] = useState<string | null>(null)
  const playable = running.filter((p) => !!p.pgmWhepEndpoint && pendingStatus[p.id] !== 'deactivate')
  const playingId = pickPlayingCard(playable.map((p) => p.id), userChoice, selectedId)
  const playing = playable.find((p) => p.id === playingId) ?? null
  const { picture, watchable, pictureRef, retry } = useControlRoomPicture(
    playing ? { productionId: playing.id, endpoint: playing.pgmWhepEndpoint! } : null,
  )
  // Switching cards mutes again (spec §4.4).
  const [soundOn, setSoundOn] = useState(false)
  useEffect(() => { setSoundOn(false) }, [playingId])

  // Activate with things to check asks first (#318 item 6).
  const [confirm, setConfirm] = useState<{ production: Production; items: ReadyItem[] } | null>(null)
  function requestActivate(p: Production) {
    const items = readyCheck({ production: p, sources: catalogueSources, outputs: props.outputs, productions })
    const { verdict } = readyVerdict(items)
    if (verdict === 'cannot-start') {
      onOptions(p.id, items.find((i) => i.level === 'cannot-start')?.target)
      return
    }
    if (verdict === 'check') { setConfirm({ production: p, items }); return }
    onActivate(p.id)
  }

  return (
    <NlSurface className="flex flex-col gap-5 min-h-full p-4 rounded-[var(--nl-radius-panel)]">
      <header className="flex flex-wrap items-center gap-3">
        <p className="m-0 mr-auto text-xs text-[var(--nl-text-muted)]">
          {plural(productions.length, 'production')}
          {isLoading && <span className="ml-2">Refreshing…</span>}
        </p>
        {isPhone
          ? <p className="m-0 text-xs text-[var(--nl-text-muted)]">{PHONE_READ_ONLY_NOTE}</p>
          : (
            <>
              <NlButton onClick={onRestore}>Restore from file</NlButton>
              <NlButton variant="primary" onClick={onNew}>New production</NlButton>
            </>
          )}
      </header>

      {running.length > 0 && (
        <section aria-labelledby="nl-cr-running" className="flex flex-col gap-2">
          <h2 id="nl-cr-running" className="m-0 text-sm font-semibold normal-case tracking-normal">Running now</h2>
          {running.map((p) => (
            <RunningCard
              key={p.id}
              production={p}
              now={now}
              props={props}
              isPlaying={p.id === playingId}
              picture={p.id === playingId ? picture : null}
              watchable={watchable}
              pictureRef={p.id === playingId ? pictureRef : undefined}
              soundOn={soundOn}
              onSound={setSoundOn}
              onShowPicture={() => setUserChoice(p.id)}
              onRetry={retry}
            />
          ))}
        </section>
      )}

      <section aria-labelledby="nl-cr-others" className="flex flex-col gap-2">
        <h2 id="nl-cr-others" className="m-0 text-sm font-semibold normal-case tracking-normal">
          {running.length > 0 ? 'Not running' : 'Productions'}
        </h2>
        {others.length === 0
          ? <p className="m-0 text-xs text-[var(--nl-text-muted)]">{productions.length === 0 ? 'No productions yet.' : 'Every production is running.'}</p>
          : (
            <NlPanel className="p-0 gap-0">
              <ul className="m-0 p-0 list-none">
                {others.map((p) => (
                  <OtherRow key={p.id} production={p} props={props} onActivate={() => requestActivate(p)} />
                ))}
              </ul>
            </NlPanel>
          )}
      </section>

      {confirm && (
        <ActivateConfirm
          production={confirm.production}
          items={confirm.items}
          onCancel={() => setConfirm(null)}
          onOpenOptions={(target) => { setConfirm(null); onOptions(confirm.production.id, target) }}
          onStart={() => { setConfirm(null); onActivate(confirm.production.id) }}
        />
      )}
    </NlSurface>
  )
}

// ---------------------------------------------------------------------------
// Running card
// ---------------------------------------------------------------------------

interface RunningCardProps {
  production: Production
  now: number
  props: NlControlRoomProps
  isPlaying: boolean
  picture: PictureState | null
  watchable: boolean
  pictureRef?: (el: Element | null) => void
  soundOn: boolean
  onSound: (on: boolean) => void
  onShowPicture: () => void
  onRetry: () => void
}

function RunningCard({ production: p, now, props, isPlaying, picture, watchable, pictureRef, soundOn, onSound, onShowPicture, onRetry }: RunningCardProps) {
  const { outputs, pendingStatus, isPhone, stromHost, onOptions, onDeactivate } = props
  const pending = pendingStatus[p.id]
  const runningFor = formatRunningFor(p.startedAt, now)
  const health = outputHealth(p, outputs)
  const isOnAir = getProgramMode(p.airTime ? new Date(p.airTime).getTime() : null, now) === 'onair'
  const connected = p.subscriberCount ?? 0

  // Idle countdown from the backend's expiry time, as in Classic.
  const idleRemainingMs = p.idleExpiresAt != null ? Math.max(0, p.idleExpiresAt - now) : null
  const idleRemainingSec = idleRemainingMs !== null ? Math.ceil(idleRemainingMs / 1000) : null
  const isDeactivating = idleRemainingMs === 0 || pending === 'deactivate'
  const showIdle = idleRemainingSec !== null && idleRemainingSec <= 60 && connected === 0
  const idleText = isDeactivating
    ? 'Deactivating…'
    : idleRemainingSec !== null ? `Idle: deactivating in ${Math.floor(idleRemainingSec / 60)}:${String(idleRemainingSec % 60).padStart(2, '0')}` : ''

  return (
    <article
      aria-label={p.name}
      className="grid gap-4 p-3 rounded-[var(--nl-radius-panel)] bg-[var(--nl-panel)] shadow-[inset_4px_0_0_var(--nl-on-air)] md:grid-cols-[minmax(200px,300px)_minmax(0,1fr)_auto] items-center"
    >
      <CardPicture
        name={p.name}
        hasEndpoint={!!p.pgmWhepEndpoint}
        isPlaying={isPlaying}
        picture={picture}
        watchable={watchable}
        pictureRef={pictureRef}
        soundOn={soundOn}
        onSound={onSound}
        onShowPicture={onShowPicture}
        onRetry={onRetry}
      />

      <div className="flex flex-col gap-2 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          {isOnAir && <NlStatus state="onAir" />}
          <span className="text-xs text-[var(--nl-text-muted)]">{connected === 1 ? '1 person connected' : `${connected} people connected`}</span>
          {showIdle && <NlStatus state="warning" label={idleText} />}
        </div>
        <h3 className="m-0 text-lg font-semibold normal-case tracking-normal truncate">{p.name}</h3>
        <dl className="m-0 flex flex-wrap gap-x-6 gap-y-2">
          {runningFor !== null && (
            <div>
              <dt className="text-xs text-[var(--nl-text-muted)]">Running for</dt>
              <dd className="m-0 nl-mono text-sm" data-testid="running-for">{runningFor}</dd>
            </div>
          )}
          <div>
            <dt className="text-xs text-[var(--nl-text-muted)]">Sources</dt>
            <dd className="m-0 nl-mono text-sm">{sourceCount(p)}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-[var(--nl-text-muted)]">Outputs</dt>
            <dd className="m-0 text-sm flex flex-wrap items-center gap-x-2">
              <span className={cn(health.problems.length > 0 && 'text-[var(--nl-warning)]')}>{health.text}</span>
              {health.problems.map((problem) => problem.linkable
                ? (
                  <Link key={problem.outputId} to={outputProblemLink(problem.outputId)} title={problem.error || undefined} className="text-[var(--nl-warning)] underline">
                    {problem.name}
                  </Link>
                )
                : <span key={problem.outputId} title={problem.error || undefined} className="text-[var(--nl-warning)]">{problem.name}</span>)}
            </dd>
          </div>
        </dl>
        <div className="flex flex-wrap items-center gap-1.5">
          <ProductionEndpointPills production={p} outputs={outputs as ApiOutput[]} stromHost={stromHost} />
        </div>
        <DeletionWarnings production={p} />
        {p.activationWarnings && p.activationWarnings.length > 0 && (
          <ul aria-label="Activation warnings" className="m-0 p-0 list-none text-xs text-[var(--nl-warning)]">
            {p.activationWarnings.map((w, i) => <li key={i}>{w.message}</li>)}
          </ul>
        )}
        <StatusErrorAlert production={p} props={props} />
      </div>

      <div className="flex flex-row md:flex-col gap-2 items-stretch">
        <Link
          to={`/studio?production=${p.id}`}
          onClick={(e) => { if (isDeactivating) e.preventDefault() }}
          aria-disabled={isDeactivating || undefined}
          className={cn(
            'inline-flex items-center justify-center h-8 px-3 text-[13px] font-semibold rounded-[var(--nl-radius-control)] no-underline',
            'bg-[var(--nl-accent-fill)] hover:bg-[var(--nl-accent-fill-hover)] text-[var(--nl-text-on-fill)]',
            isDeactivating && 'opacity-50 pointer-events-none',
          )}
        >
          Open production
        </Link>
        {!isPhone && <NlButton onClick={() => onOptions(p.id)} disabled={isDeactivating}>Options</NlButton>}
        {!isPhone && (
          <NlButton onClick={() => onDeactivate(p.id)} disabled={isDeactivating}>
            {isDeactivating ? 'Deactivating…' : 'Deactivate'}
          </NlButton>
        )}
        <MoreMenu production={p} props={props} canDelete={false} />
      </div>
    </article>
  )
}

interface CardPictureProps {
  name: string
  hasEndpoint: boolean
  isPlaying: boolean
  picture: PictureState | null
  watchable: boolean
  pictureRef?: (el: Element | null) => void
  soundOn: boolean
  onSound: (on: boolean) => void
  onShowPicture: () => void
  onRetry: () => void
}

function CardPicture({ name, hasEndpoint, isPlaying, picture, watchable, pictureRef, soundOn, onSound, onShowPicture, onRetry }: CardPictureProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const stream = isPlaying ? picture?.stream ?? null : null
  const status = isPlaying ? picture?.status ?? 'idle' : 'idle'

  useEffect(() => {
    const el = videoRef.current
    if (!el) return
    if (el.srcObject !== stream && stream) el.srcObject = stream
  }, [stream])

  // Not watchable → pause at once; watchable again → play (spec §4.2).
  useEffect(() => {
    const el = videoRef.current
    if (!el || !stream) return
    if (watchable) {
      try { void el.play()?.catch(() => {}) } catch { /* not supported (tests) */ }
    } else {
      try { el.pause() } catch { /* not supported (tests) */ }
    }
  }, [watchable, stream])

  useEffect(() => { if (videoRef.current) videoRef.current.muted = !soundOn }, [soundOn, stream])

  const overlay = !hasEndpoint
    ? 'No picture yet'
    : !isPlaying
      ? null
      : status === 'connecting' || status === 'waiting' ? 'Connecting…'
      : status === 'lost' ? 'Picture lost'
      : status === 'failed' ? 'Picture lost'
      : status === 'paused' ? 'Paused'
      : null

  return (
    <div
      ref={pictureRef}
      className="relative aspect-video w-full rounded-[6px] overflow-hidden bg-black"
      data-testid="card-picture"
      data-status={isPlaying ? status : 'not-playing'}
    >
      {isPlaying && (
        <video
          ref={videoRef}
          aria-label={`Program picture of ${name}`}
          autoPlay
          muted
          playsInline
          className="w-full h-full object-contain"
        />
      )}
      {overlay && (
        <p role="status" className="absolute inset-0 m-0 flex items-center justify-center text-sm text-white bg-black/50">
          {overlay}
        </p>
      )}
      {hasEndpoint && !isPlaying && (
        <div className="absolute inset-0 flex items-center justify-center">
          <NlButton onClick={onShowPicture}>Show picture</NlButton>
        </div>
      )}
      {isPlaying && status === 'failed' && (
        <div className="absolute bottom-2 inset-x-0 flex justify-center">
          <NlButton size="sm" onClick={onRetry}>Retry</NlButton>
        </div>
      )}
      {isPlaying && (status === 'playing' || status === 'paused') && (
        <NlButton
          size="sm"
          className="absolute bottom-2 right-2"
          selected={soundOn}
          onClick={() => onSound(!soundOn)}
          aria-label={soundOn ? `Turn sound off for ${name}` : `Turn sound on for ${name}`}
        >
          {soundOn ? 'Sound on' : 'Sound off'}
        </NlButton>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// The list of the other productions
// ---------------------------------------------------------------------------

/** The production's activate/deactivate error, kept until dismissed or the next try (studio#394). */
function StatusErrorAlert({ production: p, props }: { production: Production; props: NlControlRoomProps }) {
  const { statusError, onDismissStatusError } = props
  if (statusError?.prodId !== p.id) return null
  return (
    <div role="alert" className="flex items-start gap-2 text-xs text-[var(--nl-warning)]">
      <span className="min-w-0 pt-1">{statusError.message}</span>
      <NlButton size="sm" variant="ghost" className="shrink-0" onClick={() => onDismissStatusError(p.id)} aria-label={`Dismiss error for ${p.name}`}>
        Dismiss
      </NlButton>
    </div>
  )
}

function OtherRow({ production: p, props, onActivate }: { production: Production; props: NlControlRoomProps; onActivate: () => void }) {
  const { outputs, productions, pendingStatus, isPhone, onOptions, missingSecretsOf } = props
  const catalogueSources = useSourcesStore((s) => s.sources)
  const pending = pendingStatus[p.id]
  const isActivating = p.status === 'activating' || pending === 'activate'
  const missingSecrets = isActivating ? [] : missingSecretsOf(p)
  const items = isActivating ? [] : readyCheck({ production: p, sources: catalogueSources, outputs, productions })
  const { verdict, text } = readyVerdict(items)
  const outputCount = p.outputAssignments.length

  return (
    <li className="grid gap-3 px-4 py-3 border-b border-[var(--nl-line)] last:border-b-0 md:grid-cols-[minmax(180px,1.4fr)_minmax(0,1fr)_150px_auto] items-center">
      <div className="flex items-start gap-2.5 min-w-0">
        <span aria-hidden="true" className={cn('mt-1.5 inline-block w-2 h-2 rounded-full shrink-0', isActivating ? 'bg-[var(--nl-accent)]' : 'shadow-[inset_0_0_0_1.5px_var(--nl-text-muted)]')} />
        <div className="min-w-0 flex flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <b className="font-semibold text-[15px] truncate">{p.name}</b>
            {!isActivating && p.autoDeactivated && <NlStatus state="off" label="Shut down when idle" />}
          </div>
          {isActivating && <span className="text-xs text-[var(--nl-text-muted)]">Starting…</span>}
          {/* Quiet: nothing when ready, grey text to check, a yellow dot when it cannot start (#318 item 5). */}
          {verdict === 'check' && <span className="text-xs text-[var(--nl-text-muted)]" data-testid="ready-hint">{text}</span>}
          {verdict === 'cannot-start' && (
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--nl-text-muted)]" data-testid="ready-hint">
              <span aria-hidden="true" className="inline-block w-2 h-2 rounded-full bg-[var(--nl-warning)]" />
              {text}
            </span>
          )}
          {recordingOutputMissing(p.sources, p.outputAssignments.map((a) => a.outputId), outputs) && (
            <p role="alert" className="m-0 text-xs text-[var(--nl-warning)]">{RECORD_NO_OUTPUT_WARNING}</p>
          )}
          {missingSecrets.length > 0 && (
            <p role="alert" className="m-0 text-xs text-[var(--nl-warning)]" title={missingSecretsMessage(missingSecrets)}>
              Set before going live:{' '}
              {missingSecrets.map((m, i) => (
                <span key={`${m.kind}:${m.id}`}>
                  {i > 0 && '; '}
                  <Link to={editLink(m.kind, m.id)} className="underline">{m.name}</Link>
                  {' '}({m.fields.map((f) => secretLabel(f, m.kind)).join(', ')})
                </span>
              ))}
            </p>
          )}
          <DeletionWarnings production={p} />
          <StatusErrorAlert production={p} props={props} />
        </div>
      </div>
      <div className="text-xs text-[var(--nl-text-muted)]">
        {sourceCount(p) > 0 ? plural(sourceCount(p), 'source') : 'No sources'}
        <br />
        {outputCount > 0 ? plural(outputCount, 'output') : 'No outputs'}
      </div>
      <div className="text-xs text-[var(--nl-text-muted)]">
        <span className="md:hidden">Air time: </span>{airTimeText(p.airTime)}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {!isPhone && (
          <NlButton onClick={onActivate} disabled={isActivating}>
            {isActivating ? 'Activating…' : 'Activate'}
          </NlButton>
        )}
        {!isPhone && <NlButton onClick={() => onOptions(p.id)} disabled={isActivating}>Options</NlButton>}
        <MoreMenu production={p} props={props} canDelete={!isActivating} />
      </div>
    </li>
  )
}

/** Sources, outputs and graphics deleted since the production was set up. */
function DeletionWarnings({ production }: { production: Production }) {
  const warnings = production.deletionWarnings ?? []
  if (warnings.length === 0) return null
  const groups: [string, string][] = [['source', 'Sources'], ['output', 'Outputs'], ['graphic', 'Graphics']]
  const parts = groups
    .map(([type, label]) => {
      const names = warnings.filter((w) => w.type === type).map((w) => w.name)
      return names.length > 0 ? `${label}: ${names.join(', ')}` : null
    })
    .filter((x): x is string => x !== null)
  return (
    <p role="alert" aria-label="Deletion warning" className="m-0 text-xs text-[var(--nl-warning)]">
      Deleted since it was set up. {parts.join('. ')}
    </p>
  )
}

/** Recordings, Save to file and Delete (#318 item 4): the same functions as Classic. */
function MoreMenu({ production, props, canDelete }: { production: Production; props: NlControlRoomProps; canDelete: boolean }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!rootRef.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])
  const item = 'block w-full text-left px-3 py-2 rounded-[var(--nl-radius-control)] text-[13px] bg-transparent border-0 cursor-pointer text-[var(--nl-text)] hover:bg-[var(--nl-button-hover)] no-underline'
  return (
    <div ref={rootRef} className="relative">
      <NlButton aria-label={`More for ${production.name}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>•••</NlButton>
      {open && (
        <div role="menu" aria-label={`More for ${production.name}`} className="absolute right-0 top-full mt-1 z-20 min-w-[170px] p-1.5 rounded-[8px] bg-[var(--nl-popover)] shadow-lg">
          <Link role="menuitem" className={item} to={`/setup?tab=recordings&production=${encodeURIComponent(production.id)}`}>Recordings</Link>
          <button role="menuitem" type="button" className={item} onClick={() => { setOpen(false); props.onSaveFile(production.id) }}>Save to file</button>
          {!props.isPhone && (
            <button
              role="menuitem"
              type="button"
              className={cn(item, 'disabled:opacity-50 disabled:cursor-not-allowed')}
              disabled={!canDelete || production.status === 'active'}
              title={production.status === 'active' ? 'Deactivate the production before deleting it' : undefined}
              onClick={() => { setOpen(false); props.onDelete(production.id) }}
            >
              Delete
            </button>
          )}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Activate with things to check (#318 item 6)
// ---------------------------------------------------------------------------

function ActivateConfirm({ production, items, onCancel, onOpenOptions, onStart }: {
  production: Production
  items: readonly ReadyItem[]
  onCancel: () => void
  onOpenOptions: (target: ReadyTarget | undefined) => void
  onStart: () => void
}) {
  const checks = items.filter((i) => i.level === 'check')
  // NlDialog (OL-124c, #370), not the Classic Modal frame; Cancel has focus.
  return (
    <NlDialog
      title={`Start ${production.name}?`}
      onCancel={onCancel}
      className="max-w-md"
      actions={<>
        <NlButton autoFocus onClick={onCancel}>Cancel</NlButton>
        <NlButton onClick={() => onOpenOptions(checks[0]?.target)}>Open options</NlButton>
        <NlButton variant="primary" onClick={onStart}>Start anyway</NlButton>
      </>}
    >
      <p className="m-0 text-[var(--nl-text)]">{readyVerdict(items).text}:</p>
      <ul className="m-0 pl-5 text-[var(--nl-text)]">
        {checks.map((i) => <li key={i.key}>{i.message}</li>)}
      </ul>
    </NlDialog>
  )
}
