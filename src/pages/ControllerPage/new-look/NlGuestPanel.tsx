import { NlButton, NlPanel, NlSelectField, NlStatus, NlTextField, type NlState } from '@/components/new-look'
import { guestHealthProblem } from '@/lib/guest-health'
import type { GuestState } from '@/lib/api'
import type { GuestTalkbackView, TalkbackManager } from '@/lib/talkback-manager'
import type { Production } from '@/store/productions.store'
import type { OutboundMessage } from '@/hooks/useControllerWs'
import { TTL_OPTIONS, expiryLabel, guestName, useGuestPanel, type GuestSlotView } from '../GuestPanel'
import { holdToTalkHandlers, useTalkbackDevices } from '../GuestTalkback'
import { CopyButton, HideButton, PopOutButton } from './panel-parts'
import { NEW_LOOK_PANEL_HELP } from '../panelHelp'

/**
 * New-look Guests panel (OL-113, #316), shown with `?look=new`. Same state and
 * commands as Classic's GuestPanel (`useGuestPanel`): slot state, invite with
 * label and lifetime, copy and revoke the link, remove a guest, return sound,
 * talkback (held or latched), listen, and the microphone and speaker choice.
 * A guest whose picture or sound has stopped gets a warning block, never only
 * a colour. Slots stack in a narrow panel and sit in columns when it is wide.
 */

const STATE_MARK: Record<GuestState, { state: NlState; label: string }> = {
  invited: { state: 'off', label: 'Invited' },
  joined: { state: 'on', label: 'Joined' },
  previewing: { state: 'next', label: 'Preview' },
  'on-air': { state: 'onAir', label: 'On air' },
  left: { state: 'off', label: 'Left' },
  error: { state: 'warning', label: 'Error' },
}

function NlTalkbackDevices() {
  const { micDeviceId, setMicDeviceId, mics, outputDeviceId, setOutputDeviceId, outputs, showOutput } = useTalkbackDevices()
  return (
    <div className="grid grid-cols-1 @[420px]:grid-cols-2 gap-2">
      <NlSelectField label="Talkback microphone" value={micDeviceId ?? ''} onChange={(e) => setMicDeviceId(e.target.value || null)}>
        <option value="">System default</option>
        {mics.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</option>)}
      </NlSelectField>
      {showOutput && (
        <NlSelectField label="Talkback speaker" aria-label="Talkback output device" value={outputDeviceId ?? ''} onChange={(e) => setOutputDeviceId(e.target.value || null)}>
          <option value="">System default</option>
          {outputs.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Output ${i + 1}`}</option>)}
        </NlSelectField>
      )}
    </div>
  )
}

function NlTalkback({ name, guestId, intercomLine, view, manager, disabled }: {
  name: string
  guestId: string
  intercomLine: string
  view: GuestTalkbackView | undefined
  manager: TalkbackManager
  disabled: boolean
}) {
  if (!view) {
    const title = disabled
      ? `Talkback line available (${intercomLine}). Activate the production to talk to ${name}.`
      : `Open talkback to ${name} (line ${intercomLine})`
    return (
      <div className="flex flex-wrap gap-1">
        <NlButton size="sm" disabled={disabled} aria-pressed={false} title={title} aria-label={title} onClick={() => { void manager.open(guestId) }}>
          Open talkback
        </NlButton>
      </div>
    )
  }

  if (view.status === 'unavailable') {
    return (
      <div className="flex flex-wrap items-center gap-1">
        <span role="status" title={view.error} className="text-xs font-semibold text-[var(--nl-warning)] flex-1 min-w-0">Talkback unavailable</span>
        <NlButton size="sm" onClick={() => { void manager.open(guestId) }} aria-label={`Retry talkback to ${name}`}>Retry</NlButton>
        <NlButton size="sm" variant="ghost" onClick={() => { void manager.close(guestId) }} aria-label={`Dismiss talkback error for ${name}`}>Dismiss</NlButton>
      </div>
    )
  }

  const connecting = view.status === 'connecting'
  return (
    <div role="group" aria-label={`Talkback to ${name}`} className="flex flex-wrap items-center gap-1">
      <NlButton
        size="sm"
        variant={view.talking ? 'primary' : 'default'}
        disabled={connecting}
        {...holdToTalkHandlers(manager, guestId)}
        aria-pressed={view.talking}
        aria-label={`Talk to ${name} (hold)`}
        title={connecting ? 'Connecting talkback…' : `Hold to talk to ${name}`}
        className="select-none touch-none"
      >
        {connecting ? 'Connecting…' : view.talking ? 'Talking' : 'Talk'}
      </NlButton>
      <NlButton
        size="sm"
        disabled={connecting}
        selected={view.latched}
        onClick={() => manager.toggleLatch(guestId)}
        aria-label={`Latch talk to ${name}`}
        title={view.latched ? 'Unlatch talk' : 'Latch talk on (only one guest at a time)'}
      >
        Latch
      </NlButton>
      <NlButton
        size="sm"
        selected={view.listening}
        onClick={() => manager.setListening(guestId, !view.listening)}
        aria-label={`Listen to ${name}`}
        title={view.listening ? 'Mute this guest’s talkback line' : 'Listen to this guest’s talkback line'}
      >
        {view.listening ? 'Listening' : 'Listen'}
      </NlButton>
      <NlButton size="sm" variant="ghost" onClick={() => { void manager.close(guestId) }} aria-label={`Close talkback to ${name}`}>
        Close talkback
      </NlButton>
    </div>
  )
}

type Panel = ReturnType<typeof useGuestPanel>

function NlGuestSlot({ view, panel }: { view: GuestSlotView; panel: Panel }) {
  const { slot, number, invite, guest, mode, onAir, onPvw, onAirOrPvw, returnOnly, sourceName, failure, talkbackView, kickTitle } = view
  const name = guest ? guestName(guest, number) : `Guest ${number}`
  const mark = guest ? STATE_MARK[guest.state] : null
  const formOpen = !guest && panel.openInviteSlot === slot.mixerInput

  return (
    <div
      role="group"
      aria-label={`Slot ${number}`}
      className="flex flex-col gap-2 min-w-0 rounded-[var(--nl-radius-control)] bg-[var(--nl-button)]/40 p-2"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
        <span className="text-xs text-[var(--nl-text-muted)] shrink-0">Slot {number}</span>
        <span className="text-[13px] font-semibold truncate flex-1 min-w-0" title={guest ? name : undefined}>
          {guest ? name : 'Free'}
        </span>
        {/* On air / preview first: red for on air, green for preview, always with text. */}
        {mark && (onAir ? <NlStatus state="onAir" /> : onPvw ? <NlStatus state="next" label="Preview" /> : <NlStatus state={mark.state} label={mark.label} />)}
      </div>

      {returnOnly && (
        <p className="m-0 text-xs text-[var(--nl-text-muted)]" title={guest ? 'Guest is listening to the return; picture and voice come from the encoder' : 'Return only: the invite plays the return, the encoder carries picture and voice'}>
          {guest ? 'Listening to the return' : 'Return only'}{sourceName ? ` · Feed: ${sourceName}` : ''}
        </p>
      )}

      {/* Strom reports this slot's input stopped (no picture or no sound). */}
      {failure && (
        <p
          role="alert"
          title={failure.detail}
          className="m-0 rounded-[var(--nl-radius-control)] bg-[var(--nl-warning)] text-[var(--nl-warning-ink)] px-2 py-1 text-xs font-semibold"
        >
          Warning: Guest {number}: {guestHealthProblem(failure)}
        </p>
      )}

      {guest && !returnOnly && guest.muted && (
        <p className="m-0 text-xs font-semibold text-[var(--nl-warning)]">
          {onAirOrPvw ? 'Microphone muted by the guest, and the guest is on air or in preview' : 'Microphone muted by the guest'}
        </p>
      )}

      {guest?.intercomLine && (
        <NlTalkback
          name={name}
          guestId={guest.guestId}
          intercomLine={guest.intercomLine}
          view={talkbackView}
          manager={panel.talkbackManager}
          disabled={!panel.productionActive}
        />
      )}

      {guest && (
        <div role="group" aria-label={`Return sound for ${name}`} className="flex flex-wrap items-center gap-1">
          <span className="text-xs text-[var(--nl-text-muted)] mr-1">Return</span>
          <NlButton size="sm" selected={mode === 'program'} title="Full program mix (guest hears everything)" onClick={() => panel.handleReturnMode(guest.mixerInput, 'program')}>
            Program
          </NlButton>
          <NlButton size="sm" selected={mode === 'program-minus'} title="Mix-minus (program without the guest’s own channel)" onClick={() => panel.handleReturnMode(guest.mixerInput, 'program-minus')}>
            Mix-minus
          </NlButton>
        </div>
      )}

      {guest && (
        <div className="flex flex-wrap gap-1">
          <NlButton size="sm" variant="ghost" title={kickTitle} aria-label={`${kickTitle} (${name})`} onClick={() => { void panel.handleKick(guest.guestId) }}>
            Remove guest
          </NlButton>
        </div>
      )}

      {!guest && !formOpen && (
        <div className="flex flex-wrap items-center gap-1">
          {invite && !panel.openInviteSlot && (
            <div className="flex flex-col min-w-0 flex-1">
              <span className="text-xs font-semibold truncate">{invite.label?.trim() || 'Guest'}</span>
              <span className="text-[11px] text-[var(--nl-text-muted)]">Invite {expiryLabel(invite.expiresAt)}</span>
            </div>
          )}
          {invite && !panel.openInviteSlot && invite.joinUrl && (
            <CopyButton label="Copy link" value={invite.joinUrl} ariaLabel={`Copy the invite link for slot ${number}`} />
          )}
          {invite && !panel.openInviteSlot && (
            <NlButton size="sm" variant="ghost" aria-label={`Revoke the invite for slot ${number}`} onClick={() => { void panel.handleRevoke(invite.id) }}>
              Revoke
            </NlButton>
          )}
          <NlButton
            size="sm"
            variant={invite ? 'default' : 'primary'}
            disabled={panel.disabledReason !== null}
            aria-label={`${invite ? 'New invite' : 'Invite'} for slot ${number}`}
            onClick={() => panel.openInvite(slot.mixerInput)}
          >
            {invite ? 'New invite' : 'Invite'}
          </NlButton>
        </div>
      )}

      {formOpen && (
        <form
          className="flex flex-col gap-2"
          aria-label={`Invite a guest to slot ${number}`}
          onSubmit={(e) => { e.preventDefault(); void panel.handleCreateForSlot(slot.mixerInput) }}
        >
          <NlTextField label="Guest label" placeholder="Optional" value={panel.label} onChange={(e) => panel.setLabel(e.target.value)} />
          <NlSelectField label="Invite lifetime" value={panel.ttlS} onChange={(e) => panel.setTtlS(parseInt(e.target.value, 10))}>
            {TTL_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </NlSelectField>
          <div className="flex flex-wrap gap-1">
            <NlButton type="submit" size="sm" variant="primary" disabled={panel.creating}>{panel.creating ? 'Creating…' : 'Create invite'}</NlButton>
            <NlButton size="sm" variant="ghost" onClick={() => panel.setOpenInviteSlot(null)}>Cancel</NlButton>
          </div>
        </form>
      )}
    </div>
  )
}

interface NlGuestPanelProps {
  production: Production
  send: (msg: OutboundMessage) => void
  onHide: () => void
  /** Open the panel in its own window (OL-114, #317). */
  onPopOut?: () => void
}

export function NlGuestPanel({ production, send, onHide, onPopOut }: NlGuestPanelProps) {
  const panel = useGuestPanel(production, send)
  const { disabledReason, actionError, anyTalkbackLine, productionActive, slots } = panel

  return (
    <NlPanel title="Guests" help={NEW_LOOK_PANEL_HELP.guests} className="flex-1 @container" actions={<>{onPopOut && <PopOutButton panelName="Guests" onPopOut={onPopOut} />}<HideButton panelName="Guests" onHide={onHide} /></>}>
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2">
        {disabledReason && (
          <p role="status" className="m-0 rounded-[var(--nl-radius-control)] bg-[var(--nl-warning)] text-[var(--nl-warning-ink)] px-2 py-1 text-xs font-semibold">
            {disabledReason}
          </p>
        )}
        {actionError && <p role="alert" className="m-0 text-xs text-[var(--nl-warning)] break-words">{actionError}</p>}
        {anyTalkbackLine && productionActive && <NlTalkbackDevices />}
        {slots.length === 0 ? (
          !disabledReason && (
            <p className="m-0 text-xs text-[var(--nl-text-muted)]">
              No guest slots on this production. Add guest slots in Production Options (Sources · Graphics · Guest Slots).
            </p>
          )
        ) : (
          <div className="grid grid-cols-1 @[520px]:grid-cols-2 @[900px]:grid-cols-3 gap-2">
            {slots.map((view) => <NlGuestSlot key={view.slot.mixerInput} view={view} panel={panel} />)}
          </div>
        )}
      </div>
    </NlPanel>
  )
}
