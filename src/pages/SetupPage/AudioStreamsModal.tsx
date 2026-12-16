import { useEffect, useState } from 'react'
import { sourcesApi, type AudioStreamsResponse } from '@/lib/api'
import { AUDIO_STREAMS_LOCKED_NOTE, audioStreamLabel, effectiveAudioTracks, type StoredAudioTracks } from '@/lib/audio-tracks'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'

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

  return (
    <Modal
      open
      title={`Audio streams: ${source.name}`}
      onClose={onClose}
      className="max-w-md"
      footer={
        <div className="flex justify-end">
          <Button variant="ghost" onClick={onClose}>Done</Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3 text-sm text-[--color-text-primary]">
        {discovery === null ? (
          <p className="text-xs text-[--color-text-muted]">Discovering audio streams…</p>
        ) : discovery === 'error' ? (
          <p role="alert" className="text-xs text-red-400">Could not list the audio streams. Try again shortly.</p>
        ) : discovery.discovery === 'unavailable' ? (
          <p className="text-xs text-[--color-text-muted]">{unavailableText(discovery.reason)}</p>
        ) : (
          <>
            <p>
              This source carries {discovery.streams.length} audio stream{discovery.streams.length === 1 ? '' : 's'}.
            </p>
            {discovery.streams.length > 0 && (
              <ul aria-label="Audio streams" className="flex flex-col gap-1">
                {discovery.streams.map((st) => {
                  const track = used.indexOf(st.index)
                  return (
                    <li
                      key={st.index}
                      className="flex items-center justify-between gap-2 rounded border border-[--color-border] bg-[--color-surface-3] px-2 py-1.5 font-mono text-xs"
                    >
                      <span>{audioStreamLabel(st)}</span>
                      {track >= 0 && (
                        <span className="text-[--color-accent]">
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
        <p className="text-xs text-[--color-text-muted]">{AUDIO_STREAMS_LOCKED_NOTE}</p>
      </div>
    </Modal>
  )
}
