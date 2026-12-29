import { useCallback, useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { NlButton, NlPanel } from '@/components/new-look'
import { listenAudio, listenVideoMuted, type ListenChoice } from '@/lib/listen'
import { useViewerStore } from '@/store/viewer.store'
import { useProductionStore } from '@/store/production.store'
import { ProgramPreview, type ProgramPreviewHandle } from '../ProgramPreview'
import { PgmPreview, type PgmPreviewHandle } from '../PgmPreview'
import { ListenTo } from './ListenTo'
import { LabelsControl } from './LabelsControl'
import { MonitorStatus } from './MonitorStatus'
import { NEW_LOOK_PANEL_HELP } from '../panelHelp'

/**
 * New-look multiviewer and PGM panels (OL-110, #313), shown with `?look=new`
 * through `ByLook`. They reuse Classic's preview components for the WHEP
 * connection and audio routing, so both looks connect and play sound the same
 * way. Only the controls around the picture are new:
 *
 * - "Listen to" (Off by default) picks the sound and turns it on in one step.
 *   It only changes audio playback — the WHEP connection is keyed on the
 *   stream URL alone, so choosing sound never reconnects the picture.
 * - "Labels" (multiviewer only) replaces the OVL slider of Classic's controller.
 * - Full screen, pop out and hide work as in Classic.
 * - When the picture is lost the panel says so (MonitorStatus).
 */

export interface MonitorChannel { label: string; url: string }

interface CommonPanelProps {
  /** Attached to the element that goes full screen (the page's fullscreen ref). */
  panelRef?: Ref<HTMLDivElement>
  /** The production's outputs with a picture (PGM first). A picker shows when there is more than one. */
  channels: MonitorChannel[]
  selectedUrl: string | undefined
  onSelectUrl: (url: string) => void
  isFullscreen: boolean
  onFullscreen: () => void
  onPopOut?: () => void
  onHide: () => void
}

function OutputPicker({ channels, activeUrl, onSelectUrl, panelName }: { channels: MonitorChannel[]; activeUrl: string | undefined; onSelectUrl: (url: string) => void; panelName: string }) {
  return (
    <div role="group" aria-label={`Picture shown in the ${panelName}`} className="flex items-center gap-1">
      {channels.map((ch) => (
        <NlButton key={ch.url} size="sm" selected={ch.url === activeUrl} onClick={() => onSelectUrl(ch.url)}>
          {ch.label}
        </NlButton>
      ))}
    </div>
  )
}

function PanelActions({ panelName, isFullscreen, onFullscreen, onPopOut, onHide, children }: Pick<CommonPanelProps, 'isFullscreen' | 'onFullscreen' | 'onPopOut' | 'onHide'> & { panelName: string; children: ReactNode }) {
  return (
    <>
      {children}
      <NlButton size="sm" variant="ghost" onClick={onFullscreen} aria-label={isFullscreen ? `Exit full screen, ${panelName}` : `Full screen, ${panelName}`}>
        {isFullscreen ? 'Exit full screen' : 'Full screen'}
      </NlButton>
      {onPopOut && (
        <NlButton size="sm" variant="ghost" onClick={onPopOut} aria-label={`Pop out the ${panelName}`}>Pop out</NlButton>
      )}
      <NlButton size="sm" variant="ghost" onClick={onHide} aria-label={`Hide the ${panelName}`}>Hide</NlButton>
    </>
  )
}

const frameClasses = 'border-0 rounded-[var(--nl-radius-control)] overflow-hidden'

function panelShell(panelRef: Ref<HTMLDivElement> | undefined, panel: ReactNode) {
  return (
    // nl-surface gives the full-screen view the new-look page colour and type.
    <div ref={panelRef} className="nl-surface flex-1 min-w-0 min-h-0 flex flex-col rounded-[var(--nl-radius-panel)]">
      {panel}
    </div>
  )
}

interface NlMultiviewerPanelProps extends CommonPanelProps {
  /** The production's multiviewer stream, shown until another output is picked. */
  multiviewerUrl: string | undefined
  /** Sends SET_OVL (label visibility, 0..1) — the same command as Classic's OVL slider. */
  onSetOvl: (alpha: number) => void
}

/** Same trailing delay as Classic's OVL slider (TransitionPanel), so a drag does not flood the WebSocket. */
const OVL_SEND_DELAY_MS = 150

export function NlMultiviewerPanel({ panelRef, multiviewerUrl, channels, selectedUrl, onSelectUrl, isFullscreen, onFullscreen, onPopOut, onHide, onSetOvl }: NlMultiviewerPanelProps) {
  const previewRef = useRef<ProgramPreviewHandle>(null)
  const trackCount = useViewerStore((s) => s.audioTrackCount)
  const [listen, setListen] = useState<ListenChoice>('off')
  const { audioOn, audioTrack } = listenAudio(listen)
  const activeUrl = selectedUrl ?? multiviewerUrl
  const hasSource = activeUrl !== undefined

  // Label visibility lives in the shared store: OVL_STATE from Companion or
  // another window updates it, and Classic's OVL slider reads the same value.
  const labels = useProductionStore((s) => s.tBarPosition)
  const setLabels = useProductionStore((s) => s.setTBarPosition)
  const ovlTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const handleLabels = useCallback((value: number) => {
    setLabels(value)
    if (ovlTimerRef.current) clearTimeout(ovlTimerRef.current)
    ovlTimerRef.current = setTimeout(() => onSetOvl(value), OVL_SEND_DELAY_MS)
  }, [setLabels, onSetOvl])
  useEffect(() => () => { if (ovlTimerRef.current) clearTimeout(ovlTimerRef.current) }, [])
  // As in Classic, the picker shows when the production has more than one
  // output with a picture. "Multiviewer" leads it so the grid can be chosen back.
  const pickerChannels = channels.length > 1
    ? [...(multiviewerUrl ? [{ label: 'Multiviewer', url: multiviewerUrl }] : []), ...channels]
    : []

  const handleListen = (choice: ListenChoice) => {
    setListen(choice)
    // Inside the user gesture: browsers reject unmuting from an effect.
    previewRef.current?.setVideoMuted(listenVideoMuted(choice, trackCount))
  }

  // The track count is 0 until the stream connects, so a choice made before then
  // unmutes the element for what looks like a single-track stream. When more
  // than one track arrives, the preview plays the chosen one through an
  // AudioContext, so mute the element again or every track plays at once.
  // (PgmPreview drives its element's mute from the track count itself.)
  // Muting is allowed outside a user gesture; unmuting is not, so only mute here.
  useEffect(() => {
    if (listenVideoMuted(listen, trackCount)) previewRef.current?.setVideoMuted(true)
  }, [listen, trackCount])

  return panelShell(panelRef,
    <NlPanel
      title="Multiviewer"
      help={NEW_LOOK_PANEL_HELP.multiviewer}
      className="flex-1"
      actions={
        <PanelActions panelName="multiviewer" isFullscreen={isFullscreen} onFullscreen={onFullscreen} onPopOut={onPopOut} onHide={onHide}>
          {pickerChannels.length > 0 && <OutputPicker channels={pickerChannels} activeUrl={activeUrl} onSelectUrl={onSelectUrl} panelName="multiviewer" />}
          <ListenTo value={listen} trackCount={trackCount} onChange={handleListen} panelName="multiviewer" />
          <LabelsControl value={labels} onChange={handleLabels} />
        </PanelActions>
      }
    >
      <div className="flex-1 min-h-0 flex items-center justify-center">
        <ProgramPreview
          ref={previewRef}
          audioOn={audioOn}
          onAudioOnChange={() => {}}
          audioTrack={audioTrack}
          onAudioTrackChange={() => {}}
          className={frameClasses}
          renderStatus={(s) => <MonitorStatus {...s} hasSource={hasSource} sourceKey={activeUrl} />}
        />
      </div>
    </NlPanel>,
  )
}

export function NlPgmPanel({ panelRef, channels, selectedUrl, onSelectUrl, isFullscreen, onFullscreen, onPopOut, onHide }: CommonPanelProps) {
  const previewRef = useRef<PgmPreviewHandle>(null)
  const [trackCount, setTrackCount] = useState(0)
  const [listen, setListen] = useState<ListenChoice>('off')
  const { audioOn, audioTrack } = listenAudio(listen)
  const hasSource = channels.length > 0
  const activeUrl = selectedUrl ?? channels[0]?.url

  const handleListen = (choice: ListenChoice) => {
    setListen(choice)
    previewRef.current?.setVideoMuted(listenVideoMuted(choice, trackCount))
  }

  return panelShell(panelRef,
    <NlPanel
      title="Program"
      help={NEW_LOOK_PANEL_HELP.pgm}
      className="flex-1"
      actions={
        <PanelActions panelName="program" isFullscreen={isFullscreen} onFullscreen={onFullscreen} onPopOut={onPopOut} onHide={onHide}>
          {channels.length > 1 && <OutputPicker channels={channels} activeUrl={activeUrl} onSelectUrl={onSelectUrl} panelName="program panel" />}
          <ListenTo value={listen} trackCount={trackCount} onChange={handleListen} panelName="program" />
        </PanelActions>
      }
    >
      <div className="flex-1 min-h-0 flex items-center justify-center">
        <PgmPreview
          ref={previewRef}
          channels={channels}
          selectedUrl={selectedUrl}
          onSelectUrl={onSelectUrl}
          audioOn={audioOn}
          onAudioOnChange={() => {}}
          audioTrack={audioTrack}
          onAudioTrackChange={() => {}}
          onAudioTrackCount={setTrackCount}
          className={frameClasses}
          renderStatus={(s) => <MonitorStatus {...s} hasSource={hasSource} sourceKey={activeUrl} />}
        />
      </div>
    </NlPanel>,
  )
}
