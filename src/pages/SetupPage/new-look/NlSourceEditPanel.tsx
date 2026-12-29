import { useId, type KeyboardEvent, type ReactNode } from 'react'
import { NlButton, NlPanel, NlTextField } from '@/components/new-look'
import { InlineCopyButton } from '@/components/ui/InlineCopyButton'
import { ClipReferenceFields } from '@/components/ui/ClipReferenceFields'
import { DirectionToggle, ListenerFields, RELAY_LABEL, RelayFields, RemovePassphraseButton, RunWithoutPassphrase, SrtWarning } from '@/components/ui/SrtDirectionFields'
import { maskCredential } from '@/lib/htmlSourceAuthPopup'
import { DEFAULT_RELAY, chosenRelay, dialInAddress, dialInUnknownReason, passphraseOf, srtConnectWarningText, srtRowLabel, stripPassphrase } from '@/lib/srt'
import { EFP_AUDIO_STREAM_NOTE, efpIgnoredAudioStreamNote, supportsAudioStreamSelection } from '@/lib/audio-stream-index'
import { AUDIO_STREAMS_WHERE_HINT, AUDIO_TRACKS_LIVE_MESSAGE, MAX_AUDIO_TRACKS } from '@/lib/audio-tracks'
import { formatCheckTime } from '@/lib/source-check'
import type { AudioStreamInfo } from '@/lib/api'
import { LATENCY_DEFAULT_MS, LATENCY_MAX_MS, LATENCY_MIN_MS } from '@/lib/latency'
import { AudioTracksFields } from '../AudioTracksFields'
import {
  CALLER_LABEL, DEFAULT_HEADER_NAME, LISTENER_LABEL, STREAM_TYPE_HAS_ADDRESS, STREAM_TYPE_HAS_LATENCY, STREAM_TYPE_LABELS,
  isSrt, type SourceEditor,
} from '../SourcesPanel'

/**
 * The side panel that edits a source on the new-look Inputs and outputs page
 * (OL-117a, studio#346). It has every field and action of Classic's Edit
 * Source dialog and uses the same state and saving (`useSourceEditor`), so a
 * source saved here is saved exactly as in Classic: the same PATCH, and
 * passphrases and credentials are shown and sent no more than there.
 */

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="m-0 p-0 border-0 flex flex-col gap-2 min-w-0">
      <legend className="p-0 mb-1 text-xs font-semibold text-[var(--nl-text)]">{title}</legend>
      {children}
    </fieldset>
  )
}

function ErrorText({ children }: { children: ReactNode }) {
  return <p role="alert" className="m-0 text-xs text-[var(--nl-warning)]">{children}</p>
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="m-0 text-[11px] text-[var(--nl-text-muted)]">{children}</p>
}

/**
 * The streams to pick tracks from: the live list, or else the list saved from
 * when the source was last live or checked (OL-120, open-live#736), or `null`
 * to choose by number.
 */
export function pickableStreams(audioStreams: SourceEditor['audioStreams']): { streams: AudioStreamInfo[]; savedAt: string | null } | null {
  if (audioStreams === null || audioStreams === 'error') return null
  if (audioStreams.discovery === 'available') return { streams: audioStreams.streams, savedAt: null }
  if (audioStreams.saved && audioStreams.saved.streams.length > 0) return { streams: audioStreams.saved.streams, savedAt: audioStreams.saved.readAt }
  return null
}

const CHOOSE_FROM_LIST = `Choose each track from the list. Each track gets its own channel in the audio mixer, in this order. Up to ${MAX_AUDIO_TRACKS} tracks. Takes effect on the next production activation.`

export function audioTracksHint(editor: Pick<SourceEditor, 'audioStreams'>, live: boolean): ReactNode {
  const { audioStreams } = editor
  if (live) return AUDIO_TRACKS_LIVE_MESSAGE
  const pickable = pickableStreams(audioStreams)
  if (pickable?.savedAt) {
    return `Saved tracks, read ${formatCheckTime(pickable.savedAt)}. The source is not live now, so they may have changed since. ${CHOOSE_FROM_LIST}`
  }
  if (pickable) return CHOOSE_FROM_LIST
  const why = audioStreams === 'error'
    ? 'Could not list audio streams.'
    : audioStreams?.discovery === 'unavailable' && audioStreams.reason === 'no-live-flow'
      ? AUDIO_STREAMS_WHERE_HINT
      : 'Audio stream discovery is not available yet.'
  return `${why} Choose each track by its number, starting at 0. Up to ${MAX_AUDIO_TRACKS} tracks. Takes effect on the next production activation.`
}

interface NlSourceEditPanelProps {
  editor: SourceEditor
  stromHost?: string
  onClose: () => void
}

export function NlSourceEditPanel({ editor, stromHost, onClose }: NlSourceEditPanelProps) {
  const {
    editTarget, setEditTarget, handleEdit, handleOpenInteractiveWindow, handleSaveAuth, handleClearAuth,
    editReady, editIsListener, editIsRelay, editPassphrasePending,
    editAddressError, setEditAddressError, editLatencyError, setEditLatencyError,
    editSaveError, editAudioError, setEditAudioError, audioStreams,
    authError, setAuthError, authBusy, activeSourceIds, offer, portMode,
  } = editor
  const titleId = useId()
  if (!editTarget) return null
  const pickable = pickableStreams(audioStreams)
  const t = editTarget
  const live = activeSourceIds.has(t.id)
  const srt = isSrt(t.streamType)
  const sendTo = srt && t.direction === t.storedDirection && t.storedDirection === 'listener'
    ? dialInAddress(t.stored, t.connect, stromHost)
    : null

  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
    }
  }

  return (
    <NlPanel
      role="dialog"
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      className="gap-4 p-4 max-h-full overflow-y-auto"
      data-testid="nl-source-panel"
    >
      <header className="flex items-start gap-2">
        <div className="mr-auto min-w-0">
          <h2 id={titleId} className="m-0 text-[15px] font-semibold normal-case tracking-normal truncate">Edit {t.name.trim() || 'source'}</h2>
          <p className="m-0 mt-1 text-xs text-[var(--nl-text-muted)]">Type: <span className="nl-mono">{STREAM_TYPE_LABELS[t.streamType]}</span></p>
        </div>
        <NlButton variant="ghost" size="sm" aria-label="Close" onClick={onClose}>✕</NlButton>
      </header>

      <NlTextField
        label="Name"
        autoFocus
        value={t.name}
        onChange={(e) => setEditTarget({ ...t, name: e.target.value })}
      />

      {t.streamType === 'clip' && live && (
        <Hint>This production is live. Changes to this clip apply at the next Cue.</Hint>
      )}

      {srt && (
        <Section title="Connection">
          <DirectionToggle
            value={t.direction}
            onChange={(direction) => { setEditTarget({ ...t, direction }); setEditAddressError(null) }}
            listenerLabel={LISTENER_LABEL}
            callerLabel={CALLER_LABEL}
            relayLabel={offer.relays.length > 0 || t.storedDirection === 'relay' ? RELAY_LABEL : undefined}
            // The stored direction stays selectable; Strom only decides new choices.
            listenerDisabled={!offer.listener && t.storedDirection !== 'listener'}
            note={offer.note}
          />
          {t.direction === t.storedDirection && <SrtWarning text={srtConnectWarningText(t.connect)} />}
        </Section>
      )}

      {t.streamType === 'clip' ? (
        <ClipReferenceFields
          value={t.clipRef}
          onChange={(clipRef) => { setEditTarget({ ...t, clipRef }); setEditAddressError(null) }}
          error={editAddressError}
        />
      ) : editIsListener ? (
        <>
          <ListenerFields
            mode={portMode}
            manualPort={t.manualPort}
            onManualPort={(manualPort) => setEditTarget({ ...t, manualPort })}
            passphrase={t.passphrase}
            onPassphrase={(passphrase) => { setEditTarget({ ...t, passphrase }); setEditAddressError(null) }}
            keepPort={t.storedDirection === 'listener' ? t.port : null}
            hasPassphrase={t.storedDirection === 'listener' && t.storedPassphrase}
            passphraseError={editAddressError}
            removePassphrase={t.removePassphrase}
            onRemovePassphrase={(removePassphrase) => setEditTarget({ ...t, removePassphrase })}
          />
          {t.port && t.storedDirection === 'listener' && (
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-[var(--nl-text-muted)]">Address to send to</span>
              <div className="flex items-start gap-2 min-w-0">
                <p className="m-0 nl-mono text-[11px] break-all min-w-0">{srtRowLabel(t.stored, t.connect, stromHost, 'Sender dials')}</p>
                {sendTo && <InlineCopyButton label="Copy" value={sendTo} />}
              </div>
            </div>
          )}
        </>
      ) : editIsRelay ? (
        <RelayFields
          who="The sender"
          passphrase={t.passphrase}
          onPassphrase={(passphrase) => { setEditTarget({ ...t, passphrase }); setEditAddressError(null) }}
          hasPassphrase={t.storedDirection === 'relay' && t.storedPassphrase}
          stored={t.storedDirection === 'relay'}
          removePassphrase={t.removePassphrase}
          onRemovePassphrase={(removePassphrase) => setEditTarget({ ...t, removePassphrase })}
          dialIn={dialInAddress(t.stored, t.connect)}
          dialInMissing={dialInUnknownReason(t.connect, offer.relays)}
          passphraseError={editAddressError}
          relays={offer.relays}
          showPicker={offer.relayPicker || (!!t.storedRelay && t.storedRelay !== DEFAULT_RELAY)}
          relay={chosenRelay(t.relay, offer.relays, t.storedRelay)}
          onRelay={(relay) => { setEditTarget({ ...t, relay }); setEditAddressError(null) }}
          storedRelay={t.storedRelay}
        />
      ) : STREAM_TYPE_HAS_ADDRESS[t.streamType] && (
        <div className="flex flex-col gap-1">
          <NlTextField
            label={srt ? "Sender's address" : 'Web address'}
            value={t.address}
            placeholder={srt ? 'srt://sender.example.com:9000?mode=caller' : 'https://example.com/overlay'}
            onChange={(e) => { setEditTarget({ ...t, address: e.target.value }); setEditAddressError(null) }}
          />
          {srt && passphraseOf(t.address) !== null && (
            <RemovePassphraseButton
              onClick={() => { setEditTarget({ ...t, address: stripPassphrase(t.address) }); setEditAddressError(null) }}
            />
          )}
          {editAddressError && <ErrorText>{editAddressError}</ErrorText>}
        </div>
      )}

      {editPassphrasePending && (
        <RunWithoutPassphrase
          checked={t.runWithoutPassphrase}
          onChange={(runWithoutPassphrase) => { setEditTarget({ ...t, runWithoutPassphrase }); setEditAddressError(null) }}
        />
      )}

      {t.streamType === 'html' && (
        <Section title="Sign-in">
          <label className="flex items-center gap-2 cursor-pointer text-[13px]">
            <input
              type="checkbox"
              checked={t.authEnabled}
              onChange={(e) => { setEditTarget({ ...t, authEnabled: e.target.checked }); setAuthError(null) }}
              className="accent-[var(--nl-accent)]"
            />
            Interactive (Popup)
          </label>
          <Hint>
            Log in through a popup, then store a scoped header credential (e.g. a bearer token) the
            server-side renderer sends with the page request. The credential is encrypted at rest and
            never shown again. Live session cookies are never captured or forwarded.
          </Hint>
          {!t.authEnabled && t.authHasStoredValue && (
            <p className="m-0 text-xs text-[var(--nl-warning)]">
              A credential is already stored for this source. Unchecking here and clicking Save will not
              remove it — check the box again and use "Clear" to remove it.
            </p>
          )}
          {t.authEnabled && !t.authHasStoredValue && !t.authHeaderValue.trim() && (
            <p className="m-0 text-xs text-[var(--nl-warning)]">
              Nothing is stored yet — enter a credential below before Save, or this checkbox alone will not be kept.
            </p>
          )}
          {t.authEnabled && (
            <>
              <NlTextField
                label="Header name"
                value={t.authHeaderName}
                placeholder={DEFAULT_HEADER_NAME}
                onChange={(e) => { setEditTarget({ ...t, authHeaderName: e.target.value }); setAuthError(null) }}
              />
              {/* Write-only: never filled from the API; only the masked form of a value entered or captured here is shown. */}
              <NlTextField
                label="Credential value"
                type="password"
                autoComplete="off"
                value={t.authHeaderValue}
                placeholder={t.authHasStoredValue ? '•••••••• (stored — leave blank to keep)' : 'Bearer …'}
                onChange={(e) => { setEditTarget({ ...t, authHeaderValue: e.target.value }); setAuthError(null) }}
                hint={t.authHeaderValue ? <span className="nl-mono">captured: {maskCredential(t.authHeaderValue)}</span> : undefined}
              />
              <div className="flex flex-wrap gap-2">
                <NlButton size="sm" onClick={() => { void handleOpenInteractiveWindow() }} disabled={authBusy}>Open Interactive Window</NlButton>
                <NlButton size="sm" variant="primary" onClick={() => { void handleSaveAuth() }} disabled={authBusy}>Save Credential</NlButton>
                {t.authHasStoredValue && (
                  <NlButton size="sm" variant="ghost" onClick={() => { void handleClearAuth() }} disabled={authBusy}>Clear</NlButton>
                )}
              </div>
              {authError && <ErrorText>{authError}</ErrorText>}
              <Hint>
                Note: server-side rendering of the credential is gated on an upstream renderer capability
                (spec ADR-003, OQ2). Until then the credential is stored but not yet applied at render time.
              </Hint>
            </>
          )}
        </Section>
      )}

      {STREAM_TYPE_HAS_LATENCY[t.streamType] && (
        <div className="flex flex-col gap-1">
          <NlTextField
            label="Latency (ms)"
            type="number"
            min={LATENCY_MIN_MS}
            max={LATENCY_MAX_MS}
            value={t.latency}
            placeholder={String(LATENCY_DEFAULT_MS)}
            onChange={(e) => { setEditTarget({ ...t, latency: e.target.value }); setEditLatencyError(null) }}
            hint={`${LATENCY_MIN_MS}-${LATENCY_MAX_MS} ms, default ${LATENCY_DEFAULT_MS}. Raise this if the picture breaks up.`}
          />
          {editLatencyError && <ErrorText>{editLatencyError}</ErrorText>}
        </div>
      )}

      {t.streamType === 'efp' && (
        <Section title="Audio">
          <Hint>
            {EFP_AUDIO_STREAM_NOTE}
            {Number(t.initialAudioStreamIndex) > 0 && ` ${efpIgnoredAudioStreamNote(Number(t.initialAudioStreamIndex))}`}
          </Hint>
        </Section>
      )}

      {supportsAudioStreamSelection(t.streamType) && (
        <Section title="Audio tracks">
          {audioStreams === null ? (
            <Hint>Looking for the tracks this source sends…</Hint>
          ) : (
            <AudioTracksFields
              idPrefix="nl-edit-audio-stream"
              rows={t.audioTracks}
              onChange={(rows) => { setEditTarget({ ...t, audioTracks: rows }); setEditAudioError(null) }}
              streams={pickable?.streams ?? null}
              streamsSaved={!!pickable?.savedAt}
              tracksLocked={live}
              error={editAudioError}
              hint={audioTracksHint(editor, live)}
            />
          )}
        </Section>
      )}

      {editSaveError && <ErrorText>{editSaveError}</ErrorText>}
      <div className="flex justify-end gap-2 pt-1">
        <NlButton onClick={onClose}>Cancel</NlButton>
        <NlButton variant="primary" onClick={() => { void handleEdit() }} disabled={!editReady}>Save</NlButton>
      </div>
    </NlPanel>
  )
}
