import { useState, useEffect, useId, type ReactNode } from 'react'
import { useEditFromLink } from '@/hooks/useEditFromLink'
import { useSourcesStore, type Source } from '@/store/sources.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useProductionStore } from '@/store/production.store'
import { useGatewaysStore } from '@/store/gateways.store'
import { hasPendingSecret, usePendingSecretsStore } from '@/store/pendingSecrets.store'
import { refreshServerInfo, useServerInfo } from '@/hooks/useServerInfo'
import { ApiError, sourcesApi, type AudioStreamsResponse, type HtmlSourceAuth, type HtmlSourceAuthInput, type SrtConnect, type StreamType } from '@/lib/api'
import { openHtmlAuthPopup, originOf, maskCredential } from '@/lib/htmlSourceAuthPopup'
import { heartbeatAge, indexGatewaysBySource } from '@/lib/gateway'
import { DEFAULT_RELAY, bareQueryKeyError, buildListenerAddress, buildRelayAddress, chosenRelay, dialInAddress, dialInUnknownReason, isCallerAddress, listenerEditAddress, listenerPort, maskedPassphraseError, offeredDirection, passphraseError, passphraseOf, relayAddressPatch, relayNameOf, rendezvousError, srtConnectWarningText, srtDirection, srtRowLabel, srtSaveErrorMessage, stripPassphrase, type SrtDirection, type SrtOffer } from '@/lib/srt'
import { EFP_AUDIO_STREAM_NOTE, audioStreamIndexPatch, efpIgnoredAudioStreamNote, supportsAudioStreamSelection } from '@/lib/audio-stream-index'
import { AUDIO_STREAMS_WHERE_HINT, AUDIO_TRACKS_LIVE_MESSAGE, audioTracksConflictMessage, editAudioTracksPatch, initialAudioTrackRows, newAudioTracksBody, type AudioTrackRow, type AudioTracksBody, type StoredAudioTracks } from '@/lib/audio-tracks'
import { AudioTracksFields } from './AudioTracksFields'
import { AudioStreamsModal } from './AudioStreamsModal'
import { Button } from '@/components/ui/Button'
import { StatusDot } from '@/components/ui/StatusDot'
import { Modal } from '@/components/ui/Modal'
import { InlineCopyButton } from '@/components/ui/InlineCopyButton'
import { DirectionToggle, ListenerFields, RELAY_LABEL, RelayFields, RemovePassphraseButton, RunWithoutPassphrase, SrtWarning, inputCls, labelCls, listenerPortFor, listenerReady, useFieldClasses, useListenerPortMode, useSrtOffer } from '@/components/ui/SrtDirectionFields'
import { NlButton } from '@/components/new-look/NlButton'
import { nlForm } from '@/components/new-look/nlForm'
import { useLook } from '@/store/look.store'
import { ClipReferenceFields } from '@/components/ui/ClipReferenceFields'
import { emptyClipRef, parseClipRef, serializeClipRef, validateClipRef, type ClipRefState } from '@/lib/clipRef'
import { useIsPhone } from '@/hooks/usePhoneLayout'
import { LATENCY_DEFAULT_MS, LATENCY_MAX_MS, LATENCY_MIN_MS, validateLatency } from '@/lib/latency'
import { saveErrorMessage } from '@/lib/storageConnection'

export function timeSince(ts: number): string {
  const secs = Math.floor((Date.now() - ts) / 1000)
  if (secs < 5) return 'just now'
  if (secs < 60) return `${secs}s ago`
  return `${Math.floor(secs / 60)}m ago`
}

export const STREAM_TYPE_LABELS: Record<StreamType, string> = {
  srt: 'MPEG-TS/SRT',
  efp: 'EFP/SRT',
  whip: 'WHIP',
  test1: 'Pinwheel',
  test2: 'Colors',
  html: 'HTML',
  clip: 'Clip',
}

export const STREAM_TYPE_HAS_ADDRESS: Record<StreamType, boolean> = {
  srt: true,
  efp: true,
  whip: false,
  test1: false,
  test2: false,
  html: true,
  clip: false,
}

export const STREAM_TYPE_HAS_LATENCY: Record<StreamType, boolean> = {
  srt: true,
  efp: true,
  whip: false,
  test1: false,
  test2: false,
  html: false,
  clip: false,
}

const CREATABLE_STREAM_TYPES: StreamType[] = ['srt', 'efp', 'html', 'clip']

export function isSrt(t: StreamType): boolean {
  return t === 'srt' || t === 'efp'
}

export const LISTENER_LABEL = 'Listener'
export const CALLER_LABEL = 'Caller'

// ─── Authenticated HTML sources (studio#129, backing open-live #332 spec) ─────
// The accepted spec (`open-live` docs/specs/authenticated-html-sources.md) makes
// v1's authentication a scoped, rotatable **header credential** (Design B) —
// stored encrypted at rest, write-only over the API, masked on read. The issue's
// original "forward live session cookies" sketch (Design A) was rejected outright
// and has NO backend endpoint, so it is deliberately not built here.
//
// The "Interactive (Popup)" affordance opens the provider's login page in a
// popup and captures a token the page voluntarily posts back (origin-validated),
// which the operator applies as the header credential. HttpOnly cookies are, by
// design, unreadable from the popup — no cookie is ever harvested or forwarded.
export const DEFAULT_HEADER_NAME = 'Authorization'
// Header-name allowlist mirrors the backend's token-header rule (RFC 7230 tchar,
// max 64), so the operator gets inline feedback before the PATCH round-trips.
const HEADER_NAME_RE = /^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,64}$/

/** Whether a source already has a stored header credential (masked echo from the API). */
function hasStoredHeaderValue(auth: HtmlSourceAuth | undefined): boolean {
  return auth?.mode === 'header' && auth.header?.valueSet === true
}

/**
 * Status-aware inline message for a failed credential save/clear (studio#154).
 * Only a real 409 (the backend's on-air guard) gets the on-air explanation —
 * every other failure previously claimed the same thing regardless of cause.
 */
function authErrorMessage(err: unknown, action: 'save' | 'clear'): string {
  if (err instanceof ApiError) {
    if (err.status === 409) {
      return `Could not ${action} the credential — the source is on air. Take it off air and try again.`
    }
    if (err.status >= 400 && err.status < 500) {
      return err.message || `Could not ${action} the credential — the request was rejected.`
    }
    return `Server error — the credential was not ${action === 'save' ? 'stored' : 'cleared'}. Try again shortly.`
  }
  return `Could not ${action} the credential.`
}

interface EditState {
  id: string
  name: string
  streamType: StreamType
  latency: string
  /** MPEG-TS/SRT: the audio tracks in strip order, as typed/selected (ADR-006, OL-91). */
  audioTracks: AudioTrackRow[]
  /** The audio fields as loaded, so Save only PATCHes what changed (studio#286). */
  storedAudio: StoredAudioTracks
  /** EFP: the index as loaded, so Save can clear a stale one. */
  initialAudioStreamIndex: string
  /** The address as stored (passphrase masked by the backend). */
  stored: string
  /** SRT/EFP: which way the stored address points, read once on open; null otherwise. */
  storedDirection: SrtDirection | null
  /** Whether the stored address carries a passphrase (masked). */
  storedPassphrase: boolean
  /** The backend's dial-in address for the stored address (relay: `srt://<relay>?streamid=<id>`). */
  connect?: SrtConnect
  /** The relay the stored address uses, when it is a relay address. */
  storedRelay: string | null
  /** Relay mode: the relay picked in the form ('' = the stored or first one, see `chosenRelay`). */
  relay: string
  direction: SrtDirection
  /** Caller mode, or HTML: the editable address. */
  address: string
  /** Listener mode: the port the source already holds, kept on save. */
  port: number | null
  manualPort: string
  passphrase: string
  /** Listener mode: the operator asked to remove the stored passphrase. */
  removePassphrase: boolean
  /** A restore left a passphrase to set and the operator chose none (studio#269). */
  runWithoutPassphrase: boolean
  /** Clip type: the reference parsed from the stored `address` JSON. */
  clipRef: ClipRefState
  /** HTML auth (studio#129): whether the interactive-popup credential flow is enabled. */
  authEnabled: boolean
  /** HTML auth: the header name to send the credential under (e.g. Authorization). */
  authHeaderName: string
  /**
   * HTML auth: the freshly-entered or popup-captured credential value, WRITE-ONLY.
   * Never populated from the API (the backend masks it) and never rendered raw —
   * only `maskCredential()` is shown. Cleared on save.
   */
  authHeaderValue: string
  /** HTML auth: whether a credential is already stored server-side (masked echo). */
  authHasStoredValue: boolean
}

/** `stored`: the address the source already has, which stays saveable as is. */
function validateSourceAddress(address: string, streamType: StreamType, direction: SrtDirection, offer: SrtOffer, stored?: string): string | null {
  if (!STREAM_TYPE_HAS_ADDRESS[streamType]) return null
  // Listener and relay addresses are built here, not typed in.
  if (isSrt(streamType) && direction !== 'caller') return null
  if (!address.trim()) return 'Address is required'
  if (streamType === 'html') {
    try { const u = new URL(address); if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error() }
    catch { return 'Must be a valid http:// or https:// URL' }
  } else if (!isCallerAddress(address)) {
    return "Enter the sender's host and port, e.g. srt://sender.example.com:9000?mode=caller"
  } else {
    // A stored address that is not sent again stays saveable as it is.
    if (address.trim() === stored?.trim()) return null
    return bareQueryKeyError(address) ?? rendezvousError(address, offer)
  }
  return null
}

export interface NewSourceDialogProps {
  open: boolean
  /** Called when the dialog closes: after a cancel, or after `onCreated`. */
  onClose: () => void
  /** Called with the new source once it is created. */
  onCreated?: (source: Source) => void
  /** Shown above the form (Production options says where the source goes, studio#329). */
  intro?: ReactNode
}

/**
 * The New Source dialog. Setup's Sources tab and the new-look Production
 * options (studio#329) both use it, so a source is created the same way from
 * either place (`POST /sources`).
 */
export function NewSourceDialog({ open, onClose, onCreated, intro }: NewSourceDialogProps) {
  const addSource = useSourcesStore((s) => s.addSource)
  const updateSourceAuth = useSourcesStore((s) => s.updateSourceAuth)
  const portMode = useListenerPortMode()
  const offer = useSrtOffer()
  const nl = useLook() === 'new'
  const c = useFieldClasses()
  const nameId = useId()
  const typeLabelId = useId()
  const addressId = useId()
  const headerNameId = useId()
  const credentialId = useId()
  // server-info `srt` follows Strom (capabilities, relays, ports): read it
  // again whenever the dialog opens, so the choices are current.
  useEffect(() => {
    if (open) void refreshServerInfo()
  }, [open])
  const [newName, setNewName] = useState('')
  const [newAddress, setNewAddress] = useState('')
  const [newStreamType, setNewStreamType] = useState<StreamType>('srt')
  const [newDirectionChoice, setNewDirection] = useState<SrtDirection>('listener')
  // Listener (or Via relay) chosen while Strom cannot do it falls back to caller.
  const newDirection = offeredDirection(newDirectionChoice, offer)
  const [newRelayChoice, setNewRelay] = useState('')
  const newRelay = chosenRelay(newRelayChoice, offer.relays)
  const [newManualPort, setNewManualPort] = useState('')
  const [newPassphrase, setNewPassphrase] = useState('')
  const [newLatency, setNewLatency] = useState('')
  // Audio tracks for a new MPEG-TS/SRT source (studio#244, studio#286). Manual
  // entry only: there is no source id yet, so no discovery call.
  const [newAudioTracks, setNewAudioTracks] = useState<AudioTrackRow[]>([{ stream: '0', label: '' }])
  const [newAudioStreamError, setNewAudioStreamError] = useState<string | null>(null)
  const [newClipRef, setNewClipRef] = useState<ClipRefState>({ ...emptyClipRef })
  const [addAddressError, setAddAddressError] = useState<string | null>(null)
  // Latency range error (studio#242), shown inline.
  const [addLatencyError, setAddLatencyError] = useState<string | null>(null)
  // A failed New Source POST, shown inline (the call is quiet, so no toast too).
  const [addSaveError, setAddSaveError] = useState<string | null>(null)
  // HTML-auth in New Source (studio#154 item 3): a scoped-down version of the
  // Edit dialog's section — manual entry only, no "Open Interactive Window"
  // popup (that flow assumes an already-persisted source/address) and no
  // "stored value" state (there is nothing stored yet for a brand-new source).
  const [newAuthEnabled, setNewAuthEnabled] = useState(false)
  const [newAuthHeaderName, setNewAuthHeaderName] = useState(DEFAULT_HEADER_NAME)
  const [newAuthHeaderValue, setNewAuthHeaderValue] = useState('')
  const [newAuthError, setNewAuthError] = useState<string | null>(null)

  function resetAdd() {
    setNewName('')
    setNewAddress('')
    setNewStreamType('srt')
    setNewDirection('listener')
    setNewManualPort('')
    setNewPassphrase('')
    setNewRelay('')
    setAddSaveError(null)
    setNewLatency('')
    setNewAudioTracks([{ stream: '0', label: '' }])
    setNewAudioStreamError(null)
    setNewClipRef({ ...emptyClipRef })
    setAddAddressError(null)
    setAddLatencyError(null)
    setNewAuthEnabled(false)
    setNewAuthHeaderName(DEFAULT_HEADER_NAME)
    setNewAuthHeaderValue('')
    setNewAuthError(null)
  }

  const newIsListener = isSrt(newStreamType) && newDirection === 'listener'
  const newIsRelay = isSrt(newStreamType) && newDirection === 'relay'
  const addReady = !!newName.trim() && (!newIsListener || listenerReady(portMode, newManualPort))

  async function handleAdd() {
    if (!addReady) return
    if (newStreamType === 'clip') {
      const refErr = validateClipRef(newClipRef)
      if (refErr) { setAddAddressError(refErr); return }
      const created = await addSource({
        name: newName.trim(),
        address: serializeClipRef(newClipRef),
        streamType: 'clip',
        status: 'inactive',
        color: '#27272a',
      })
      onCreated?.(created)
      close()
      return
    }
    // HTML auth in New Source (studio#154 item 3): same "don't silently
    // discard" rule as Edit — checking Interactive with no credential entered
    // blocks rather than creating a source that looks configured but isn't.
    let newAuthName = ''
    if (newStreamType === 'html' && newAuthEnabled) {
      if (!newAuthHeaderValue.trim()) {
        setNewAuthError('Interactive is checked but no credential was entered — enter one, or uncheck Interactive.')
        return
      }
      newAuthName = newAuthHeaderName.trim() || DEFAULT_HEADER_NAME
      if (!HEADER_NAME_RE.test(newAuthName)) {
        setNewAuthError('Invalid header name (letters, digits and RFC token symbols, max 64).')
        return
      }
    }
    const addrErr = validateSourceAddress(newAddress, newStreamType, newDirection, offer)
    if (addrErr) { setAddAddressError(addrErr); return }
    const latency = validateLatency(newLatency)
    if (STREAM_TYPE_HAS_LATENCY[newStreamType] && !latency.ok) { setAddLatencyError(latency.message); return }
    const audio = newAudioTracksBody(newStreamType, newAudioTracks)
    if (!audio.ok) { setNewAudioStreamError(audio.error); return }
    if (newIsListener || newIsRelay) {
      const ppErr = passphraseError(newPassphrase)
      if (ppErr) { setAddAddressError(ppErr); return }
    }
    let address = newAddress.trim()
    if (newIsListener) {
      const port = listenerPortFor(portMode, newManualPort)
      if (port === null) return
      address = buildListenerAddress(port, newPassphrase)
    } else if (newIsRelay) {
      address = buildRelayAddress(newPassphrase, newRelay)
    } else if (isSrt(newStreamType) && !/[?&]mode=/i.test(address)) {
      address += (address.includes('?') ? '&' : '?') + 'mode=caller'
    }
    setAddSaveError(null)
    let created: Awaited<ReturnType<typeof addSource>>
    try {
      created = await addSource({
        name: newName.trim(),
        address,
        streamType: newStreamType,
        status: 'inactive',
        color: '#27272a',
        ...(STREAM_TYPE_HAS_LATENCY[newStreamType] && latency.ok ? { latency: latency.value ?? LATENCY_DEFAULT_MS } : {}),
        ...audio.body,
      }, { quiet: true })
    } catch (err) {
      // Keep the dialog open with the entered values; show the reason once.
      setAddSaveError(srtSaveErrorMessage(err, offer) ?? (err instanceof ApiError ? saveErrorMessage(err) : 'Could not create the source.'))
      return
    }
    if (newStreamType === 'html' && newAuthEnabled && newAuthHeaderValue.trim()) {
      // Create-then-PATCH (issue's suggested approach): the source needs an id
      // before the credential can be attached, so this is a second call. If it
      // fails, the source itself is already created — the api layer's global
      // toast plus the on-air-aware message on the next Edit-dialog attempt
      // cover the failure; we don't block closing this dialog on it.
      try {
        await updateSourceAuth(created.id, { mode: 'header', header: { name: newAuthName, value: newAuthHeaderValue } })
      } catch {
        // Swallowed here by design — see comment above.
      }
    }
    onCreated?.(created)
    close()
  }

  function close() {
    resetAdd()
    onClose()
  }

  function chooseStreamType(t: StreamType) {
    setNewStreamType(t)
    setNewAddress('')
    setNewClipRef({ ...emptyClipRef })
    setAddAddressError(null)
    setNewAudioTracks([{ stream: '0', label: '' }])
    setNewAudioStreamError(null)
    setNewAuthEnabled(false)
    setNewAuthHeaderName(DEFAULT_HEADER_NAME)
    setNewAuthHeaderValue('')
    setNewAuthError(null)
  }

  return (
    <Modal
      open={open}
      // New look (OL-137, #403): sentence case title and labels, new-look
      // buttons, the chosen type in purple; the fields and checks are the same.
      title={nl ? 'New source' : 'New Source'}
      onClose={close}
      footer={nl ? (
        <div className="flex justify-end gap-2">
          <NlButton onClick={close}>Cancel</NlButton>
          <NlButton variant="primary" onClick={() => { void handleAdd() }} disabled={!addReady}>Save</NlButton>
        </div>
      ) : (
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button variant="active" onClick={() => { void handleAdd() }} disabled={!addReady}>Save</Button>
        </div>
      )}
    >
      <div className="flex flex-col gap-3">
        {intro}
        <div>
          <label className={c.label} htmlFor={nl ? nameId : undefined}>Name</label>
          <input
            id={nl ? nameId : undefined}
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Camera 4 — Closeup"
            className={c.input}
          />
        </div>
        {nl ? (
          <div role="group" aria-labelledby={typeLabelId}>
            <span id={typeLabelId} className={nlForm.label}>Stream type</span>
            <div className="grid grid-cols-2 gap-2">
              {CREATABLE_STREAM_TYPES.map((t) => (
                <NlButton key={t} selected={newStreamType === t} className="w-full" onClick={() => chooseStreamType(t)}>
                  {STREAM_TYPE_LABELS[t]}
                </NlButton>
              ))}
            </div>
          </div>
        ) : (
          <div>
            <label className={labelCls}>Stream Type</label>
            <div className="grid grid-cols-2 gap-2">
              {CREATABLE_STREAM_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => chooseStreamType(t)}
                  className={`py-2 rounded text-sm border transition-colors ${
                    newStreamType === t
                      ? 'bg-[var(--color-accent)] border-[var(--color-accent)] text-white'
                      : 'bg-[var(--color-surface-2)] border-[var(--color-border-strong)] text-[var(--color-text-muted)] hover:text-orange-500'
                  }`}
                >
                  {STREAM_TYPE_LABELS[t]}
                </button>
              ))}
            </div>
          </div>
        )}
        {isSrt(newStreamType) && (
          <DirectionToggle
            value={newDirection}
            onChange={(d) => { setNewDirection(d); setAddAddressError(null) }}
            listenerLabel={LISTENER_LABEL}
            callerLabel={CALLER_LABEL}
            relayLabel={offer.relays.length > 0 ? RELAY_LABEL : undefined}
            listenerDisabled={!offer.listener}
            note={offer.note}
          />
        )}
        {newStreamType === 'clip' ? (
          <ClipReferenceFields
            value={newClipRef}
            onChange={(ref) => { setNewClipRef(ref); setAddAddressError(null) }}
            error={addAddressError}
          />
        ) : newIsListener ? (
          <ListenerFields
            mode={portMode}
            manualPort={newManualPort}
            onManualPort={setNewManualPort}
            passphrase={newPassphrase}
            onPassphrase={(v) => { setNewPassphrase(v); setAddAddressError(null) }}
            passphraseError={addAddressError}
          />
        ) : newIsRelay ? (
          <RelayFields
            who="The sender"
            passphrase={newPassphrase}
            onPassphrase={(v) => { setNewPassphrase(v); setAddAddressError(null) }}
            passphraseError={addAddressError}
            relays={offer.relays}
            showPicker={offer.relayPicker}
            relay={newRelay}
            onRelay={(relay) => { setNewRelay(relay); setAddSaveError(null) }}
          />
        ) : STREAM_TYPE_HAS_ADDRESS[newStreamType] && (
          <div>
            <label className={c.label} htmlFor={nl ? addressId : undefined}>{isSrt(newStreamType) ? "Sender's address" : 'Address'}</label>
            <input
              id={nl ? addressId : undefined}
              type="text"
              value={newAddress}
              onChange={(e) => { setNewAddress(e.target.value); setAddAddressError(null) }}
              placeholder={isSrt(newStreamType) ? 'srt://sender.example.com:9000?mode=caller' : 'https://example.com/overlay'}
              className={c.input}
            />
            {addAddressError && <p className={`${c.error} mt-1`}>{addAddressError}</p>}
          </div>
        )}
        {newStreamType === 'html' && (
          <div className={nl ? nlForm.group : 'flex flex-col gap-2 rounded border border-[--color-border] bg-[--color-surface-2] p-3'}>
            <label className={nl ? nlForm.checkLabel : 'flex items-center gap-2 cursor-pointer'}>
              <input
                type="checkbox"
                checked={newAuthEnabled}
                onChange={(e) => { setNewAuthEnabled(e.target.checked); setNewAuthError(null) }}
                className={nl ? nlForm.checkbox : 'accent-[var(--color-accent)]'}
              />
              <span className={nl ? 'text-[13px]' : 'text-sm text-[--color-text-primary]'}>Interactive (Popup)</span>
            </label>
            <p className={nl ? nlForm.hint : 'text-xs text-[--color-text-muted]'}>
              Store a scoped header credential (e.g. a bearer token) for this source now, rather
              than in a separate Edit step. The interactive login popup is available once the
              source exists — open Edit Source after creating it to use it.
            </p>
            {newAuthEnabled && (
              <>
                <div>
                  <label className={c.label} htmlFor={nl ? headerNameId : undefined}>Header name</label>
                  <input
                    id={nl ? headerNameId : undefined}
                    type="text"
                    value={newAuthHeaderName}
                    placeholder={DEFAULT_HEADER_NAME}
                    onChange={(e) => { setNewAuthHeaderName(e.target.value); setNewAuthError(null) }}
                    className={c.input}
                  />
                </div>
                <div>
                  <label className={c.label} htmlFor={nl ? credentialId : undefined}>Credential value</label>
                  <input
                    id={nl ? credentialId : undefined}
                    type="password"
                    autoComplete="off"
                    value={newAuthHeaderValue}
                    placeholder="Bearer …"
                    onChange={(e) => { setNewAuthHeaderValue(e.target.value); setNewAuthError(null) }}
                    className={c.input}
                  />
                  {newAuthHeaderValue && (
                    <p className={nl ? `${nlForm.hint} mt-1 nl-mono` : 'text-xs text-[--color-text-muted] mt-1 font-mono'}>
                      captured: {maskCredential(newAuthHeaderValue)}
                    </p>
                  )}
                </div>
                {newAuthError && <p className={c.error}>{newAuthError}</p>}
              </>
            )}
          </div>
        )}
        {STREAM_TYPE_HAS_LATENCY[newStreamType] && (
          <div>
            <label className={c.label} htmlFor="new-latency">
              Latency <span className={c.aside}>(ms, {LATENCY_MIN_MS}-{LATENCY_MAX_MS}, default {LATENCY_DEFAULT_MS})</span>
            </label>
            <input
              id="new-latency"
              type="number"
              min={LATENCY_MIN_MS}
              max={LATENCY_MAX_MS}
              value={newLatency}
              placeholder={String(LATENCY_DEFAULT_MS)}
              onChange={(e) => { setNewLatency(e.target.value); setAddLatencyError(null) }}
              className={c.input}
            />
            {addLatencyError && <p className={`${c.error} mt-1`}>{addLatencyError}</p>}
          </div>
        )}
        {supportsAudioStreamSelection(newStreamType) && (
          <AudioTracksFields
            idPrefix="new-audio-stream"
            rows={newAudioTracks}
            onChange={(rows) => { setNewAudioTracks(rows); setNewAudioStreamError(null) }}
            streams={null}
            error={newAudioStreamError}
            hint={`Enter the 0-based audio stream index. Add a track for each stream that needs its own mixer strip. ${AUDIO_STREAMS_WHERE_HINT} Takes effect on the next production activation.`}
          />
        )}
        {addSaveError && <p role="alert" className={c.error}>{addSaveError}</p>}
      </div>
    </Modal>
  )
}

/** Ids of the sources an active or activating production uses. */
export function activeSourceIdsOf(productions: readonly Production[]): Set<string> {
  return new Set(
    productions
      .filter((p) => p.status === 'active' || p.status === 'activating')
      .flatMap((p) => p.sources.map((s) => s.sourceId)),
  )
}

/** sourceId -> mixerInput for active/activating productions, so a clip source can look up its live playback state (OL-20c). */
export function mixerInputBySourceOf(productions: readonly Production[]): Map<string, string> {
  return new Map(
    productions
      .filter((p) => p.status === 'active' || p.status === 'activating')
      .flatMap((p) => p.sources.map((s) => [s.sourceId, s.mixerInput] as const)),
  )
}

export interface SourceRowState {
  inActiveProduction: boolean
  gatewayOwned: boolean
  editLocked: boolean
  deleteLocked: boolean
  /** A live MPEG-TS/SRT source: the read-only Audio streams view applies (studio#290). */
  showAudioStreams: boolean
  editTitle: string
  deleteTitle: string
}

/**
 * The Edit/Delete locks of one source row, shared by Classic and the new look:
 * gateway-owned sources are recreated by their gateway (open-live #263), and a
 * source in a live production is locked — except a clip that is not on air,
 * whose edits apply at the next Cue (OL-20c).
 */
export function sourceRowState(
  src: Pick<Source, 'id' | 'streamType' | 'gatewayId'>,
  activeSourceIds: ReadonlySet<string>,
  mixerInputBySource: ReadonlyMap<string, string>,
  clipStates: Record<string, { state?: string } | undefined>,
): SourceRowState {
  const inActiveProduction = activeSourceIds.has(src.id)
  const gatewayOwned = !!src.gatewayId
  const isClip = src.streamType === 'clip'
  const mixerInput = mixerInputBySource.get(src.id)
  const clipState = isClip && mixerInput !== undefined ? clipStates[mixerInput]?.state : undefined
  const clipOnAir = clipState === 'playing' || clipState === 'paused'
  const editLocked = gatewayOwned || (inActiveProduction && (!isClip || clipOnAir))
  const deleteLocked = inActiveProduction || gatewayOwned
  const showAudioStreams = inActiveProduction && supportsAudioStreamSelection(src.streamType)
  const editTitle = gatewayOwned
    ? 'Managed by its gateway; edit it on the gateway box'
    : !inActiveProduction ? 'Edit source'
    : !isClip ? 'Cannot edit source in an active production'
    : clipOnAir ? 'Cannot edit while the clip is playing'
    : 'Editable while live \u2014 changes apply at the next Cue'
  const deleteTitle = gatewayOwned
    ? 'Managed by its gateway; the gateway recreates it each tick'
    : inActiveProduction ? 'Cannot delete source in an active production' : 'Delete source'
  return { inActiveProduction, gatewayOwned, editLocked, deleteLocked, showAudioStreams, editTitle, deleteTitle }
}

/**
 * The Edit Source state and saving, shared by Classic's Edit dialog and the
 * new-look side panel (OL-117a, studio#346), so both looks send the same
 * PATCH and handle passphrases and credentials the same way.
 */
export function useSourceEditor() {
  const updateSource = useSourcesStore((s) => s.updateSource)
  const updateSourceAuth = useSourcesStore((s) => s.updateSourceAuth)
  const rotateSourceAuth = useSourcesStore((s) => s.rotateSourceAuth)
  const productions = useProductionsStore((s) => s.productions)
  const portMode = useListenerPortMode()
  const offer = useSrtOffer()
  const [editTarget, setEditTarget] = useState<EditState | null>(null)
  const pendingSecrets = usePendingSecretsStore((s) => s.items)
  const dismissPendingSecret = usePendingSecretsStore((s) => s.dismiss)
  // server-info `srt` follows Strom (capabilities, relays, ports): read it
  // again whenever a New or Edit dialog opens, so the choices are current.
  const editOpenId = editTarget?.id ?? null
  // (New Source does the same in NewSourceDialog.)
  useEffect(() => {
    if (editOpenId !== null) void refreshServerInfo()
  }, [editOpenId])
  const [editAddressError, setEditAddressError] = useState<string | null>(null)
  // Latency range errors (studio#242) and a failed Edit Source PATCH, shown
  // inline so the dialog stays open instead of a generic "Validation error".
  const [editLatencyError, setEditLatencyError] = useState<string | null>(null)
  const [editSaveError, setEditSaveError] = useState<string | null>(null)
  // An invalid audio track list in Edit Source (studio#286), shown under the list.
  const [editAudioError, setEditAudioError] = useState<string | null>(null)
  // Audio-stream discovery for the open MPEG-TS/SRT edit dialog (ADR-006, OL-45).
  // `null` = loading; `'error'` = request failed (treated like unavailable).
  const [audioStreams, setAudioStreams] = useState<AudioStreamsResponse | 'error' | null>(null)
  // HTML-auth (studio#129) inline error + in-flight guard for the popup/save flow.
  const [authError, setAuthError] = useState<string | null>(null)
  const [authBusy, setAuthBusy] = useState(false)

  // Source IDs currently assigned to an active or activating production
  const activeSourceIds = activeSourceIdsOf(productions)

  /** `stored`: the address the source already has, which stays saveable as is. */
  function validateAddress(address: string, streamType: StreamType, direction: SrtDirection, stored?: string): string | null {
    return validateSourceAddress(address, streamType, direction, offer, stored)
  }

  function openEdit(src: { id: string; name: string; address?: string; latency?: number; audioStreamIndex?: number; audioTracks?: number[]; audioTrackLabels?: string[]; streamType: StreamType; auth?: HtmlSourceAuth; connect?: SrtConnect }) {
    const stored = src.address ?? ''
    const storedDirection = isSrt(src.streamType) ? srtDirection(stored) : null
    const direction: SrtDirection = storedDirection ?? 'caller'
    const storedValueSet = hasStoredHeaderValue(src.auth)
    setEditTarget({
      id: src.id,
      name: src.name,
      streamType: src.streamType,
      latency: src.latency != null ? String(src.latency) : '',
      audioTracks: initialAudioTrackRows(src),
      storedAudio: { audioStreamIndex: src.audioStreamIndex, audioTracks: src.audioTracks, audioTrackLabels: src.audioTrackLabels },
      initialAudioStreamIndex: String(src.audioStreamIndex ?? 0),
      stored,
      storedDirection,
      storedPassphrase: passphraseOf(stored) !== null,
      connect: src.connect,
      storedRelay: direction === 'relay' ? relayNameOf(stored) : null,
      relay: '',
      direction,
      address: direction === 'caller' ? stored : '',
      port: direction === 'listener' ? listenerPort(stored) : null,
      manualPort: '',
      passphrase: '',
      removePassphrase: false,
      runWithoutPassphrase: false,
      clipRef: src.streamType === 'clip' ? parseClipRef(stored) : { ...emptyClipRef },
      // Enable the auth section if a header credential is already configured.
      authEnabled: src.auth?.mode === 'header' || storedValueSet,
      authHeaderName: src.auth?.header?.name ?? DEFAULT_HEADER_NAME,
      authHeaderValue: '',
      authHasStoredValue: storedValueSet,
    })
    setEditAddressError(null)
    setEditLatencyError(null)
    setEditSaveError(null)
    setEditAudioError(null)
    setAuthError(null)
    setAuthBusy(false)
  }

  function closeEdit() {
    setEditTarget(null)
    setEditAddressError(null)
    setEditLatencyError(null)
    setEditSaveError(null)
    setEditAudioError(null)
  }

  /**
   * PATCH the edited source and close the dialog only on success; a rejected
   * save keeps it open with the backend's reason inline (studio#242). `quiet`
   * stops the same failure also appearing as the global toast.
   */
  async function saveEdit(id: string, fields: Parameters<typeof updateSource>[1]): Promise<boolean> {
    setEditSaveError(null)
    try {
      await updateSource(id, fields, { quiet: true })
    } catch (err) {
      // A track-list change on a live source is a 409 (open-live#681 §9.4.1).
      setEditSaveError(audioTracksConflictMessage(err) ?? srtSaveErrorMessage(err, offer) ?? saveErrorMessage(err))
      return false
    }
    setAuthError(null)
    closeEdit()
    return true
  }

  // Discover audio streams when the edit dialog opens for an MPEG-TS/SRT source.
  // Other source types never call the endpoint: EFP always uses the first audio
  // stream (OL-45) and the backend rejects the rest.
  const editId = editTarget?.id ?? null
  const editAudioApplies = !!editTarget && supportsAudioStreamSelection(editTarget.streamType)
  useEffect(() => {
    setAudioStreams(null)
    if (editId === null || !editAudioApplies) return
    let cancelled = false
    sourcesApi.audioStreams(editId).then(
      (res) => { if (!cancelled) setAudioStreams(res) },
      () => { if (!cancelled) setAudioStreams('error') },
    )
    return () => { cancelled = true }
  }, [editId, editAudioApplies])

  const editIsListener = !!editTarget && isSrt(editTarget.streamType) && editTarget.direction === 'listener'
  const editIsRelay = !!editTarget && isSrt(editTarget.streamType) && editTarget.direction === 'relay'
  const editReady = !!editTarget && !!editTarget.name.trim() && (!editIsListener || listenerReady(portMode, editTarget.manualPort, editTarget.port))
  /** A restore left this SRT source's passphrase to set (studio#266/#269). */
  const editPassphrasePending = !!editTarget && isSrt(editTarget.streamType) && hasPendingSecret(pendingSecrets, 'source', editTarget.id, 'passphrase')

  async function handleEdit() {
    if (!editTarget || !editReady) return
    if (editTarget.streamType === 'clip') {
      const refErr = validateClipRef(editTarget.clipRef)
      if (refErr) { setEditAddressError(refErr); return }
      const serialized = serializeClipRef(editTarget.clipRef)
      await saveEdit(editTarget.id, {
        name: editTarget.name.trim(),
        ...(serialized !== editTarget.stored ? { address: serialized } : {}),
      })
      return
    }
    // HTML auth (studio#154): the "Interactive (Popup)" checkbox has no backend
    // field of its own — it only means "a header-mode credential is stored". The
    // main Save previously PATCHed only name/address/latency, so checking the
    // box and clicking Save silently discarded it. Now: a freshly-entered value
    // is folded into the same PATCH; checking the box with nothing to persist
    // (no stored value, no entered value) blocks with an explicit message
    // instead of pretending to save it.
    let authPayload: HtmlSourceAuthInput | undefined
    if (editTarget.streamType === 'html') {
      const enteredValue = editTarget.authHeaderValue.trim()
      if (editTarget.authEnabled && !editTarget.authHasStoredValue && !enteredValue) {
        setAuthError('Interactive is checked but no credential is saved yet. Enter a credential above — this Save will store it — or uncheck Interactive.')
        return
      }
      if (editTarget.authEnabled && enteredValue) {
        const name = editTarget.authHeaderName.trim() || DEFAULT_HEADER_NAME
        if (!HEADER_NAME_RE.test(name)) {
          setAuthError('Invalid header name (letters, digits and RFC token symbols, max 64).')
          return
        }
        authPayload = { mode: 'header', header: { name, value: enteredValue } }
      }
    }

    const addrErr = validateAddress(editTarget.address, editTarget.streamType, editTarget.direction, editTarget.stored)
    if (addrErr) { setEditAddressError(addrErr); return }
    // An empty field leaves the stored latency unchanged (no `latency` key).
    const latency = validateLatency(editTarget.latency)
    if (STREAM_TYPE_HAS_LATENCY[editTarget.streamType] && !latency.ok) { setEditLatencyError(latency.message); return }
    const editRelay = chosenRelay(editTarget.relay, offer.relays, editTarget.storedRelay)
    // "Run without passphrase" (studio#269): whatever was typed, none is set.
    const noPassphrase = editTarget.runWithoutPassphrase && editPassphrasePending
    const passphrase = noPassphrase ? '' : editTarget.passphrase
    if (editIsListener || editIsRelay) {
      const ppErr = editTarget.removePassphrase ? null : passphraseError(passphrase)
      if (ppErr) { setEditAddressError(ppErr); return }
    }
    let address: string | undefined
    if (editIsListener) {
      const port = listenerPortFor(portMode, editTarget.manualPort, editTarget.port)
      if (port === null) return
      address = listenerEditAddress({ ...editTarget, passphrase, port })
    } else if (editIsRelay) {
      address = relayAddressPatch({ ...editTarget, passphrase, relay: editRelay })
    } else if (STREAM_TYPE_HAS_ADDRESS[editTarget.streamType]) {
      address = editTarget.address.trim()
      if (isSrt(editTarget.streamType)) {
        if (noPassphrase) address = stripPassphrase(address)
        if (!/[?&]mode=/i.test(address)) address += (address.includes('?') ? '&' : '?') + 'mode=caller'
        const maskErr = maskedPassphraseError(address, editTarget.stored)
        if (maskErr) { setEditAddressError(maskErr); return }
      }
      if (address === editTarget.stored) address = undefined
    }
    // MPEG-TS/SRT: the track list (studio#286); EFP: only clears a stale index.
    let audio: AudioTracksBody = audioStreamIndexPatch(editTarget.streamType, editTarget.initialAudioStreamIndex, editTarget.initialAudioStreamIndex)
    if (supportsAudioStreamSelection(editTarget.streamType)) {
      const tracks = editAudioTracksPatch(editTarget.audioTracks, editTarget.storedAudio)
      if (!tracks.ok) { setEditAudioError(tracks.error); return }
      audio = tracks.body
    }
    const saved = await saveEdit(editTarget.id, {
      name: editTarget.name.trim(),
      ...(address !== undefined ? { address } : {}),
      ...(STREAM_TYPE_HAS_LATENCY[editTarget.streamType] && latency.ok && latency.value !== undefined ? { latency: latency.value } : {}),
      ...audio,
      ...(authPayload ? { auth: authPayload } : {}),
    })
    if (saved && noPassphrase) dismissPendingSecret('source', editTarget.id, 'passphrase')
  }

  /**
   * Opens the interactive login popup for the source being edited and, on a
   * successful origin-validated token capture, drops the token into the
   * write-only credential field. The token is never logged or rendered raw —
   * only its masked form is shown once it lands in `authHeaderValue`.
   */
  async function handleOpenInteractiveWindow() {
    if (!editTarget) return
    setAuthError(null)
    const expected = originOf(editTarget.stored || editTarget.address)
    if (expected === null) {
      setAuthError('Set a valid https:// address first — the popup must know which origin to trust.')
      return
    }
    setAuthBusy(true)
    try {
      const result = await openHtmlAuthPopup({
        loginUrl: editTarget.stored || editTarget.address,
        // Never a wildcard: the popup only trusts the source's own origin.
        allowedOrigins: [expected],
      })
      if (result.ok) {
        // Capture into the write-only field; do NOT log the token.
        setEditTarget((prev) => (prev ? { ...prev, authHeaderValue: result.token } : prev))
      } else if (result.reason === 'blocked') {
        setAuthError('Popup was blocked by the browser — allow popups for Studio and retry.')
      } else if (result.reason === 'timeout') {
        setAuthError('Timed out waiting for the login to complete.')
      } else if (result.reason === 'no-allowed-origins') {
        setAuthError('No trusted origin could be derived from the address.')
      }
      // `closed` (operator dismissed the popup) is silent — just re-enable.
    } finally {
      setAuthBusy(false)
    }
  }

  /** Persists the header credential via the real PATCH auth endpoint (Design B). */
  async function handleSaveAuth() {
    if (!editTarget) return
    setAuthError(null)
    const name = editTarget.authHeaderName.trim()
    if (!HEADER_NAME_RE.test(name)) {
      setAuthError('Invalid header name (letters, digits and RFC token symbols, max 64).')
      return
    }
    const value = editTarget.authHeaderValue
    if (!value && !editTarget.authHasStoredValue) {
      setAuthError('Enter or capture a credential value first.')
      return
    }
    setAuthBusy(true)
    try {
      await updateSourceAuth(editTarget.id, {
        mode: 'header',
        header: { name, ...(value ? { value } : {}) },
      })
      // Wipe the write-only value from component state once persisted.
      setEditTarget((prev) => (prev ? { ...prev, authHeaderValue: '', authHasStoredValue: true } : prev))
    } catch (err) {
      // The api layer already surfaces a toast; keep an inline hint too.
      setAuthError(authErrorMessage(err, 'save'))
    } finally {
      setAuthBusy(false)
    }
  }

  /** Clears the stored header credential via the rotate endpoint (empty value). */
  async function handleClearAuth() {
    if (!editTarget) return
    setAuthError(null)
    setAuthBusy(true)
    try {
      await rotateSourceAuth(editTarget.id, '')
      setEditTarget((prev) =>
        prev ? { ...prev, authHeaderValue: '', authHasStoredValue: false, authEnabled: false } : prev,
      )
    } catch (err) {
      setAuthError(authErrorMessage(err, 'clear'))
    } finally {
      setAuthBusy(false)
    }
  }

  return {
    editTarget, setEditTarget, openEdit, closeEdit, handleEdit,
    handleOpenInteractiveWindow, handleSaveAuth, handleClearAuth,
    editReady, editIsListener, editIsRelay, editPassphrasePending,
    editAddressError, setEditAddressError, editLatencyError, setEditLatencyError,
    editSaveError, editAudioError, setEditAudioError, audioStreams,
    authError, setAuthError, authBusy, activeSourceIds, offer, portMode,
  }
}

export type SourceEditor = ReturnType<typeof useSourceEditor>

export function SourcesPanel({ editId: linkEditId, onEditOpened }: {
  /** Open this source's edit dialog once it is loaded (`?edit=<id>`, studio#266). */
  editId?: string | null
  onEditOpened?: () => void
} = {}) {
  // Phone tier (<768px): read-only. Hide every state-mutating control (#105).
  const isPhone = useIsPhone()
  const { sources, isLoading, lastFetchedAt, removeSource, fetchAll } = useSourcesStore()
  const productions = useProductionsStore((s) => s.productions)
  const gateways = useGatewaysStore((s) => s.gateways)
  const fetchGateways = useGatewaysStore((s) => s.fetchAll)
  const { info } = useServerInfo()

  useEffect(() => {
    void fetchAll()
    const id = setInterval(() => void fetchAll(), 15000)
    return () => clearInterval(id)
  }, [fetchAll])

  // Gateway-fed sources: poll gateways so the "via <gateway>" chip, live uplink
  // stats and offline banner stay fresh (open-live #263, read-only Phase 1).
  useEffect(() => {
    void fetchGateways()
    const id = setInterval(() => void fetchGateways(), 5000)
    return () => clearInterval(id)
  }, [fetchGateways])

  // source id -> { gateway, input } for gateway-owned sources.
  const gatewayBySource = indexGatewaysBySource(gateways)
  const [addOpen, setAddOpen] = useState(false)
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null)
  /** The live source whose read-only Audio streams view is open (studio#290). */
  const [streamsSourceId, setStreamsSourceId] = useState<string | null>(null)
  const {
    editTarget, setEditTarget, openEdit, closeEdit, handleEdit,
    handleOpenInteractiveWindow, handleSaveAuth, handleClearAuth,
    editReady, editIsListener, editIsRelay, editPassphrasePending,
    editAddressError, setEditAddressError, editLatencyError, setEditLatencyError,
    editSaveError, editAudioError, setEditAudioError, audioStreams,
    authError, setAuthError, authBusy, activeSourceIds, offer, portMode,
  } = useSourceEditor()

  const mixerInputBySource = mixerInputBySourceOf(productions)
  const clipStates = useProductionStore((s) => s.clipStates)

  // Same locks as the row's Edit: not a gateway's source, not one a live production uses (except clips).
  useEditFromLink(linkEditId, sources, (src) => {
    if (!isPhone && !src.gatewayId && (!activeSourceIds.has(src.id) || src.streamType === 'clip')) openEdit(src)
  }, onEditOpened)

  const deleteTarget = deleteTargetId ? sources.find((s) => s.id === deleteTargetId) : null
  const streamsSource = streamsSourceId ? sources.find((s) => s.id === streamsSourceId) : null

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs text-[--color-text-muted] font-mono">
            {sources.length} sources · refreshed {timeSince(lastFetchedAt)}
          </span>
          {isLoading && <span className="text-xs text-[--color-accent]">Refreshing…</span>}
        </div>
        {!isPhone && (
          <Button size="sm" variant="active" onClick={() => setAddOpen(true)}>+ New Source</Button>
        )}
      </div>

      <div className="flex flex-col gap-1">
        {[...sources].sort((a, b) => a.name.localeCompare(b.name)).map((src) => {
          const listener = isSrt(src.streamType) && !!src.address && srtDirection(src.address) === 'listener'
          const ingest = isSrt(src.streamType) && src.address ? dialInAddress(src.address, src.connect, info?.stromHost) : null
          // Gateway-owned sources are recreated by the gateway on every heartbeat,
          // so Edit/Delete are locked in Studio (open-live #263, read-only Phase 1).
          const link = src.gatewayId ? gatewayBySource.get(src.id) : undefined
          const gateway = link?.gateway
          const { inActiveProduction, gatewayOwned, editLocked, deleteLocked, showAudioStreams, editTitle, deleteTitle } =
            sourceRowState(src, activeSourceIds, mixerInputBySource, clipStates)
          const gatewayOffline = gatewayOwned && (!gateway || gateway.health !== 'healthy')
          const uplink = link?.input?.uplink ?? null
          return (
            <div
              key={src.id}
              className={`flex items-center gap-3 px-3 py-2.5 rounded bg-[--color-surface-3] border transition-colors ${
                editLocked || isPhone
                  ? 'border-[--color-border] hover:border-zinc-600 cursor-not-allowed'
                  : 'border-[--color-border] hover:border-orange-500 cursor-pointer'
              }`}
              // Phone tier: opening the edit form would expose a state-mutating
              // form, so rows are inert (glanceable status only) at <768px (#105).
              onClick={() => { if (!editLocked && !isPhone) openEdit(src) }}
            >
              <StatusDot color={gatewayOffline ? 'yellow' : inActiveProduction ? 'red' : 'gray'} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-[--color-text-primary] truncate">{src.name}</span>
                  <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-[--color-surface-raised] text-[--color-text-muted] uppercase">
                    {STREAM_TYPE_LABELS[src.streamType]}
                  </span>
                  {gatewayOwned && (
                    <span
                      className="text-xs font-mono px-1.5 py-0.5 rounded bg-indigo-900 text-indigo-200 border border-indigo-700"
                      title={gateway ? `Registered by gateway ${gateway.name}` : 'Registered by a gateway'}
                    >
                      via {gateway?.name ?? 'gateway'}
                    </span>
                  )}
                  {ingest && !gatewayOwned && <InlineCopyButton label="Ingest address" value={ingest} />}
                </div>
                {gatewayOwned && uplink ? (
                  <span className="text-xs text-[--color-text-muted] font-mono truncate block">
                    {(uplink.bitrateKbps / 1000).toFixed(1)} Mbps · {uplink.rtt_ms} ms RTT
                    {uplink.dropped > 0 && <span className="ml-1 text-yellow-400">· {uplink.dropped} dropped</span>}
                    {listener && ` · port ${listenerPort(src.address) ?? '—'}`}
                  </span>
                ) : STREAM_TYPE_HAS_ADDRESS[src.streamType] && (
                  <span className="text-xs text-[--color-text-muted] font-mono truncate block">
                    {isSrt(src.streamType) && src.address ? srtRowLabel(src.address, src.connect, info?.stromHost, 'sender dials', offer.relays) : src.address}
                    {src.latency != null && src.latency !== 125 && (
                      <span className="ml-2 text-[--color-text-muted] opacity-60">{src.latency} ms</span>
                    )}
                  </span>
                )}
                {isSrt(src.streamType) && <SrtWarning text={srtConnectWarningText(src.connect)} />}
                {gatewayOffline && (
                  <span className="text-xs text-yellow-400 block mt-0.5">
                    offline gateway{gateway?.lastSeenAt ? ` — last seen ${heartbeatAge(gateway.lastSeenAt)}` : ' — never seen'}
                  </span>
                )}
              </div>
              {/* Read-only stream list for a live MPEG-TS/SRT source (studio#290): the
                  backend can only list streams while the source is live, when Edit is locked. */}
              {showAudioStreams && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={(e) => { e.stopPropagation(); setStreamsSourceId(src.id) }}
                  className="text-white hover:text-orange-500"
                  title="Show the audio streams this source carries"
                >
                  Audio streams
                </Button>
              )}
              {/* Phone tier (<768px): hide state-mutating controls (edit/delete);
                  source status stays glanceable and read-only (#105). */}
              {!isPhone && (
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={(e) => { e.stopPropagation(); if (!editLocked) openEdit(src) }}
                    disabled={editLocked}
                    className="text-white hover:text-orange-500 disabled:opacity-30 disabled:cursor-not-allowed"
                    title={editTitle}
                  >
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={(e) => { e.stopPropagation(); if (!gatewayOwned) setDeleteTargetId(src.id) }}
                    disabled={deleteLocked}
                    className="text-white hover:text-red-400 disabled:opacity-30 disabled:cursor-not-allowed"
                    title={deleteTitle}
                  >
                    Delete
                  </Button>
                </>
              )}
            </div>
          )
        })}
      </div>

      {streamsSource && (
        <AudioStreamsModal source={streamsSource} onClose={() => setStreamsSourceId(null)} />
      )}

      {/* Delete confirmation modal */}
      {deleteTarget && (
        <Modal open title="Delete Source" onClose={() => setDeleteTargetId(null)} className="max-w-sm">
          <div className="flex flex-col gap-4">
            <p className="text-sm text-[--color-text-primary]">
              Delete <span className="font-semibold">{deleteTarget.name}</span>? This cannot be undone.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setDeleteTargetId(null)}>Cancel</Button>
              <Button
                variant="danger"
                onClick={() => {
                  void removeSource(deleteTarget.id)
                  setDeleteTargetId(null)
                }}
              >
                Delete
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Edit modal */}
      {editTarget && (
        <Modal open title="Edit Source" onClose={closeEdit}>
          <div className="flex flex-col gap-3">
            <div>
              <label className={labelCls}>Name</label>
              <input
                type="text"
                value={editTarget.name}
                onChange={(e) => setEditTarget({ ...editTarget, name: e.target.value })}
                className={inputCls}
              />
            </div>
            {editTarget.streamType === 'clip' && activeSourceIds.has(editTarget.id) && (
              <p className="text-xs italic text-[--color-text-muted]">
                This production is live. Changes to this clip apply at the next Cue.
              </p>
            )}
            {isSrt(editTarget.streamType) && (
              <DirectionToggle
                value={editTarget.direction}
                onChange={(direction) => { setEditTarget({ ...editTarget, direction }); setEditAddressError(null) }}
                listenerLabel={LISTENER_LABEL}
                callerLabel={CALLER_LABEL}
                relayLabel={offer.relays.length > 0 || editTarget.storedDirection === 'relay' ? RELAY_LABEL : undefined}
                // The stored direction stays selectable; Strom only decides new choices.
                listenerDisabled={!offer.listener && editTarget.storedDirection !== 'listener'}
                note={offer.note}
              />
            )}
            {isSrt(editTarget.streamType) && editTarget.direction === editTarget.storedDirection && (
              <SrtWarning text={srtConnectWarningText(editTarget.connect)} />
            )}
            {editTarget.streamType === 'clip' ? (
              <ClipReferenceFields
                value={editTarget.clipRef}
                onChange={(clipRef) => { setEditTarget({ ...editTarget, clipRef }); setEditAddressError(null) }}
                error={editAddressError}
              />
            ) : editIsListener ? (
              <>
                <ListenerFields
                  mode={portMode}
                  manualPort={editTarget.manualPort}
                  onManualPort={(manualPort) => setEditTarget({ ...editTarget, manualPort })}
                  passphrase={editTarget.passphrase}
                  onPassphrase={(passphrase) => { setEditTarget({ ...editTarget, passphrase }); setEditAddressError(null) }}
                  keepPort={editTarget.storedDirection === 'listener' ? editTarget.port : null}
                  // "Leave blank to keep" only holds when the stored address is a
                  // listener too: switching from relay builds a new address.
                  hasPassphrase={editTarget.storedDirection === 'listener' && editTarget.storedPassphrase}
                  passphraseError={editAddressError}
                  removePassphrase={editTarget.removePassphrase}
                  onRemovePassphrase={(removePassphrase) => setEditTarget({ ...editTarget, removePassphrase })}
                />
                {editTarget.port && editTarget.storedDirection === 'listener' && (
                  <p className="text-xs text-[--color-text-muted] font-mono break-all">
                    {srtRowLabel(editTarget.stored, editTarget.connect, info?.stromHost, 'Sender dials')}
                  </p>
                )}
              </>
            ) : editIsRelay ? (
              <RelayFields
                who="The sender"
                passphrase={editTarget.passphrase}
                onPassphrase={(passphrase) => { setEditTarget({ ...editTarget, passphrase }); setEditAddressError(null) }}
                hasPassphrase={editTarget.storedDirection === 'relay' && editTarget.storedPassphrase}
                stored={editTarget.storedDirection === 'relay'}
                removePassphrase={editTarget.removePassphrase}
                onRemovePassphrase={(removePassphrase) => setEditTarget({ ...editTarget, removePassphrase })}
                dialIn={dialInAddress(editTarget.stored, editTarget.connect)}
                dialInMissing={dialInUnknownReason(editTarget.connect, offer.relays)}
                passphraseError={editAddressError}
                relays={offer.relays}
                showPicker={offer.relayPicker || (!!editTarget.storedRelay && editTarget.storedRelay !== DEFAULT_RELAY)}
                relay={chosenRelay(editTarget.relay, offer.relays, editTarget.storedRelay)}
                onRelay={(relay) => { setEditTarget({ ...editTarget, relay }); setEditAddressError(null) }}
                storedRelay={editTarget.storedRelay}
              />
            ) : STREAM_TYPE_HAS_ADDRESS[editTarget.streamType] && (
              <div>
                <label className={labelCls}>{isSrt(editTarget.streamType) ? "Sender's address" : 'Address'}</label>
                <input
                  type="text"
                  value={editTarget.address}
                  placeholder={isSrt(editTarget.streamType) ? 'srt://sender.example.com:9000?mode=caller' : 'https://example.com/overlay'}
                  onChange={(e) => { setEditTarget({ ...editTarget, address: e.target.value }); setEditAddressError(null) }}
                  className={inputCls}
                />
                {isSrt(editTarget.streamType) && passphraseOf(editTarget.address) !== null && (
                  <RemovePassphraseButton
                    onClick={() => { setEditTarget({ ...editTarget, address: stripPassphrase(editTarget.address) }); setEditAddressError(null) }}
                  />
                )}
                {editAddressError && <p className="text-xs text-red-400 mt-1">{editAddressError}</p>}
              </div>
            )}
            {editPassphrasePending && (
              <RunWithoutPassphrase
                checked={editTarget.runWithoutPassphrase}
                onChange={(runWithoutPassphrase) => { setEditTarget({ ...editTarget, runWithoutPassphrase }); setEditAddressError(null) }}
              />
            )}
            {editTarget.streamType === 'html' && (
              <div className="flex flex-col gap-2 rounded border border-[--color-border] bg-[--color-surface-2] p-3">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editTarget.authEnabled}
                    onChange={(e) => { setEditTarget({ ...editTarget, authEnabled: e.target.checked }); setAuthError(null) }}
                    className="accent-[var(--color-accent)]"
                  />
                  <span className="text-sm text-[--color-text-primary]">Interactive (Popup)</span>
                </label>
                <p className="text-xs text-[--color-text-muted]">
                  Log in through a popup, then store a scoped header credential (e.g. a bearer
                  token) the server-side renderer sends with the page request. The credential is
                  encrypted at rest and never shown again. Live session cookies are never captured
                  or forwarded.
                </p>
                {!editTarget.authEnabled && editTarget.authHasStoredValue && (
                  <p className="text-xs text-yellow-400">
                    A credential is already stored for this source. Unchecking here and clicking
                    Save will not remove it — check the box again and use "Clear" to remove it.
                  </p>
                )}
                {editTarget.authEnabled && !editTarget.authHasStoredValue && !editTarget.authHeaderValue.trim() && (
                  <p className="text-xs text-yellow-400">
                    Nothing is stored yet — enter a credential below before Save, or this checkbox
                    alone will not be kept.
                  </p>
                )}
                {editTarget.authEnabled && (
                  <>
                    <div>
                      <label className={labelCls}>Header name</label>
                      <input
                        type="text"
                        value={editTarget.authHeaderName}
                        placeholder={DEFAULT_HEADER_NAME}
                        onChange={(e) => { setEditTarget({ ...editTarget, authHeaderName: e.target.value }); setAuthError(null) }}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Credential value</label>
                      {/* Write-only: never re-populated from the API, only the masked
                          form of a freshly-entered/captured value is echoed. */}
                      <input
                        type="password"
                        autoComplete="off"
                        value={editTarget.authHeaderValue}
                        placeholder={editTarget.authHasStoredValue ? '•••••••• (stored — leave blank to keep)' : 'Bearer …'}
                        onChange={(e) => { setEditTarget({ ...editTarget, authHeaderValue: e.target.value }); setAuthError(null) }}
                        className={inputCls}
                      />
                      {editTarget.authHeaderValue && (
                        <p className="text-xs text-[--color-text-muted] mt-1 font-mono">
                          captured: {maskCredential(editTarget.authHeaderValue)}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => { void handleOpenInteractiveWindow() }}
                        disabled={authBusy}
                        className="text-white hover:text-orange-500 disabled:opacity-30"
                      >
                        Open Interactive Window
                      </Button>
                      <Button
                        size="sm"
                        variant="active"
                        onClick={() => { void handleSaveAuth() }}
                        disabled={authBusy}
                      >
                        Save Credential
                      </Button>
                      {editTarget.authHasStoredValue && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => { void handleClearAuth() }}
                          disabled={authBusy}
                          className="text-white hover:text-red-400 disabled:opacity-30"
                        >
                          Clear
                        </Button>
                      )}
                    </div>
                    {authError && <p className="text-xs text-red-400">{authError}</p>}
                    <p className="text-xs text-[--color-text-muted] opacity-70">
                      Note: server-side rendering of the credential is gated on an upstream renderer
                      capability (spec ADR-003, OQ2). Until then the credential is stored but not yet
                      applied at render time.
                    </p>
                  </>
                )}
              </div>
            )}
            {STREAM_TYPE_HAS_LATENCY[editTarget.streamType] && (
              <div>
                <label className={labelCls} htmlFor="edit-latency">
                  Latency <span className="normal-case opacity-60">(ms, {LATENCY_MIN_MS}-{LATENCY_MAX_MS}, default {LATENCY_DEFAULT_MS})</span>
                </label>
                <input
                  id="edit-latency"
                  type="number"
                  min={LATENCY_MIN_MS}
                  max={LATENCY_MAX_MS}
                  value={editTarget.latency}
                  placeholder={String(LATENCY_DEFAULT_MS)}
                  onChange={(e) => { setEditTarget({ ...editTarget, latency: e.target.value }); setEditLatencyError(null) }}
                  className={inputCls}
                />
                {editLatencyError && <p className="text-xs text-red-400 mt-1">{editLatencyError}</p>}
              </div>
            )}
            {editTarget.streamType === 'efp' && (
              <div>
                <span className={labelCls}>Audio stream</span>
                <p className="text-xs text-[--color-text-muted]">
                  {EFP_AUDIO_STREAM_NOTE}
                  {Number(editTarget.initialAudioStreamIndex) > 0 && ` ${efpIgnoredAudioStreamNote(Number(editTarget.initialAudioStreamIndex))}`}
                </p>
              </div>
            )}
            {supportsAudioStreamSelection(editTarget.streamType) && (
              audioStreams === null ? (
                <div>
                  <span className={labelCls}>Audio stream</span>
                  <p className="text-xs text-[--color-text-muted]">Discovering audio streams…</p>
                </div>
              ) : (
                <AudioTracksFields
                  idPrefix="edit-audio-stream"
                  rows={editTarget.audioTracks}
                  onChange={(rows) => { setEditTarget({ ...editTarget, audioTracks: rows }); setEditAudioError(null) }}
                  streams={audioStreams !== 'error' && audioStreams.discovery === 'available' ? audioStreams.streams : null}
                  tracksLocked={activeSourceIds.has(editTarget.id)}
                  error={editAudioError}
                  hint={
                    activeSourceIds.has(editTarget.id) ? AUDIO_TRACKS_LIVE_MESSAGE
                      : audioStreams !== 'error' && audioStreams.discovery === 'available'
                        ? 'Each track gets its own mixer strip, in this order. Takes effect on the next production activation.'
                        : <>
                            {audioStreams === 'error'
                              ? 'Could not list audio streams. Enter the 0-based stream index manually.'
                              : audioStreams.reason === 'no-live-flow'
                                ? `${AUDIO_STREAMS_WHERE_HINT} Enter the 0-based stream index manually.`
                                : 'Audio stream discovery is not available yet. Enter the 0-based stream index manually.'}
                            {' '}Takes effect on the next production activation.
                          </>
                  }
                />
              )
            )}
            {editSaveError && <p role="alert" className="text-xs text-red-400">{editSaveError}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={closeEdit}>Cancel</Button>
              <Button variant="active" onClick={() => { void handleEdit() }} disabled={!editReady}>Save</Button>
            </div>
          </div>
        </Modal>
      )}

      <NewSourceDialog open={addOpen} onClose={() => setAddOpen(false)} />
    </div>
  )
}
