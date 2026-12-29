import { useId, type KeyboardEvent, type ReactNode } from 'react'
import { NlButton, NlPanel, NlStatus, NlTextField } from '@/components/new-look'
import { InlineCopyButton } from '@/components/ui/InlineCopyButton'
import { DirectionToggle, ListenerFields, RELAY_LABEL, RelayFields, RemovePassphraseButton, RunWithoutPassphrase, SrtWarning } from '@/components/ui/SrtDirectionFields'
import { RtmpFields } from '@/components/ui/RtmpDestinationFields'
import { DEFAULT_RELAY, chosenRelay, dialInAddress, dialInUnknownReason, passphraseOf, srtConnectWarningText, srtRowLabel, stripPassphrase } from '@/lib/srt'
import { storageSelection } from '@/lib/recordingOutput'
import { TAMS_NEXT_ACTIVATION } from '@/lib/tamsOutput'
import { PLAIN_OUTPUT_STATUS_LABELS, PROBLEM_WITHOUT_DETAIL, outputErrorPart, type OutputStatusView, type PlainOutputStatus } from '@/lib/outputStatus'
import type { NlState } from '@/components/new-look'
import type { Output } from '@/store/outputs.store'
import { TamsOutputFields } from '../TamsOutputFields'
import { CALLER_LABEL, LISTENER_LABEL, OUTPUT_TYPE_LABELS, RecordingStorageField, type OutputEditor } from '../OutputsPanel'

/**
 * The side panel of the new-look Outputs tab (OL-117b, studio#347). Editing
 * has every field of Classic's Edit Output dialog and uses the same state and
 * saving (`useOutputEditor`), so an output saved here is saved exactly as in
 * Classic: the same PATCH, and passphrases and stream keys are shown and sent
 * no more than there. An output that cannot be edited now (a production that
 * uses it is live) opens read-only, so its status and any error can still be
 * read.
 */

export const STATUS_STATE: Record<PlainOutputStatus, NlState> = {
  running: 'on',
  problem: 'warning',
  'not-running': 'off',
  'not-used': 'off',
}

export function OutputStatusMark({ view }: { view: OutputStatusView }) {
  return <NlStatus state={STATUS_STATE[view.status]} label={PLAIN_OUTPUT_STATUS_LABELS[view.status]} />
}

/** The error of an output with a Problem, one entry per failed part. */
export function OutputProblem({ view }: { view: OutputStatusView }) {
  if (view.status !== 'problem') return null
  return (
    <div
      role="status"
      data-testid="output-problem"
      className="flex flex-col gap-1.5 rounded-[var(--nl-radius-control)] bg-[var(--nl-button)] shadow-[inset_3px_0_0_var(--nl-warning)] px-3 py-2.5 text-[13px]"
    >
      <strong className="font-semibold">Problem</strong>
      {view.errors.length === 0 ? (
        <p className="m-0">{PROBLEM_WITHOUT_DETAIL}</p>
      ) : (
        <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
          {view.errors.map((e) => (
            <li key={`${e.outputId}:${e.mixerInput ?? 'program'}:${e.firstAt}`} className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[11px] text-[var(--nl-text-muted)]">
                {outputErrorPart(e)}{e.count > 1 ? ` · ${e.count} times` : ''} · last at {new Date(e.lastAt).toLocaleTimeString()}
              </span>
              <span className="nl-mono text-[12px] break-words">{e.error || 'No error text was sent.'}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function ErrorText({ children }: { children: ReactNode }) {
  return <p role="alert" className="m-0 text-xs text-[var(--nl-warning)]">{children}</p>
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="m-0 text-[11px] text-[var(--nl-text-muted)]">{children}</p>
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <span className="text-xs font-medium text-[var(--nl-text-muted)]">{label}</span>
      <div className="text-[13px] min-w-0">{children}</div>
    </div>
  )
}

interface PanelFrameProps {
  title: string
  subtitle: ReactNode
  onClose: () => void
  /** Focus the close button on open (the read-only view has no field to focus). */
  focusClose?: boolean
  children: ReactNode
}

function PanelFrame({ title, subtitle, onClose, focusClose, children }: PanelFrameProps) {
  const titleId = useId()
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
      data-testid="nl-output-panel"
    >
      <header className="flex items-start gap-2">
        <div className="mr-auto min-w-0">
          <h2 id={titleId} className="m-0 text-[15px] font-semibold normal-case tracking-normal truncate">{title}</h2>
          <div className="m-0 mt-1 text-xs text-[var(--nl-text-muted)]">{subtitle}</div>
        </div>
        <NlButton variant="ghost" size="sm" aria-label="Close" autoFocus={focusClose} onClick={onClose}>✕</NlButton>
      </header>
      {children}
    </NlPanel>
  )
}

interface NlOutputDetailsPanelProps {
  output: Output
  view: OutputStatusView
  /** Where it goes, as the table shows it. */
  destination: string
  /** The address viewers dial, with a copy button. */
  viewer: string | null
  usedIn: string
  /** Why it cannot be edited now. */
  lockedReason: string
  onClose: () => void
}

/** Read-only view of an output that cannot be edited now, so its Problem can still be read. */
export function NlOutputDetailsPanel({ output, view, destination, viewer, usedIn, lockedReason, onClose }: NlOutputDetailsPanelProps) {
  return (
    <PanelFrame
      title={output.name}
      subtitle={<>Type: <span className="nl-mono">{OUTPUT_TYPE_LABELS[output.outputType]}</span></>}
      onClose={onClose}
      focusClose
    >
      <OutputProblem view={view} />
      <Fact label="Status"><OutputStatusMark view={view} /></Fact>
      <Fact label="Destination">
        {destination ? <span className="nl-mono text-[12px] break-all">{destination}</span> : <span className="text-[var(--nl-text-muted)]">No address</span>}
      </Fact>
      {viewer && (
        <Fact label="Viewer address">
          <div className="flex items-start gap-2 min-w-0">
            <span className="nl-mono text-[12px] break-all min-w-0">{viewer}</span>
            <InlineCopyButton label="Copy" value={viewer} />
          </div>
        </Fact>
      )}
      <Fact label="Used in">{usedIn || <span className="text-[var(--nl-text-muted)]">Not used</span>}</Fact>
      <Hint>{lockedReason}</Hint>
      <div className="flex justify-end pt-1">
        <NlButton onClick={onClose}>Close</NlButton>
      </div>
    </PanelFrame>
  )
}

interface NlOutputEditPanelProps {
  editor: OutputEditor
  view: OutputStatusView
  stromHost?: string
  onClose: () => void
  /** Switches to the Storage tab (the "No storage available" link). */
  onOpenStorage?: () => void
}

export function NlOutputEditPanel({ editor, view, stromHost, onClose, onOpenStorage }: NlOutputEditPanelProps) {
  const {
    editTarget, setEditTarget, handleEdit, editReady, editPassphrasePending,
    editUrlError, setEditUrlError, editError, setEditError,
    tamsDefaults, tamsStorage, activeOutputIds, offer, portMode,
  } = editor
  if (!editTarget) return null
  const t = editTarget
  const viewer = t.direction === t.storedDirection && t.storedDirection === 'listener'
    ? dialInAddress(t.stored, t.connect, stromHost)
    : null

  return (
    <PanelFrame
      title={`Edit ${t.name.trim() || 'output'}`}
      subtitle={<>Type: <span className="nl-mono">{OUTPUT_TYPE_LABELS[t.outputType]}</span></>}
      onClose={onClose}
    >
      <OutputProblem view={view} />

      <NlTextField
        label="Name"
        autoFocus
        value={t.name}
        onChange={(e) => setEditTarget({ ...t, name: e.target.value })}
      />

      {t.outputType === 'tams' ? (
        <>
          <TamsOutputFields
            form={t.tams}
            onChange={(next) => { setEditTarget({ ...t, tams: { ...t.tams, ...next } }); setEditError(null) }}
            storage={tamsStorage}
            defaults={tamsDefaults}
            onOpenStorage={onOpenStorage ? () => { onClose(); onOpenStorage() } : undefined}
          />
          {activeOutputIds.has(t.id) && (
            <p role="note" className="m-0 text-xs text-[var(--nl-warning)]">A production using this output is live. {TAMS_NEXT_ACTIVATION}.</p>
          )}
        </>
      ) : t.outputType === 'recording' ? (
        <RecordingStorageField
          value={t.storage}
          current={storageSelection(t.connectionId)}
          onChange={(storage) => { setEditTarget({ ...t, storage }); setEditError(null) }}
          onOpenStorage={onOpenStorage ? () => { onClose(); onOpenStorage() } : undefined}
        />
      ) : t.outputType === 'rtmp' ? (
        <RtmpFields
          platform={t.platform}
          onPlatform={(platform) => setEditTarget({ ...t, platform })}
          customUrl={t.ingestUrl}
          onCustomUrl={(ingestUrl) => setEditTarget({ ...t, ingestUrl })}
          streamKey={t.streamKey}
          onStreamKey={(streamKey) => setEditTarget({ ...t, streamKey })}
          keyStored={t.keyStored}
          clearKey={t.clearKey}
          onClearKey={(clearKey) => setEditTarget({ ...t, clearKey })}
          resolvedIngestUrl={t.platform !== 'custom' ? t.ingestUrl : undefined}
        />
      ) : (
        <>
          <DirectionToggle
            value={t.direction}
            onChange={(direction) => { setEditTarget({ ...t, direction }); setEditUrlError(null) }}
            listenerLabel={LISTENER_LABEL}
            callerLabel={CALLER_LABEL}
            relayLabel={offer.relays.length > 0 || t.storedDirection === 'relay' ? RELAY_LABEL : undefined}
            // The stored direction stays selectable; Strom only decides new choices.
            listenerDisabled={!offer.listener && t.storedDirection !== 'listener'}
            note={offer.note}
          />
          {t.direction === t.storedDirection && <SrtWarning text={srtConnectWarningText(t.connect)} />}
          {t.direction === 'listener' ? (
            <>
              <ListenerFields
                mode={portMode}
                manualPort={t.manualPort}
                onManualPort={(manualPort) => setEditTarget({ ...t, manualPort })}
                passphrase={t.passphrase}
                onPassphrase={(passphrase) => { setEditTarget({ ...t, passphrase }); setEditUrlError(null) }}
                keepPort={t.storedDirection === 'listener' ? t.port : null}
                // "Leave blank to keep" only holds when the stored URL is a listener too.
                hasPassphrase={t.storedDirection === 'listener' && t.storedPassphrase}
                passphraseError={editUrlError}
                removePassphrase={t.removePassphrase}
                onRemovePassphrase={(removePassphrase) => setEditTarget({ ...t, removePassphrase })}
              />
              {t.port && t.storedDirection === 'listener' && (
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-[var(--nl-text-muted)]">Viewer address</span>
                  <div className="flex items-start gap-2 min-w-0">
                    <p className="m-0 nl-mono text-[11px] break-all min-w-0">{srtRowLabel(t.stored, t.connect, stromHost, 'Viewers dial')}</p>
                    {viewer && <InlineCopyButton label="Copy" value={viewer} />}
                  </div>
                </div>
              )}
            </>
          ) : t.direction === 'relay' ? (
            <RelayFields
              who="Viewers"
              passphrase={t.passphrase}
              onPassphrase={(passphrase) => { setEditTarget({ ...t, passphrase }); setEditUrlError(null) }}
              hasPassphrase={t.storedDirection === 'relay' && t.storedPassphrase}
              stored={t.storedDirection === 'relay'}
              removePassphrase={t.removePassphrase}
              onRemovePassphrase={(removePassphrase) => setEditTarget({ ...t, removePassphrase })}
              dialIn={dialInAddress(t.stored, t.connect)}
              dialInMissing={dialInUnknownReason(t.connect, offer.relays)}
              passphraseError={editUrlError}
              relays={offer.relays}
              showPicker={offer.relayPicker || (!!t.storedRelay && t.storedRelay !== DEFAULT_RELAY)}
              relay={chosenRelay(t.relay, offer.relays, t.storedRelay)}
              onRelay={(relay) => { setEditTarget({ ...t, relay }); setEditUrlError(null) }}
              storedRelay={t.storedRelay}
            />
          ) : (
            <div className="flex flex-col gap-1">
              <NlTextField
                label="Destination address"
                value={t.url}
                placeholder="srt://cdn.example.com:9000?mode=caller"
                onChange={(e) => { setEditTarget({ ...t, url: e.target.value }); setEditUrlError(null) }}
              />
              {passphraseOf(t.url) !== null && (
                <RemovePassphraseButton
                  onClick={() => { setEditTarget({ ...t, url: stripPassphrase(t.url) }); setEditUrlError(null) }}
                />
              )}
              {editUrlError && <ErrorText>{editUrlError}</ErrorText>}
            </div>
          )}
          {editPassphrasePending && (
            <RunWithoutPassphrase
              checked={t.runWithoutPassphrase}
              onChange={(runWithoutPassphrase) => { setEditTarget({ ...t, runWithoutPassphrase }); setEditUrlError(null) }}
            />
          )}
        </>
      )}

      {editError && <ErrorText>{editError}</ErrorText>}
      <div className="flex justify-end gap-2 pt-1">
        <NlButton onClick={onClose}>Cancel</NlButton>
        <NlButton variant="primary" onClick={() => { void handleEdit() }} disabled={!editReady}>Save</NlButton>
      </div>
    </PanelFrame>
  )
}
