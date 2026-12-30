import { useEffect, useState } from 'react'
import { sourcesApi, type AudioStreamsResponse } from '@/lib/api'
import { AUDIO_STREAMS_LOCKED_NOTE, audioStreamLabel, effectiveAudioTracks, type StoredAudioTracks } from '@/lib/audio-tracks'
import { Modal } from '@/components/ui/Modal'
import { LookButton } from '@/components/look/LookButton'
import { NlWarning, nlDialog } from '@/components/new-look/nlDialogParts'
import { cn } from '@/lib/cn'
import { useLook } from '@/store/look.store'

type Discovery = AudioStreamsResponse | 'error' | null

function unavailableText(reason: string | undefined): string {
  if (reason === 'no-live-flow') {
    return 'The stream list is not available yet: the source has no live flow. It appears once the production is active and the source has signal.'
  }
  if (reason === 'strom-probe-unsupported') {
    return 'This server cannot list audio streams.'
  }
  return 'Audio stream discovery is not available.'
}

/**
 * Read-only list of the audio streams a live MPEG-TS/SRT source carries
 * (studio#290, OL-95). The backend can only list them while the source is in an
 * active production, and Edit Source is locked then, so this view opens from the
 * source row. It never changes the track selection.
 */
export function AudioStreamsModal({ source, onClose }: {
  source: StoredAudioTracks & { id: string; name: string }
  onClose: () => void
}) {
  const [discovery, setDiscovery] = useState<Discovery>(null)
  const sourceId = source.id

  useEffect(() => {
    setDiscovery(null)
    let cancelled = false
    sourcesApi.audioStreams(sourceId).then(
      (res) => { if (!cancelled) setDiscovery(res) },
      () => { if (!cancelled) setDiscovery('error') },
    )
    return () => { cancelled = true }
  }, [sourceId])

  const used = effectiveAudioTracks(source)
  // New look (OL-137 part 4, #406): same list and texts, the new look's
  // colours, and the warning colour instead of red. Classic is unchanged.
  const isNewLook = useLook() === 'new'
  const muted = isNewLook ? nlDialog.muted : 'text-xs text-[--color-text-muted]'

  return (
    <Modal
      open
      title={`Audio streams: ${source.name}`}
      onClose={onClose}
      className="max-w-md"
      footer={
        <div className="flex justify-end">
          <LookButton classic="ghost" onClick={onClose}>Done</LookButton>
        </div>
      }
    >
      <div className={isNewLook ? cn('flex flex-col gap-3', nlDialog.body) : 'flex flex-col gap-3 text-sm text-[--color-text-primary]'}>
        {discovery === null ? (
          <p className={muted}>Discovering audio streams…</p>
        ) : discovery === 'error' ? (
          isNewLook
            ? <NlWarning role="alert">Could not list the audio streams. Try again shortly.</NlWarning>
            : <p role="alert" className="text-xs text-red-400">Could not list the audio streams. Try again shortly.</p>
        ) : discovery.discovery === 'unavailable' ? (
          <p className={muted}>{unavailableText(discovery.reason)}</p>
        ) : (
          <>
            <p>
              This source carries {discovery.streams.length} audio stream{discovery.streams.length === 1 ? '' : 's'}.
            </p>
            {discovery.streams.length > 0 && (
              <ul aria-label="Audio streams" className={isNewLook ? 'm-0 p-0 list-none flex flex-col gap-1' : 'flex flex-col gap-1'}>
                {discovery.streams.map((st) => {
                  const track = used.indexOf(st.index)
                  return (
                    <li
                      key={st.index}
                      className={isNewLook
                        ? 'nl-mono flex items-center justify-between gap-2 rounded-[var(--nl-radius-control)] bg-[var(--nl-panel)] px-2 py-1.5 text-xs'
                        : 'flex items-center justify-between gap-2 rounded border border-[--color-border] bg-[--color-surface-3] px-2 py-1.5 font-mono text-xs'}
                    >
                      <span>{audioStreamLabel(st)}</span>
                      {track >= 0 && (
                        <span className={isNewLook ? 'text-[var(--nl-accent-text)]' : 'text-[--color-accent]'}>
                          {used.length > 1 ? `in use as track ${track + 1}` : 'in use'}
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
        <p className={muted}>{AUDIO_STREAMS_LOCKED_NOTE}</p>
      </div>
    </Modal>
  )
}
