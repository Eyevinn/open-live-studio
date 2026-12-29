import { useState } from 'react'
import { NlButton, NlPanel, NlSelectField, NlStatus, type NlState } from '@/components/new-look'
import { useProductionStore, type ClipPlaybackState } from '@/store/production.store'
import type { OutboundMessage } from '@/hooks/useControllerWs'
import { CLIP_ON_AIR_TITLE, STATE_META, ScrubBar, formatMs, useClipSlot, type ClipLibraryEntry } from '../ClipPanel'
import { NewClipDialog } from '../NewClipDialog'
import { HideButton, PopOutButton, TallyTag } from './panel-parts'
import { NEW_LOOK_PANEL_HELP } from '../panelHelp'

/**
 * New-look Clips panel (OL-113, #316), shown with `?look=new`. Same commands
 * as Classic's ClipPanel (`useClipSlot`): choose, cue, play, pause, stop and
 * position per slot, and add a new clip. The slots stack in a narrow panel and
 * sit in columns when the panel is wide (container queries on the panel).
 */

const STATE_MARK: Record<ClipPlaybackState, NlState> = {
  idle: 'off',
  cued: 'on',
  playing: 'on',
  paused: 'off',
  stopped: 'off',
  completed: 'off',
  error: 'warning',
}

interface NlClipSlotProps {
  mixerInput: string
  name: string
  library: ClipLibraryEntry[]
  send: (msg: OutboundMessage) => void
}

function NlClipSlot({ mixerInput, name, library, send }: NlClipSlotProps) {
  const slot = useClipSlot(mixerInput, name, library, send)
  const { clip, state, isLoaded, isPlaying, canPlay, canSeek, displayName, selectedId } = slot
  const onPgm = useProductionStore((s) => s.pgmInput === mixerInput)
  const onPvw = useProductionStore((s) => s.pvwInput === mixerInput)

  return (
    <div
      role="group"
      aria-label={`Clip slot ${displayName}`}
      className="flex flex-col gap-2 min-w-0 rounded-[var(--nl-radius-control)] bg-[var(--nl-button)]/40 p-2"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
        <span className="text-[13px] font-semibold truncate flex-1 min-w-0" title={displayName}>{displayName}</span>
        <TallyTag onAir={onPgm} preview={onPvw} />
        <NlStatus state={STATE_MARK[state]} label={STATE_META[state].label} />
      </div>

      {state === 'error' && clip?.error && (
        <p role="alert" className="m-0 text-xs text-[var(--nl-warning)] break-words">{clip.error}</p>
      )}

      <NlSelectField
        label="Clip"
        value={selectedId}
        disabled={isPlaying}
        title={isPlaying ? CLIP_ON_AIR_TITLE : 'Choose the clip to cue into this slot'}
        aria-label={`Clip for ${name}`}
        onChange={(e) => slot.pick(e.target.value)}
      >
        {selectedId === '' && <option value="">Select clip…</option>}
        {selectedId !== '' && !library.some((c) => c.id === selectedId) && (
          <option value={selectedId}>{selectedId}</option>
        )}
        {library.map((c) => (
          <option key={c.id} value={c.id}>{c.name}</option>
        ))}
      </NlSelectField>

      <div role="group" aria-label={`Playback of ${displayName}`} className="flex flex-wrap gap-1">
        <NlButton
          size="sm"
          selected={state === 'cued'}
          disabled={isPlaying || selectedId === ''}
          title={isPlaying ? CLIP_ON_AIR_TITLE : selectedId === '' ? 'Select a clip first' : 'Preload the selected clip (preview-ready, does not go to air)'}
          onClick={slot.cue}
        >
          Cue
        </NlButton>
        <NlButton size="sm" selected={isPlaying} disabled={!canPlay} title={canPlay ? 'Play the cued clip' : 'Cue the clip first'} onClick={slot.play}>
          Play
        </NlButton>
        <NlButton size="sm" disabled={!isPlaying} title="Pause playback" onClick={slot.pause}>Pause</NlButton>
        <NlButton size="sm" disabled={!isLoaded} title="Stop playback and clear the cue" onClick={slot.stop}>Stop</NlButton>
      </div>

      <div className="flex items-center gap-2 min-w-0">
        <ScrubBar
          positionMs={clip?.positionMs}
          durationMs={clip?.durationMs}
          disabled={!canSeek}
          onSeek={slot.seek}
          label={`Position of ${displayName}`}
          className="flex-1 min-w-0 h-1"
        />
        <span className="nl-mono text-[11px] tabular-nums text-[var(--nl-text-muted)] shrink-0">
          {formatMs(clip?.positionMs)} / {formatMs(clip?.durationMs)}
        </span>
      </div>
    </div>
  )
}

interface NlClipPanelProps {
  /** Clip-type sources assigned to this production, in display order. */
  clips: Array<{ mixerInput: string; name: string }>
  /** All clip-type sources in the library, offered by each slot's picker. */
  library: ClipLibraryEntry[]
  send: (msg: OutboundMessage) => void
  onHide: () => void
  /** Open the panel in its own window (OL-114, #317). */
  onPopOut?: () => void
}

export function NlClipPanel({ clips, library, send, onHide, onPopOut }: NlClipPanelProps) {
  const [newClipOpen, setNewClipOpen] = useState(false)

  return (
    <NlPanel
      title="Clips"
      help={NEW_LOOK_PANEL_HELP.clips}
      className="flex-1 @container"
      actions={
        <>
          <NlButton size="sm" variant="primary" title="Add a clip from a URL or S3 object" onClick={() => setNewClipOpen(true)}>New clip</NlButton>
          {onPopOut && <PopOutButton panelName="Clips" onPopOut={onPopOut} />}
          <HideButton panelName="Clips" onHide={onHide} />
        </>
      }
    >
      <div className="flex-1 min-h-0 overflow-y-auto">
        {clips.length === 0 ? (
          <div className="flex flex-col gap-1 py-1">
            <p className="m-0 text-[13px] font-semibold">No clip slots</p>
            <p className="m-0 text-xs text-[var(--nl-text-muted)]">
              This production has no clip slots. Assign a clip source to a slot in Setup before activating the production, then pick and cue clips here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 @[520px]:grid-cols-2 @[900px]:grid-cols-3 gap-2">
            {clips.map((clip) => (
              <NlClipSlot key={clip.mixerInput} mixerInput={clip.mixerInput} name={clip.name} library={library} send={send} />
            ))}
          </div>
        )}
      </div>
      <NewClipDialog
        open={newClipOpen}
        onClose={() => setNewClipOpen(false)}
        slots={clips}
        onCue={(mixerInput, clipId) => send({ type: 'CLIP_CUE', mixerInput, clipId })}
      />
    </NlPanel>
  )
}
