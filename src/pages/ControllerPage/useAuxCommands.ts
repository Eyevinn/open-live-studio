import { useCallback, useEffect, useRef } from 'react'
import { useAudioStore } from '@/store/audio.store'
import type { OutboundMessage } from '@/hooks/useControllerWs'
import { faderToVolume, snapFaderPos } from '@/lib/audio-fader'

/**
 * AUX commands — a channel's send to one AUX, and the AUX's own master —
 * shared by Classic's AUX tabs and the new-look AUX tabs (OL-111b, #338), so
 * both looks send exactly the same messages and make the same optimistic store
 * updates. Taken out of Classic's `AuxChannelStrip` and `AuxMasterStrip`
 * without changes.
 */

type SendFn = (msg: OutboundMessage) => void

export interface AuxSendCommands {
  /** Send level, linear 0–10 (kept while the send is off). */
  level: number
  /** The send is routed to the AUX. */
  enabled: boolean
  /** Raw slider position 0..1: sets the level now, sends AUX_SEND_SET 80 ms after the last move. */
  changeFader: (faderPos: number) => void
  /** Routes or silences the send without losing the level. */
  clickOn: () => void
}

export function useAuxSendCommands({ elementId, auxBus, send }: { elementId: string; auxBus: number; send: SendFn }): AuxSendCommands {
  const level         = useAudioStore((s) => s.auxSend[elementId]?.[auxBus] ?? 0)
  const enabled       = useAudioStore((s) => s.auxSendEnabled[elementId]?.[auxBus] ?? false)
  const pre           = useAudioStore((s) => s.auxSendPre[elementId]?.[auxBus] ?? true)
  const setAuxSend    = useAudioStore((s) => s.setAuxSend)
  const setAuxEnabled = useAudioStore((s) => s.setAuxSendEnabled)

  const throttleRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const enabledRef  = useRef(enabled)
  const preRef      = useRef(pre)
  useEffect(() => { enabledRef.current = enabled }, [enabled])
  useEffect(() => { preRef.current = pre }, [pre])

  const changeFader = useCallback((faderPos: number) => {
    const newLevel = faderToVolume(snapFaderPos(faderPos))
    setAuxSend(elementId, auxBus, newLevel)
    if (throttleRef.current !== null) clearTimeout(throttleRef.current)
    throttleRef.current = setTimeout(() => {
      throttleRef.current = null
      send({ type: 'AUX_SEND_SET', elementId, auxBus, level: newLevel, enabled: enabledRef.current, pre: preRef.current })
    }, 80)
  }, [elementId, auxBus, send, setAuxSend])

  const clickOn = useCallback(() => {
    const next = !enabled
    setAuxEnabled(elementId, auxBus, next)
    send({ type: 'AUX_SEND_SET', elementId, auxBus, level, enabled: next, pre })
  }, [enabled, pre, level, elementId, auxBus, send, setAuxEnabled])

  return { level, enabled, changeFader, clickOn }
}

export interface AuxMasterCommands {
  /** AUX master fader, linear 0–10 (1 = 0 dB). */
  level: number
  muted: boolean
  /** Raw slider position 0..1: sets the level now, sends AUX_MASTER_SET 80 ms after the last move. */
  changeFader: (faderPos: number) => void
  /** Mutes or unmutes the whole AUX without losing the level. */
  clickOn: () => void
}

export function useAuxMasterCommands({ auxBus, send }: { auxBus: number; send: SendFn }): AuxMasterCommands {
  const level          = useAudioStore((s) => s.auxMasterLevel[auxBus] ?? 1.0)
  const muted          = useAudioStore((s) => s.auxMasterMuted[auxBus] ?? false)
  const setMasterLevel = useAudioStore((s) => s.setAuxMasterLevel)
  const setMasterMuted = useAudioStore((s) => s.setAuxMasterMuted)

  const throttleRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mutedRef    = useRef(muted)
  useEffect(() => { mutedRef.current = muted }, [muted])

  const changeFader = useCallback((faderPos: number) => {
    const volume = faderToVolume(snapFaderPos(faderPos))
    setMasterLevel(auxBus, volume)
    if (throttleRef.current !== null) clearTimeout(throttleRef.current)
    throttleRef.current = setTimeout(() => {
      throttleRef.current = null
      send({ type: 'AUX_MASTER_SET', auxBus, volume, muted: mutedRef.current })
    }, 80)
  }, [auxBus, send, setMasterLevel])

  const clickOn = useCallback(() => {
    const next = !muted
    setMasterMuted(auxBus, next)
    send({ type: 'AUX_MASTER_SET', auxBus, volume: level, muted: next })
  }, [muted, level, auxBus, send, setMasterMuted])

  return { level, muted, changeFader, clickOn }
}
