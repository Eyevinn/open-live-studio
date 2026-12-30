import { useState, useEffect, useId, type ReactNode } from 'react'
import { useEditFromLink } from '@/hooks/useEditFromLink'
import { useOutputsStore, type OutputType, type Output } from '@/store/outputs.store'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { refreshServerInfo, useServerInfo } from '@/hooks/useServerInfo'
import type { OutputStatus, RtmpDestinationInput, RtmpPlatform, SrtConnect } from '@/lib/api'
import { DEFAULT_RELAY, bareQueryKeyError, buildListenerAddress, buildRelayAddress, chosenRelay, dialInAddress, dialInUnknownReason, isCallerAddress, listenerEditAddress, listenerPort, maskedPassphraseError, offeredDirection, passphraseError, passphraseOf, relayAddressPatch, relayNameOf, rendezvousError, srtConnectWarningText, srtDirection, srtRowLabel, srtSaveErrorMessage, stripPassphrase, type SrtDirection } from '@/lib/srt'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Badge } from '@/components/ui/Badge'
import { StatusDot } from '@/components/ui/StatusDot'
import { InlineCopyButton } from '@/components/ui/InlineCopyButton'
import { DirectionToggle, ListenerFields, RELAY_LABEL, RelayFields, RemovePassphraseButton, RunWithoutPassphrase, SrtWarning, inputCls, labelCls, listenerPortFor, listenerReady, useFieldClasses, useListenerPortMode, useSrtOffer } from '@/components/ui/SrtDirectionFields'
import { NlButton } from '@/components/new-look/NlButton'
import { nlForm } from '@/components/new-look/nlForm'
import { useLook } from '@/store/look.store'
import { RtmpFields, RTMP_PLATFORM_LABELS, streamKeyError, customUrlMissing } from '@/components/ui/RtmpDestinationFields'
import { useStorageStore } from '@/store/storage.store'
import { hasPendingSecret, usePendingSecretsStore } from '@/store/pendingSecrets.store'
import {
  NO_STORAGE_AVAILABLE,
  outputSaveErrorMessage,
  recordingCreateInput,
  recordingPatchInput,
  recordingStorageLabel,
  recordingStorageOptions,
  storageSelection,
} from '@/lib/recordingOutput'
import {
  TAMS_NEXT_ACTIVATION,
  TAMS_OUTPUT_LABEL,
  emptyTamsOutputForm,
  formFromTamsOutput,
  tamsCreateInput,
  tamsPatchInput,
  tamsSettingsSummary,
  tamsStorageLabel,
  validateTamsOutputForm,
  type TamsOutputForm,
} from '@/lib/tamsOutput'
import { useTamsDefaults } from '@/hooks/useTamsDefaults'
import { TamsOutputFields, tamsStorageReady, useTamsStorageConnections } from './TamsOutputFields'

const CREATABLE_OUTPUT_TYPES: OutputType[] = ['mpegtssrt', 'efpsrt', 'rtmp', 'recording', 'tams']

export const OUTPUT_TYPE_LABELS: Record<OutputType, string> = {
  mpegtssrt: 'MPEG-TS/SRT',
  efpsrt: 'EFP/SRT',
  whep: 'WHEP',
  rtmp: 'RTMP',
  recording: 'Recording',
  tams: TAMS_OUTPUT_LABEL,
}

/**
 * A TAMS output may be edited while a production using it is live: its
 * settings are read at activation (OL-82 §3.2). Every other type is locked.
 */
export function editLockedWhileLive(o: Pick<Output, 'outputType'>): boolean {
  return o.outputType !== 'tams'
}

export const LISTENER_LABEL = 'Listener'
export const CALLER_LABEL = 'Caller'

/**
 * Render the derived output health (open-live #255) as a badge. `degraded`
 * means a part of this output reported a pipeline error while the production
 * runs (open-live#701); `detail` is that error text, shown as a tooltip.
 */
function StatusBadge({ status, detail }: { status: OutputStatus; detail?: string }) {
  const badge = (() => {
    switch (status) {
      case 'healthy': return <Badge variant="connected" label="HEALTHY" />
      case 'degraded': return <Badge variant="connecting" label="DEGRADED" />
      case 'down': return <Badge variant="error" label="DOWN" />
      case 'unknown': return <Badge variant="idle" label="UNKNOWN" />
    }
  })()
  return status === 'degraded' && detail ? <span title={detail}>{badge}</span> : badge
}

function timeSince(ts: number): string {
  const secs = Math.floor((Date.now() - ts) / 1000)
  if (secs < 5) return 'just now'
  if (secs < 60) return `${secs}s ago`
  return `${Math.floor(secs / 60)}m ago`
}

interface EditState {
  id: string
  name: string
  outputType: OutputType
  /** The URL as stored (passphrase masked by the backend). SRT outputs only. */
  stored: string
  /** Which way the stored URL points, read once on open; null when there is none. */
  storedDirection: SrtDirection | null
  /** Whether the stored URL carries a passphrase (masked). */
  storedPassphrase: boolean
  /** The backend's dial-in address for the stored URL (relay: `srt://<relay>?streamid=<id>`). */
  connect?: SrtConnect
  /** The relay the stored URL uses, when it is a relay address. */
  storedRelay: string | null
  /** Relay mode: the relay picked in the form ('' = the stored or first one, see `chosenRelay`). */
  relay: string
  direction: SrtDirection
  url: string
  port: number | null
  manualPort: string
  passphrase: string
  /** Listener mode: the operator asked to remove the stored passphrase. */
  removePassphrase: boolean
  /** A restore left a passphrase to set and the operator chose none (studio#269). */
  runWithoutPassphrase: boolean
  // RTMP-only fields (present when outputType === 'rtmp').
  platform: RtmpPlatform
  /** Resolved ingest URL as stored (custom carries the operator URL; presets a table URL). */
  ingestUrl: string
  /** Whether a stream key is stored server-side (from `streamKeySet`). */
  keyStored: boolean
  /** A replacement stream key the operator is entering. Never seeded from the server. */
  streamKey: string
  /** Operator asked to clear the stored key. */
  clearKey: boolean
  // Recording-only fields (present when outputType === 'recording').
  /** `connectionId` as stored; absent or "default" = the instance default. */
  connectionId?: string
  /** Storage selector value: '' = default, else a stored connection id. */
  storage: string
  // TAMS-only fields (present when outputType === 'tams').
  tams: TamsOutputForm
}

interface RecordingStorageFieldProps {
  value: string
  onChange: (value: string) => void
  /** Selection stored on the output being edited; kept as an option even if no longer offered. */
  current?: string
  onOpenStorage?: () => void
}

/**
 * Storage selector of a Recording output (studio#219): the default entry plus
 * stored connections with role `recording` or `both`. With nothing selectable it
 * shows "No storage available" and a link to the Storage tab; the dialog then
 * disables Save (see `recordingStorageReady`).
 */
export function RecordingStorageField({ value, onChange, current, onOpenStorage }: RecordingStorageFieldProps) {
  const connections = useStorageStore((s) => s.connections)
  const loaded = useStorageStore((s) => s.loaded)
  const loadError = useStorageStore((s) => s.loadError)
  const fetchStorage = useStorageStore((s) => s.fetchAll)
  const { options, available } = recordingStorageOptions(connections, current)
  const nl = useLook() === 'new'
  const c = useFieldClasses()

  if (!loaded) {
    return (
      <div>
        <label className={c.label}>Storage</label>
        {loadError ? (
          <p className={c.error}>
            Could not load storage connections: {loadError}{' '}
            <button type="button" className={c.link} onClick={() => void fetchStorage()}>Retry</button>
          </p>
        ) : (
          <p className={c.muted}>Loading storage connections…</p>
        )}
      </div>
    )
  }

  if (!available && current === undefined) {
    return (
      <div>
        <label className={c.label}>Storage</label>
        <p className={nl ? nlForm.warning : 'text-sm text-amber-400'}>{NO_STORAGE_AVAILABLE}</p>
        <p className={`${c.muted} mt-1`}>
          This server has no default storage and no recording storage connection with a default bucket.{' '}
          {onOpenStorage
            ? <button type="button" className={nl ? nlForm.link : 'underline text-[--color-accent] hover:text-orange-500'} onClick={onOpenStorage}>Add one in the Storage tab</button>
            : 'Add one in the Storage tab'}
          .
        </p>
      </div>
    )
  }

  return (
    <div>
      <label className={c.label}>Storage</label>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={c.input}>
        {options.map((o) => (
          <option key={o.value || '__default__'} value={o.value} disabled={o.disabled}>{o.label}</option>
        ))}
      </select>
      <p className={`${c.muted} mt-1`}>
        Where the recording is uploaded when the production is deactivated. Offers the default storage and connections with the role Recordings or Clips and recordings.
      </p>
    </div>
  )
}

/** True when the selector holds a selectable value (connections loaded, option enabled). */
function recordingStorageReady(
  connections: Parameters<typeof recordingStorageOptions>[0],
  loaded: boolean,
  value: string,
  current?: string,
): boolean {
  if (!loaded) return false
  return recordingStorageOptions(connections, current).options.some((o) => o.value === value && !o.disabled)
}

function withCallerMode(url: string): string {
  return /[?&]mode=/i.test(url) ? url : url + (url.includes('?') ? '&' : '?') + 'mode=caller'
}

export interface NewOutputDialogProps {
  open: boolean
  /** Called when the dialog closes: after a cancel, or after `onCreated`. */
  onClose: () => void
  /** Called with the new output once it is created. */
  onCreated?: (output: Output) => void
  /** Switches Setup to the Storage tab (the "No storage available" link). */
  onOpenStorage?: () => void
  /** Shown above the form (Production options says where the output goes, studio#329). */
  intro?: ReactNode
}

/**
 * The New Output dialog. Setup's Outputs tab and the new-look Production
 * options (studio#329) both use it, so an output is created the same way from
 * either place (`POST /outputs`).
 */
export function NewOutputDialog({ open, onClose, onCreated, onOpenStorage, intro }: NewOutputDialogProps) {
  const outputs = useOutputsStore((s) => s.outputs)
  const addOutput = useOutputsStore((s) => s.addOutput)
  const portMode = useListenerPortMode()
  const offer = useSrtOffer()
  const storageConnections = useStorageStore((s) => s.connections)
  const storageLoaded = useStorageStore((s) => s.loaded)
  const fetchStorage = useStorageStore((s) => s.fetchAll)
  const nl = useLook() === 'new'
  const c = useFieldClasses()
  const nameId = useId()
  const typeLabelId = useId()
  const urlId = useId()
  // server-info `srt` follows Strom (capabilities, relays, ports): read it
  // again whenever the dialog opens, so the choices are current.
  useEffect(() => {
    if (open) void refreshServerInfo()
  }, [open])
  // The Outputs tab loads storage itself; elsewhere the dialog does.
  useEffect(() => {
    if (open && !storageLoaded) void fetchStorage()
  }, [open, storageLoaded, fetchStorage])
  const [addUrlError, setAddUrlError] = useState<string | null>(null)
  // Backend message of a failed create, shown once inside the dialog
  // (the API call is quiet, so there is no toast as well).
  const [addError, setAddError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [newName, setNewName] = useState('')
  const [newType, setNewType] = useState<OutputType>('mpegtssrt')
  const [newDirectionChoice, setNewDirection] = useState<SrtDirection>('listener')
  // Listener (or Via relay) chosen while Strom cannot do it falls back to caller.
  const newDirection = offeredDirection(newDirectionChoice, offer)
  const [newRelayChoice, setNewRelay] = useState('')
  const newRelay = chosenRelay(newRelayChoice, offer.relays)
  const [newUrl, setNewUrl] = useState('')
  const [newManualPort, setNewManualPort] = useState('')
  const [newPassphrase, setNewPassphrase] = useState('')
  const [newPlatform, setNewPlatform] = useState<RtmpPlatform>('youtube')
  const [newCustomUrl, setNewCustomUrl] = useState('')
  const [newStreamKey, setNewStreamKey] = useState('')
  const [newStorage, setNewStorage] = useState('')
  const [newTams, setNewTams] = useState<TamsOutputForm>(emptyTamsOutputForm)
  const tamsFormOpen = open && newType === 'tams'
  const tamsDefaults = useTamsDefaults(tamsFormOpen)
  const tamsStorage = useTamsStorageConnections(tamsFormOpen)
  // The TAMS storage picker starts on the first TAMS gateway, like the recording one.
  const newTamsConnection = newTams.connectionId || tamsStorage.connections[0]?.id || ''

  function resetAdd() {
    setNewName('')
    setNewType('mpegtssrt')
    setNewDirection('listener')
    setNewUrl('')
    setNewManualPort('')
    setNewPassphrase('')
    setNewRelay('')
    setNewPlatform('youtube')
    setNewCustomUrl('')
    setNewStreamKey('')
    setNewStorage('')
    setNewTams(emptyTamsOutputForm)
    setAddUrlError(null)
    setAddError(null)
  }

  function close() {
    resetAdd()
    onClose()
  }

  const rtmpAddReady =
    !!newStreamKey.trim() && !streamKeyError(newStreamKey) && !customUrlMissing(newPlatform, newCustomUrl)
  // The selector starts on the default; when the server has none, fall back to
  // the first selectable connection so Save sends a real target.
  const addStorageOptions = recordingStorageOptions(storageConnections).options
  const newStorageValue = addStorageOptions.some((o) => o.value === newStorage && !o.disabled)
    ? newStorage
    : (addStorageOptions.find((o) => !o.disabled)?.value ?? newStorage)
  const addReady = !!newName.trim() && !saving && (
    newType === 'tams'
      ? tamsStorageReady(tamsStorage, newTamsConnection)
      : newType === 'rtmp'
      ? rtmpAddReady
      : newType === 'recording'
        ? recordingStorageReady(storageConnections, storageLoaded, newStorageValue)
        : newDirection === 'listener' ? listenerReady(portMode, newManualPort)
        : newDirection === 'relay' ? true
        : !!newUrl.trim()
  )

  async function submitAdd(body: Parameters<typeof addOutput>[0]) {
    setAddError(null)
    setSaving(true)
    let created: Output
    try {
      created = await addOutput(body)
    } catch (err) {
      // Keep the dialog open with the entered values; show the backend message once.
      setAddError(srtSaveErrorMessage(err, offer) ?? outputSaveErrorMessage(err))
      return
    } finally {
      setSaving(false)
    }
    onCreated?.(created)
    close()
  }

  async function handleAdd() {
    if (!addReady) return
    if (newType === 'tams') {
      const form = { ...newTams, connectionId: newTamsConnection }
      const invalid = validateTamsOutputForm(form, tamsDefaults)
      if (invalid) { setAddError(invalid); return }
      await submitAdd(tamsCreateInput(newName, form))
      return
    }
    if (newType === 'recording') {
      await submitAdd(recordingCreateInput(newName, newStorageValue))
      return
    }
    if (newType === 'rtmp') {
      const rtmp: RtmpDestinationInput = {
        platform: newPlatform,
        streamKey: newStreamKey,
        ...(newPlatform === 'custom' ? { ingestUrl: newCustomUrl.trim() } : {}),
      }
      await submitAdd({ name: newName.trim(), outputType: 'rtmp', rtmp })
      return
    }
    if (newDirection === 'listener' || newDirection === 'relay') {
      const ppErr = passphraseError(newPassphrase)
      if (ppErr) { setAddUrlError(ppErr); return }
    }
    let url: string
    if (newDirection === 'listener') {
      const port = listenerPortFor(portMode, newManualPort)
      if (port === null) return
      url = buildListenerAddress(port, newPassphrase)
    } else if (newDirection === 'relay') {
      url = buildRelayAddress(newPassphrase, newRelay)
    } else {
      if (!isCallerAddress(newUrl)) { setAddUrlError("Enter the destination's host and port, e.g. srt://cdn.example.com:9000?mode=caller"); return }
      url = withCallerMode(newUrl.trim())
      const queryErr = bareQueryKeyError(url) ?? rendezvousError(url, offer)
      if (queryErr) { setAddUrlError(queryErr); return }
      const duplicate = outputs.find((o) => o.url?.trim() === url)
      if (duplicate) { setAddUrlError(`Address already used by "${duplicate.name}"`); return }
    }
    await submitAdd({ name: newName.trim(), outputType: newType, url })
  }

  return (
    <Modal
      open={open}
      // New look (OL-137, #403): sentence case title, new-look buttons, the
      // chosen type in purple; the fields and checks are the same.
      title={nl ? 'New output' : 'New Output'}
      onClose={close}
      footer={nl ? (
        <div className="flex justify-end gap-2">
          <NlButton onClick={close}>Cancel</NlButton>
          <NlButton variant="primary" onClick={() => void handleAdd()} disabled={!addReady}>Save</NlButton>
        </div>
      ) : (
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button variant="active" onClick={() => void handleAdd()} disabled={!addReady}>
            Save
          </Button>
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
            placeholder={newType === 'recording' ? 'Program recording' : newType === 'tams' ? 'TAMS 1 s' : 'Program SRT'}
            className={c.input}
          />
        </div>
        {nl ? (
          <div role="group" aria-labelledby={typeLabelId}>
            <span id={typeLabelId} className={nlForm.label}>Type</span>
            <div className="grid grid-cols-2 gap-2">
              {CREATABLE_OUTPUT_TYPES.map((t) => (
                <NlButton key={t} selected={newType === t} className="w-full" onClick={() => { setNewType(t); setAddError(null) }}>
                  {OUTPUT_TYPE_LABELS[t]}
                </NlButton>
              ))}
            </div>
          </div>
        ) : (
          <div>
            <label className={labelCls}>Type</label>
            <div className="grid grid-cols-2 gap-2">
              {CREATABLE_OUTPUT_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => { setNewType(t); setAddError(null) }}
                  className={`py-2 rounded text-sm border transition-colors ${
                    newType === t
                      ? 'bg-[var(--color-accent)] border-[var(--color-accent)] text-white'
                      : 'bg-[var(--color-surface-2)] border-[var(--color-border-strong)] text-[var(--color-text-muted)] hover:text-orange-500'
                  }`}
                >
                  {OUTPUT_TYPE_LABELS[t]}
                </button>
              ))}
            </div>
          </div>
        )}
        {newType === 'tams' ? (
          <TamsOutputFields
            form={{ ...newTams, connectionId: newTamsConnection }}
            onChange={(next) => { setNewTams((f) => ({ ...f, connectionId: newTamsConnection, ...next })); setAddError(null) }}
            storage={tamsStorage}
            defaults={tamsDefaults}
            onOpenStorage={onOpenStorage ? () => { close(); onOpenStorage() } : undefined}
          />
        ) : newType === 'recording' ? (
          <RecordingStorageField
            value={newStorageValue}
            onChange={(v) => { setNewStorage(v); setAddError(null) }}
            onOpenStorage={onOpenStorage ? () => { close(); onOpenStorage() } : undefined}
          />
        ) : newType === 'rtmp' ? (
          <RtmpFields
            platform={newPlatform}
            onPlatform={setNewPlatform}
            customUrl={newCustomUrl}
            onCustomUrl={setNewCustomUrl}
            streamKey={newStreamKey}
            onStreamKey={setNewStreamKey}
          />
        ) : (
          <>
            <DirectionToggle
              value={newDirection}
              onChange={(d) => { setNewDirection(d); setAddUrlError(null) }}
              listenerLabel={LISTENER_LABEL}
              callerLabel={CALLER_LABEL}
              relayLabel={offer.relays.length > 0 ? RELAY_LABEL : undefined}
              listenerDisabled={!offer.listener}
              note={offer.note}
            />
            {newDirection === 'listener' ? (
              <ListenerFields
                mode={portMode}
                manualPort={newManualPort}
                onManualPort={setNewManualPort}
                passphrase={newPassphrase}
                onPassphrase={(v) => { setNewPassphrase(v); setAddUrlError(null) }}
                passphraseError={addUrlError}
              />
            ) : newDirection === 'relay' ? (
              <RelayFields
                who="Viewers"
                passphrase={newPassphrase}
                onPassphrase={(v) => { setNewPassphrase(v); setAddUrlError(null) }}
                passphraseError={addUrlError}
                relays={offer.relays}
                showPicker={offer.relayPicker}
                relay={newRelay}
                onRelay={(relay) => { setNewRelay(relay); setAddError(null) }}
              />
            ) : (
              <div>
                <label className={c.label} htmlFor={nl ? urlId : undefined}>Destination address</label>
                <input
                  id={nl ? urlId : undefined}
                  type="text"
                  value={newUrl}
                  onChange={(e) => { setNewUrl(e.target.value); setAddUrlError(null) }}
                  placeholder="srt://cdn.example.com:9000?mode=caller"
                  className={c.input}
                />
                {addUrlError && <p className={`${c.error} mt-1`}>{addUrlError}</p>}
              </div>
            )}
          </>
        )}
        {addError && <p className={c.error} role="alert">{addError}</p>}
      </div>
    </Modal>
  )
}

/** Ids of the outputs an active or activating production uses. */
export function activeOutputIdsOf(productions: readonly Production[]): Set<string> {
  return new Set(
    productions
      .filter((p) => p.status === 'active' || p.status === 'activating')
      .flatMap((p) => p.outputAssignments.map((o) => o.outputId)),
  )
}

/**
 * Error text per output from the running productions' `outputErrors`
 * (open-live#701), one line per failed part.
 */
export function outputErrorTextOf(productions: readonly Production[]): Map<string, string> {
  const text = new Map<string, string>()
  for (const p of productions) {
    if (p.status !== 'active') continue
    for (const e of p.outputErrors ?? []) {
      if (!e.error) continue
      const prev = text.get(e.outputId)
      text.set(e.outputId, prev ? `${prev}\n${e.error}` : e.error)
    }
  }
  return text
}

/**
 * The Edit Output state and saving, shared by Classic's Edit dialog and the
 * new-look side panel (OL-117b, studio#347), so both looks send the same
 * PATCH and handle passphrases and stream keys the same way.
 */
export function useOutputEditor() {
  const outputs = useOutputsStore((s) => s.outputs)
  const updateOutput = useOutputsStore((s) => s.updateOutput)
  const productions = useProductionsStore((s) => s.productions)
  const portMode = useListenerPortMode()
  const offer = useSrtOffer()
  const storageConnections = useStorageStore((s) => s.connections)
  const storageLoaded = useStorageStore((s) => s.loaded)

  const activeOutputIds = activeOutputIdsOf(productions)

  const [editTarget, setEditTarget] = useState<EditState | null>(null)
  const pendingSecrets = usePendingSecretsStore((s) => s.items)
  const dismissPendingSecret = usePendingSecretsStore((s) => s.dismiss)
  // server-info `srt` follows Strom (capabilities, relays, ports): read it
  // again whenever a New or Edit dialog opens, so the choices are current.
  const editOpenId = editTarget?.id ?? null
  // (New Output does the same in NewOutputDialog.)
  useEffect(() => {
    if (editOpenId !== null) void refreshServerInfo()
  }, [editOpenId])
  const [editUrlError, setEditUrlError] = useState<string | null>(null)
  // Backend message of a failed create/update, shown once inside the dialog
  // (the API calls are quiet, so there is no toast as well).
  const [editError, setEditError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  /** "<name> saved … applies from the next activation" after a TAMS edit while live. */
  const [notice, setNotice] = useState<string | null>(null)
  const tamsFormOpen = editTarget?.outputType === 'tams'
  const tamsDefaults = useTamsDefaults(tamsFormOpen)
  const tamsStorage = useTamsStorageConnections(tamsFormOpen)

  function openEdit(o: Output) {
    const stored = o.url ?? ''
    const storedDirection = stored ? srtDirection(stored) : null
    const direction = storedDirection ?? 'listener'
    setEditTarget({
      id: o.id,
      name: o.name,
      outputType: o.outputType,
      stored,
      storedDirection,
      storedPassphrase: passphraseOf(stored) !== null,
      connect: o.connect,
      storedRelay: direction === 'relay' ? relayNameOf(stored) : null,
      relay: '',
      direction,
      url: direction === 'caller' ? stored : '',
      port: direction === 'listener' ? listenerPort(stored) : null,
      manualPort: '',
      passphrase: '',
      removePassphrase: false,
      runWithoutPassphrase: false,
      platform: o.rtmp?.platform ?? 'youtube',
      ingestUrl: o.rtmp?.ingestUrl ?? '',
      keyStored: !!o.rtmp?.streamKeySet,
      streamKey: '',
      clearKey: false,
      connectionId: o.connectionId,
      storage: storageSelection(o.connectionId),
      tams: formFromTamsOutput(o),
    })
    setEditUrlError(null)
    setEditError(null)
  }

  function closeEdit() {
    setEditTarget(null)
    setEditUrlError(null)
    setEditError(null)
  }

  const editReady = !!editTarget && !!editTarget.name.trim() && !saving && (
    editTarget.outputType === 'tams'
      ? tamsStorageReady(tamsStorage, editTarget.tams.connectionId)
      : editTarget.outputType === 'recording'
      ? recordingStorageReady(storageConnections, storageLoaded, editTarget.storage, storageSelection(editTarget.connectionId)) ||
        // Unchanged storage (even one no longer offered) can be kept on a rename.
        editTarget.storage === storageSelection(editTarget.connectionId)
      : editTarget.outputType === 'rtmp'
      ? (editTarget.platform !== 'custom' || !!editTarget.ingestUrl.trim()) &&
        !(editTarget.streamKey.length > 0 && streamKeyError(editTarget.streamKey))
      : editTarget.direction === 'listener'
        ? listenerReady(portMode, editTarget.manualPort, editTarget.port)
        : editTarget.direction === 'relay' ? true
        : !!editTarget.url.trim()
  )

  async function submitEdit(id: string, body: Parameters<typeof updateOutput>[1]): Promise<boolean> {
    setEditError(null)
    setSaving(true)
    try {
      if (Object.keys(body).length > 0) {
        const updated = await updateOutput(id, body)
        setNotice(updated.appliesFrom === 'next-activation'
          ? `${updated.name} saved. A production using it is live: ${TAMS_NEXT_ACTIVATION.toLowerCase()}.`
          : null)
      }
      closeEdit()
      return true
    } catch (err) {
      // Keep the dialog open with the entered values; show the backend message once.
      setEditError(srtSaveErrorMessage(err, offer) ?? outputSaveErrorMessage(err))
      return false
    } finally {
      setSaving(false)
    }
  }

  /** A restore left this SRT output's passphrase to set (studio#266/#269). */
  const editPassphrasePending = !!editTarget && (editTarget.outputType === 'mpegtssrt' || editTarget.outputType === 'efpsrt')
    && hasPendingSecret(pendingSecrets, 'output', editTarget.id, 'passphrase')

  async function handleEdit() {
    if (!editTarget || !editReady) return
    if (editTarget.outputType === 'tams') {
      const invalid = validateTamsOutputForm(editTarget.tams, tamsDefaults)
      if (invalid) { setEditError(invalid); return }
      const original = outputs.find((o) => o.id === editTarget.id)
      await submitEdit(
        editTarget.id,
        tamsPatchInput(editTarget.name, { name: original?.name ?? '', connectionId: original?.connectionId, tams: original?.tams }, editTarget.tams),
      )
      return
    }
    if (editTarget.outputType === 'recording') {
      const original = outputs.find((o) => o.id === editTarget.id)
      await submitEdit(
        editTarget.id,
        recordingPatchInput(editTarget.name, { name: original?.name ?? '', connectionId: editTarget.connectionId }, editTarget.storage),
      )
      return
    }
    if (editTarget.outputType === 'rtmp') {
      // Build the write-only rtmp patch. streamKey: cleared → '', a new key →
      // send it, otherwise omitted so the stored ciphertext is kept untouched.
      const rtmp: RtmpDestinationInput = { platform: editTarget.platform }
      if (editTarget.platform === 'custom') rtmp.ingestUrl = editTarget.ingestUrl.trim()
      if (editTarget.clearKey) rtmp.streamKey = ''
      else if (editTarget.streamKey.trim()) rtmp.streamKey = editTarget.streamKey
      await submitEdit(editTarget.id, { name: editTarget.name.trim(), rtmp })
      return
    }
    const editRelay = chosenRelay(editTarget.relay, offer.relays, editTarget.storedRelay)
    // "Run without passphrase" (studio#269): whatever was typed, none is set.
    const noPassphrase = editTarget.runWithoutPassphrase && editPassphrasePending
    const passphrase = noPassphrase ? '' : editTarget.passphrase
    if (editTarget.direction === 'listener' || editTarget.direction === 'relay') {
      const ppErr = editTarget.removePassphrase ? null : passphraseError(passphrase)
      if (ppErr) { setEditUrlError(ppErr); return }
    }
    let url: string | undefined
    if (editTarget.direction === 'listener') {
      const port = listenerPortFor(portMode, editTarget.manualPort, editTarget.port)
      if (port === null) return
      url = listenerEditAddress({ ...editTarget, passphrase, port })
    } else if (editTarget.direction === 'relay') {
      url = relayAddressPatch({ ...editTarget, passphrase, relay: editRelay })
    } else {
      if (!isCallerAddress(editTarget.url)) { setEditUrlError("Enter the destination's host and port, e.g. srt://cdn.example.com:9000?mode=caller"); return }
      url = withCallerMode(noPassphrase ? stripPassphrase(editTarget.url.trim()) : editTarget.url.trim())
      const maskErr = maskedPassphraseError(url, editTarget.stored)
      if (maskErr) { setEditUrlError(maskErr); return }
      // A stored URL that is not sent again stays saveable as it is.
      const queryErr = url === editTarget.stored ? null : bareQueryKeyError(url) ?? rendezvousError(url, offer)
      if (queryErr) { setEditUrlError(queryErr); return }
      const duplicate = outputs.find((o) => o.id !== editTarget.id && o.url?.trim() === url)
      if (duplicate) { setEditUrlError(`Address already used by "${duplicate.name}"`); return }
      if (url === editTarget.stored) url = undefined
    }
    const saved = await submitEdit(editTarget.id, { name: editTarget.name.trim(), ...(url !== undefined ? { url } : {}) })
    if (saved && noPassphrase) dismissPendingSecret('output', editTarget.id, 'passphrase')
  }

  return {
    editTarget, setEditTarget, openEdit, closeEdit, handleEdit, editReady, editPassphrasePending,
    editUrlError, setEditUrlError, editError, setEditError, notice, setNotice,
    tamsDefaults, tamsStorage, activeOutputIds, offer, portMode,
  }
}

export type OutputEditor = ReturnType<typeof useOutputEditor>

interface OutputsPanelProps {
  /** Switches Setup to the Storage tab (the "No storage available" link). */
  onOpenStorage?: () => void
  /** Open this output's edit dialog once it is loaded (`?edit=<id>`, studio#266). */
  editId?: string | null
  /** Called once the `editId` dialog has opened (or the output cannot be edited now). */
  onEditOpened?: () => void
  /**
   * Show this output and its error (`?focus=<id>`): the control room's link
   * on "1 of N has a problem" (OL-115, studio#318). A running output cannot be
   * edited, so the row is shown instead of the edit dialog.
   */
  focusId?: string | null
}

export function OutputsPanel({ onOpenStorage, editId, onEditOpened, focusId }: OutputsPanelProps = {}) {
  const { outputs, isLoading, lastFetchedAt, removeOutput, fetchAll } = useOutputsStore()
  const productions = useProductionsStore((s) => s.productions)
  const { info } = useServerInfo()
  const storageConnections = useStorageStore((s) => s.connections)
  const storageLoaded = useStorageStore((s) => s.loaded)
  const fetchStorage = useStorageStore((s) => s.fetchAll)

  useEffect(() => {
    void fetchAll()
    const id = setInterval(() => void fetchAll(), 15000)
    return () => clearInterval(id)
  }, [fetchAll])

  // Connection names for Recording rows and the storage selector.
  useEffect(() => { void fetchStorage() }, [fetchStorage])

  // Error text per output, for the DEGRADED badge's tooltip.
  const outputErrorText = outputErrorTextOf(productions)

  // Scroll the focused output into view once it is in the list.
  const focusLoaded = !!focusId && outputs.some((o) => o.id === focusId)
  useEffect(() => {
    if (!focusLoaded || !focusId) return
    document.getElementById(`output-row-${focusId}`)?.scrollIntoView?.({ block: 'center' })
  }, [focusLoaded, focusId])

  const [addOpen, setAddOpen] = useState(false)
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const {
    editTarget, setEditTarget, openEdit, closeEdit, handleEdit, editReady, editPassphrasePending,
    editUrlError, setEditUrlError, editError, setEditError, notice, setNotice,
    tamsDefaults, tamsStorage, activeOutputIds, offer, portMode,
  } = useOutputEditor()

  // Not while a production that uses it is live (a TAMS output aside): the row's Edit is off then too.
  useEditFromLink(editId, outputs, (o) => { if (!activeOutputIds.has(o.id) || !editLockedWhileLive(o)) openEdit(o) }, onEditOpened)

  async function handleDelete(id: string) {
    setDeleteError(null)
    try {
      await removeOutput(id)
      setDeleteTargetId(null)
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete output')
    }
  }

  const deleteTarget = deleteTargetId ? outputs.find((o) => o.id === deleteTargetId) : null

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs text-[--color-text-muted] font-mono">
            {outputs.length} outputs · refreshed {timeSince(lastFetchedAt)}
          </span>
          {isLoading && <span className="text-xs text-[--color-accent]">Refreshing…</span>}
        </div>
        <Button size="sm" variant="active" onClick={() => setAddOpen(true)}>+ New Output</Button>
      </div>

      {notice && (
        <div role="status" className="flex items-center justify-between rounded border border-amber-600 px-3 py-2 text-xs text-amber-300">
          <span>{notice}</span>
          <Button size="sm" variant="ghost" onClick={() => setNotice(null)}>Dismiss</Button>
        </div>
      )}

      <div className="flex flex-col gap-1">
        {outputs.map((o) => {
          const inActiveProd = activeOutputIds.has(o.id)
          const editLocked = inActiveProd && editLockedWhileLive(o)
          const viewer = o.url ? dialInAddress(o.url, o.connect, info?.stromHost) : null
          const focused = o.id === focusId
          const problem = focused ? outputErrorText.get(o.id) : undefined
          return (
            <div
              key={o.id}
              id={`output-row-${o.id}`}
              aria-current={focused || undefined}
              className={`flex items-center gap-3 px-3 py-2.5 rounded bg-[--color-surface-3] border transition-colors ${focused ? 'ring-2 ring-amber-400 ' : ''}${
                editLocked
                  ? 'border-[--color-border] hover:border-zinc-600 cursor-not-allowed'
                  : 'border-[--color-border] hover:border-orange-500 cursor-pointer'
              }`}
              onClick={() => !editLocked && openEdit(o)}
            >
              <StatusDot color={inActiveProd ? 'red' : 'gray'} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-[--color-text-primary] truncate">{o.name}</span>
                  <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-[--color-surface-raised] text-[--color-text-muted] uppercase">
                    {OUTPUT_TYPE_LABELS[o.outputType]}
                  </span>
                  {o.outputType !== 'tams' && o.status && <StatusBadge status={o.status} detail={outputErrorText.get(o.id)} />}
                  {viewer && <InlineCopyButton label="Viewer address" value={viewer} />}
                </div>
                {o.outputType === 'recording' && (
                  <span className="text-xs text-[--color-text-muted] font-mono truncate block">
                    Storage: {storageLoaded ? recordingStorageLabel(o.connectionId, storageConnections) : (storageSelection(o.connectionId) || 'Default')}
                  </span>
                )}
                {o.outputType === 'tams' && (
                  <span className="text-xs text-[--color-text-muted] font-mono truncate block">
                    Storage: {storageLoaded ? tamsStorageLabel(o.connectionId, storageConnections) : (o.connectionId ?? '(none)')}
                    {tamsSettingsSummary(o) ? ` · ${tamsSettingsSummary(o)}` : ''}
                  </span>
                )}
                {o.rtmp && (
                  <span className="text-xs text-[--color-text-muted] font-mono truncate block">
                    {RTMP_PLATFORM_LABELS[o.rtmp.platform]} · {o.rtmp.ingestUrl} · {o.rtmp.streamKeySet ? 'key set' : 'no key'}
                  </span>
                )}
                {o.url && (
                  <span className="text-xs text-[--color-text-muted] font-mono truncate block">
                    {srtRowLabel(o.url, o.connect, info?.stromHost, 'viewers dial', offer.relays)}
                  </span>
                )}
                {o.url && <SrtWarning text={srtConnectWarningText(o.connect)} />}
                {problem && (
                  <div role="alert" className="mt-1.5 px-2 py-1.5 rounded border border-amber-500/40 bg-amber-500/10 text-xs text-amber-300 whitespace-pre-line">
                    <span className="font-semibold">Problem: </span>{problem}
                  </div>
                )}
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={(e) => { e.stopPropagation(); if (!editLocked) openEdit(o) }}
                disabled={editLocked}
                className="text-white hover:text-orange-500 disabled:opacity-30 disabled:cursor-not-allowed"
                title={editLocked ? 'Cannot edit output in an active production' : inActiveProd ? `Edit output (${TAMS_NEXT_ACTIVATION.toLowerCase()})` : 'Edit output'}
              >
                Edit
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={(e) => { e.stopPropagation(); setDeleteError(null); setDeleteTargetId(o.id) }}
                disabled={inActiveProd}
                className="text-white hover:text-red-400 disabled:opacity-30 disabled:cursor-not-allowed"
                title={inActiveProd ? 'Output is in an active production' : 'Delete output'}
              >
                Delete
              </Button>
            </div>
          )
        })}
        {outputs.length === 0 && !isLoading && (
          <p className="text-sm text-[--color-text-muted] py-4 text-center">
            No outputs yet. Add one to send program video to an external destination.
          </p>
        )}
      </div>

      {/* Delete confirmation */}
      {deleteTarget && (
        <Modal open title="Delete Output" onClose={() => { setDeleteTargetId(null); setDeleteError(null) }} className="max-w-sm">
          <div className="flex flex-col gap-4">
            <p className="text-sm text-[--color-text-primary]">
              Delete <span className="font-semibold">{deleteTarget.name}</span>? This cannot be undone.
            </p>
            {deleteError && <p className="text-xs text-red-400">{deleteError}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => { setDeleteTargetId(null); setDeleteError(null) }}>Cancel</Button>
              <Button variant="danger" onClick={() => void handleDelete(deleteTarget.id)}>Delete</Button>
            </div>
          </div>
        </Modal>
      )}

      <NewOutputDialog open={addOpen} onClose={() => setAddOpen(false)} onOpenStorage={onOpenStorage} />

      {/* Edit modal */}
      {editTarget && (
        <Modal open title="Edit Output" onClose={closeEdit}>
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
            {editTarget.outputType === 'tams' ? (
              <>
                <TamsOutputFields
                  form={editTarget.tams}
                  onChange={(next) => { setEditTarget({ ...editTarget, tams: { ...editTarget.tams, ...next } }); setEditError(null) }}
                  storage={tamsStorage}
                  defaults={tamsDefaults}
                  onOpenStorage={onOpenStorage ? () => { closeEdit(); onOpenStorage() } : undefined}
                />
                {activeOutputIds.has(editTarget.id) && (
                  <p role="note" className="text-xs text-amber-300">A production using this output is live. {TAMS_NEXT_ACTIVATION}.</p>
                )}
              </>
            ) : editTarget.outputType === 'recording' ? (
              <RecordingStorageField
                value={editTarget.storage}
                current={storageSelection(editTarget.connectionId)}
                onChange={(storage) => { setEditTarget({ ...editTarget, storage }); setEditError(null) }}
                onOpenStorage={onOpenStorage ? () => { closeEdit(); onOpenStorage() } : undefined}
              />
            ) : editTarget.outputType === 'rtmp' ? (
              <RtmpFields
                platform={editTarget.platform}
                onPlatform={(platform) => setEditTarget({ ...editTarget, platform })}
                customUrl={editTarget.ingestUrl}
                onCustomUrl={(ingestUrl) => setEditTarget({ ...editTarget, ingestUrl })}
                streamKey={editTarget.streamKey}
                onStreamKey={(streamKey) => setEditTarget({ ...editTarget, streamKey })}
                keyStored={editTarget.keyStored}
                clearKey={editTarget.clearKey}
                onClearKey={(clearKey) => setEditTarget({ ...editTarget, clearKey })}
                resolvedIngestUrl={editTarget.platform !== 'custom' ? editTarget.ingestUrl : undefined}
              />
            ) : (
              <>
                <DirectionToggle
                  value={editTarget.direction}
                  onChange={(direction) => { setEditTarget({ ...editTarget, direction }); setEditUrlError(null) }}
                  listenerLabel={LISTENER_LABEL}
                  callerLabel={CALLER_LABEL}
                  relayLabel={offer.relays.length > 0 || editTarget.storedDirection === 'relay' ? RELAY_LABEL : undefined}
                  // The stored direction stays selectable; Strom only decides new choices.
                  listenerDisabled={!offer.listener && editTarget.storedDirection !== 'listener'}
                  note={offer.note}
                />
                {editTarget.direction === editTarget.storedDirection && (
                  <SrtWarning text={srtConnectWarningText(editTarget.connect)} />
                )}
                {editTarget.direction === 'listener' ? (
                  <>
                    <ListenerFields
                      mode={portMode}
                      manualPort={editTarget.manualPort}
                      onManualPort={(manualPort) => setEditTarget({ ...editTarget, manualPort })}
                      passphrase={editTarget.passphrase}
                      onPassphrase={(passphrase) => { setEditTarget({ ...editTarget, passphrase }); setEditUrlError(null) }}
                      keepPort={editTarget.storedDirection === 'listener' ? editTarget.port : null}
                      // "Leave blank to keep" only holds when the stored URL is a
                      // listener too: switching from relay builds a new URL.
                      hasPassphrase={editTarget.storedDirection === 'listener' && editTarget.storedPassphrase}
                      passphraseError={editUrlError}
                      removePassphrase={editTarget.removePassphrase}
                      onRemovePassphrase={(removePassphrase) => setEditTarget({ ...editTarget, removePassphrase })}
                    />
                    {editTarget.port && editTarget.storedDirection === 'listener' && (
                      <p className="text-xs text-[--color-text-muted] font-mono break-all">
                        {srtRowLabel(editTarget.stored, editTarget.connect, info?.stromHost, 'Viewers dial')}
                      </p>
                    )}
                  </>
                ) : editTarget.direction === 'relay' ? (
                  <RelayFields
                    who="Viewers"
                    passphrase={editTarget.passphrase}
                    onPassphrase={(passphrase) => { setEditTarget({ ...editTarget, passphrase }); setEditUrlError(null) }}
                    hasPassphrase={editTarget.storedDirection === 'relay' && editTarget.storedPassphrase}
                    stored={editTarget.storedDirection === 'relay'}
                    removePassphrase={editTarget.removePassphrase}
                    onRemovePassphrase={(removePassphrase) => setEditTarget({ ...editTarget, removePassphrase })}
                    dialIn={dialInAddress(editTarget.stored, editTarget.connect)}
                    dialInMissing={dialInUnknownReason(editTarget.connect, offer.relays)}
                    passphraseError={editUrlError}
                    relays={offer.relays}
                    showPicker={offer.relayPicker || (!!editTarget.storedRelay && editTarget.storedRelay !== DEFAULT_RELAY)}
                    relay={chosenRelay(editTarget.relay, offer.relays, editTarget.storedRelay)}
                    onRelay={(relay) => { setEditTarget({ ...editTarget, relay }); setEditUrlError(null) }}
                    storedRelay={editTarget.storedRelay}
                  />
                ) : (
                  <div>
                    <label className={labelCls}>Destination address</label>
                    <input
                      type="text"
                      value={editTarget.url}
                      placeholder="srt://cdn.example.com:9000?mode=caller"
                      onChange={(e) => { setEditTarget({ ...editTarget, url: e.target.value }); setEditUrlError(null) }}
                      className={inputCls}
                    />
                    {passphraseOf(editTarget.url) !== null && (
                      <RemovePassphraseButton
                        onClick={() => { setEditTarget({ ...editTarget, url: stripPassphrase(editTarget.url) }); setEditUrlError(null) }}
                      />
                    )}
                    {editUrlError && <p className="text-xs text-red-400 mt-1">{editUrlError}</p>}
                  </div>
                )}
                {editPassphrasePending && (
                  <RunWithoutPassphrase
                    checked={editTarget.runWithoutPassphrase}
                    onChange={(runWithoutPassphrase) => { setEditTarget({ ...editTarget, runWithoutPassphrase }); setEditUrlError(null) }}
                  />
                )}
              </>
            )}
            {editError && <p className="text-xs text-red-400" role="alert">{editError}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={closeEdit}>Cancel</Button>
              <Button variant="active" onClick={() => void handleEdit()} disabled={!editReady}>
                Save
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
