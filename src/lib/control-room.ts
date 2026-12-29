// ─── Control room (OL-115, studio#318; spec open-live docs/specs/ol-115-control-room.md) ───
// Pure helpers for the new-look control room and the one live picture it
// plays. The picture is a WHEP session on the production's `pgmWhepEndpoint`
// through open-live's WHEP proxy. It opens no controller WebSocket and sends no
// KEEP_ALIVE, so it never counts as somebody using the production (spec §4.1).
import type { OutputError } from '@/lib/api'

/** Not watchable this long without a break → the stream is closed (spec §4.2). */
export const CARD_PICTURE_CLOSE_AFTER_MS = 30_000
/** ICE `disconnected` this long → the picture counts as lost (spec §4.4). */
export const PICTURE_DISCONNECTED_GRACE_MS = 5_000
/** Automatic retries after a lost picture; then the card shows Retry (spec §4.4). */
export const PICTURE_RETRY_DELAYS_MS: readonly number[] = [3_000, 6_000, 12_000]
/** WHEP POSTs per minute from the card, within the proxy's 10 per minute per IP. */
export const PICTURE_MAX_POSTS_PER_MINUTE = 4

/** The production's own WHEP output: no catalogue entry. */
const VIRTUAL_WHEP_OUTPUT_ID = '__whep__'

/** `H:MM:SS` since `startedAt`, clamped at 0; null without a usable `startedAt` (spec §4.4). */
export function formatRunningFor(startedAt: string | undefined, now: number): string | null {
  if (!startedAt) return null
  const start = Date.parse(startedAt)
  if (!Number.isFinite(start)) return null
  const total = Math.max(0, Math.floor((now - start) / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export interface OutputProblem {
  outputId: string
  name: string
  /** The newest error text of every failing part of this output, one per line. */
  error: string
  /** Whether the output has a catalogue entry that a link can open. */
  linkable: boolean
}

export interface OutputHealth {
  total: number
  problems: OutputProblem[]
  /** "4 running", "1 of 4 has a problem", "None". */
  text: string
}

/**
 * The state of a running production's outputs in plain words (#318 item 3).
 * "Running" means no error is known (`outputErrors`, open-live#701), not that
 * the receiver has the picture.
 */
export function outputHealth(
  production: { outputAssignments: readonly { outputId: string }[]; outputErrors?: readonly OutputError[] },
  outputs: readonly { id: string; name: string }[],
): OutputHealth {
  const ids = [...new Set(production.outputAssignments.map((a) => a.outputId))]
  const total = ids.length
  const problems: OutputProblem[] = []
  for (const id of ids) {
    const errors = (production.outputErrors ?? []).filter((e) => e.outputId === id)
    if (errors.length === 0) continue
    const catalogue = outputs.find((o) => o.id === id)
    problems.push({
      outputId: id,
      name: catalogue?.name ?? errors[0]!.outputName,
      error: errors.map((e) => e.error).filter(Boolean).join('\n'),
      linkable: !!catalogue && id !== VIRTUAL_WHEP_OUTPUT_ID,
    })
  }
  const text = total === 0
    ? 'None'
    : problems.length === 0
      ? `${total} running`
      : `${problems.length} of ${total} ${problems.length === 1 ? 'has' : 'have'} a problem`
  return { total, problems, text }
}

/**
 * Which running card plays the one picture (spec §4.3): the user's choice while
 * it runs, else the selected production if it runs, else the first in page order.
 * `running` lists the cards that can play (active, with a `pgmWhepEndpoint`).
 */
export function pickPlayingCard(running: readonly string[], userChoice: string | null, selected: string | null): string | null {
  if (userChoice && running.includes(userChoice)) return userChoice
  if (selected && running.includes(selected)) return selected
  return running[0] ?? null
}

// ---------------------------------------------------------------------------
// The one picture: a small state machine around a WHEP client
// ---------------------------------------------------------------------------

export interface PictureClientCallbacks {
  onVideoTrack: (stream: MediaStream) => void
  onConnected: () => void
  onDisconnected: () => void
  onError: (message: string) => void
}

/** What the controller needs of `WhepClient` (src/lib/webrtc.ts). */
export interface PictureClient {
  connect(): Promise<boolean>
  /** Closes the peer connection and sends the WHEP DELETE. */
  disconnect(): Promise<void>
}

export type PictureClientFactory = (endpoint: string, callbacks: PictureClientCallbacks) => PictureClient

/**
 * - `idle`: nothing to play.
 * - `waiting`: a card is chosen but not watchable, and no stream is open.
 * - `connecting` / `playing`: as it says.
 * - `paused`: the stream is open but the card is not watchable (closes after 30 s).
 * - `lost`: the connection was lost; a retry is scheduled.
 * - `failed`: three retries failed; the card shows Retry.
 */
export type PictureStatus = 'idle' | 'waiting' | 'connecting' | 'playing' | 'paused' | 'lost' | 'failed'

export interface PictureState {
  productionId: string | null
  status: PictureStatus
  stream: MediaStream | null
}

/**
 * Owns at most one WHEP session for the whole control room page (spec §4.3).
 * Switching to another production closes the current session with a DELETE
 * before the next POST, so there are never two at once. Not watchable → paused
 * at once, closed after `CARD_PICTURE_CLOSE_AFTER_MS` without a break (§4.2).
 */
export class ControlRoomPicture {
  private productionId: string | null = null
  private endpoint: string | null = null
  private watchable = false
  private status: PictureStatus = 'idle'
  private stream: MediaStream | null = null
  private client: PictureClient | null = null
  /** Bumped for every session, so callbacks of an old one are ignored. */
  private generation = 0
  /** The DELETE of the previous session; the next POST waits for it. */
  private closing: Promise<void> = Promise.resolve()
  private closeTimer: ReturnType<typeof setTimeout> | null = null
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private disconnectTimer: ReturnType<typeof setTimeout> | null = null
  /** Failed attempts since the last good connection. */
  private failures = 0
  /** Times of the recent WHEP POSTs (rate limit). */
  private postTimes: number[] = []
  /** A connection is due once the card is watchable again. */
  private wantReconnect = false
  private disposed = false

  constructor(
    private readonly createClient: PictureClientFactory,
    private readonly onChange: (state: PictureState) => void,
    private readonly now: () => number = () => Date.now(),
  ) {}

  getState(): PictureState {
    return { productionId: this.productionId, status: this.status, stream: this.stream }
  }

  /** The card that plays (null: none). Another production or endpoint closes the current stream at once. */
  setTarget(productionId: string | null, endpoint: string | null): void {
    if (this.disposed) return
    const id = productionId && endpoint ? productionId : null
    const url = id ? endpoint : null
    if (id === this.productionId && url === this.endpoint) return
    this.closeSession()
    this.productionId = id
    this.endpoint = url
    this.failures = 0
    this.wantReconnect = false
    this.setStatus(id ? 'waiting' : 'idle')
    if (id && this.watchable) this.open()
  }

  /** Visible tab and at least half of the picture in view (spec §4.2). */
  setWatchable(watchable: boolean): void {
    if (this.disposed || watchable === this.watchable) return
    this.watchable = watchable
    if (!this.productionId) return
    if (!watchable) {
      // Only an open stream is "paused". Waiting out the rate limit (no client
      // yet) stays "connecting": the retry opens it once watchable again.
      if (this.client && (this.status === 'playing' || this.status === 'connecting')) this.setStatus('paused')
      if (this.client && !this.closeTimer) {
        this.closeTimer = setTimeout(() => {
          this.closeTimer = null
          this.closeSession()
          this.setStatus('waiting')
        }, CARD_PICTURE_CLOSE_AFTER_MS)
      }
      return
    }
    this.clearCloseTimer()
    if (this.client) {
      if (this.status === 'paused') this.setStatus(this.stream ? 'playing' : 'connecting')
    } else if (this.status === 'waiting' || this.wantReconnect) {
      this.wantReconnect = false
      this.open()
    }
  }

  /** The card's Retry button after the automatic retries ran out. */
  retry(): void {
    if (this.disposed || !this.productionId) return
    this.failures = 0
    this.clearRetryTimer()
    this.closeSession()
    if (this.watchable) this.open()
    else this.setStatus('waiting')
  }

  /** Leaving the page: close at once with DELETE. */
  dispose(): void {
    this.closeSession()
    this.disposed = true
    this.productionId = null
    this.endpoint = null
    this.status = 'idle'
  }

  /** Mounted (again, e.g. React StrictMode): the next `setTarget` plays. */
  resume(): void {
    this.disposed = false
  }

  private open(): void {
    const endpoint = this.endpoint
    if (!endpoint || this.disposed) return
    // Never more than PICTURE_MAX_POSTS_PER_MINUTE POSTs in a minute.
    const t = this.now()
    this.postTimes = this.postTimes.filter((p) => t - p < 60_000)
    if (this.postTimes.length >= PICTURE_MAX_POSTS_PER_MINUTE) {
      if (this.status !== 'lost') this.setStatus('connecting')
      this.scheduleRetry(60_000 - (t - this.postTimes[0]!))
      return
    }
    this.postTimes.push(t)
    const gen = ++this.generation
    this.setStatus('connecting')
    const mine = () => gen === this.generation && !this.disposed
    const client = this.createClient(endpoint, {
      onVideoTrack: (stream) => {
        if (!mine()) return
        // Only the main program track is heard (spec §4.4).
        stream.getAudioTracks().forEach((track, i) => { track.enabled = i === 0 })
        stream.onaddtrack = () => stream.getAudioTracks().forEach((track, i) => { track.enabled = i === 0 })
        this.stream = stream
        this.emit()
      },
      onConnected: () => {
        if (!mine()) return
        this.clearDisconnectTimer()
        this.failures = 0
        this.setStatus(this.watchable ? 'playing' : 'paused')
      },
      onDisconnected: () => {
        if (!mine() || this.disconnectTimer) return
        this.disconnectTimer = setTimeout(() => {
          this.disconnectTimer = null
          if (mine()) this.lose()
        }, PICTURE_DISCONNECTED_GRACE_MS)
      },
      onError: () => { if (mine()) this.lose() },
    })
    this.client = client
    // The previous session's DELETE goes first (spec §4.3: close before open).
    void this.closing.then(() => {
      if (!mine()) return
      void client.connect()
    })
  }

  /** Connection lost, a failed POST (a 429 too) or ICE failure: retry after 3, 6 and 12 s. */
  private lose(): void {
    this.closeSession()
    const delay = PICTURE_RETRY_DELAYS_MS[this.failures]
    this.failures++
    if (delay === undefined) {
      this.setStatus('failed')
      return
    }
    this.setStatus('lost')
    this.scheduleRetry(delay)
  }

  private scheduleRetry(delay: number): void {
    this.clearRetryTimer()
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      if (!this.productionId || this.disposed) return
      if (this.watchable) this.open()
      else this.wantReconnect = true
    }, delay)
  }

  /** Ends the current session (DELETE) and every timer; keeps the target. */
  private closeSession(): void {
    this.generation++
    this.clearCloseTimer()
    this.clearRetryTimer()
    this.clearDisconnectTimer()
    const client = this.client
    this.client = null
    this.stream = null
    if (client) {
      // Tear down now; the next POST waits until this DELETE has been sent.
      this.closing = Promise.all([this.closing, client.disconnect()]).then(() => undefined, () => undefined)
    }
  }

  private clearCloseTimer(): void { if (this.closeTimer) { clearTimeout(this.closeTimer); this.closeTimer = null } }
  private clearRetryTimer(): void { if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null } }
  private clearDisconnectTimer(): void { if (this.disconnectTimer) { clearTimeout(this.disconnectTimer); this.disconnectTimer = null } }

  private setStatus(status: PictureStatus): void {
    this.status = status
    this.emit()
  }

  private emit(): void {
    if (!this.disposed) this.onChange(this.getState())
  }
}
