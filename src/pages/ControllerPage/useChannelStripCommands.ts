import { useCallback, useMemo, useRef } from 'react'
import { useAudioStore } from '@/store/audio.store'
import type { OutboundMessage } from '@/hooks/useControllerWs'
import { faderToVolume, snapFaderPos } from '@/lib/audio-fader'
import { channelMode, type ChannelMode } from '@/lib/heard-in-program'

/**
 * The controller commands of one mixer channel strip — fader, On, AFV, PFL,
 * AFL and group assignment — shared by Classic's ChannelStrip and the new-look
 * strip (OL-111a, #337), so both looks send exactly the same messages and make
 * the same optimistic store updates.
 */
export interface ChannelStripCommands {
  level: number
  mode: ChannelMode
  pfl: boolean
  afl: boolean
  /** Raw slider position 0..1: sets the level now, sends AUDIO_SET volume 80 ms after the last move. */
  changeFader: (faderPos: number) => void
  clickOn: () => void
  clickAfv: () => void
  clickPfl: () => void
  clickAfl: () => void
  /** Add to or remove from group `bus` (GRP_SEND_SET). */
  toggleGroup: (bus: number) => void
}

export function useChannelStripCommands({ elementId, mixerInput, afvElementIds, send }: {
  elementId: string
  mixerInput: string | null
  /** Every strip the AFV control switches together (all tracks of one source). Defaults to this strip. */
  afvElementIds?: readonly string[]
  send: (msg: OutboundMessage) => void
}): ChannelStripCommands {
  const level = useAudioStore((s) => s.levels[elementId] ?? 1.0)
  const muted = useAudioStore((s) => s.muted[elementId] ?? false)
  const afv   = useAudioStore((s) => s.afv[elementId] ?? false)
  const pfl   = useAudioStore((s) => s.pfl[elementId] ?? false)
  const afl   = useAudioStore((s) => s.afl[elementId] ?? false)
  const setLevel   = useAudioStore((s) => s.setLevel)
  const applyMuted = useAudioStore((s) => s.applyMuted)
  const toggleAfv  = useAudioStore((s) => s.toggleAfv)
  const applyPfl   = useAudioStore((s) => s.applyPfl)
  const applyAfl   = useAudioStore((s) => s.applyAfl)
  const setGrpEnabled = useAudioStore((s) => s.setGrpSendEnabled)

  const mode = channelMode(afv, muted)

  const throttleRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const changeFader = useCallback((faderPos: number) => {
    const volume = faderToVolume(snapFaderPos(faderPos))
    setLevel(elementId, volume)
    if (throttleRef.current !== null) clearTimeout(throttleRef.current)
    throttleRef.current = setTimeout(() => {
      throttleRef.current = null
      send({ type: 'AUDIO_SET', elementId, property: 'volume', value: volume })
    }, 80)
  }, [elementId, send, setLevel])

  // AFV acts on the whole source, so its mute side effects cover every track.
  const afvIds = useMemo(() => (afvElementIds && afvElementIds.length > 0 ? afvElementIds : [elementId]), [afvElementIds, elementId])

  /**
   * ON button — toggles the channel routing mute. If in AFV mode, disables AFV
   * and returns to ON. Muting targets the routing layer, never volume_N, so the
   * fader position is always user-owned.
   */
  const clickOn = useCallback(() => {
    if (mode === 'on') {
      applyMuted(elementId, true)
      send({ type: 'AUDIO_SET', elementId, property: 'mute', value: true })
    } else if (mode === 'off') {
      applyMuted(elementId, false)
      send({ type: 'AUDIO_SET', elementId, property: 'mute', value: false })
    } else {
      // AFV → ON: disable routing follow and explicitly open the routing layer.
      // AFV_SET disable no longer touches to_main_vol_N (to avoid racing with
      // AUDIO_SET), so we must send AUDIO_SET mute=false to open routing ourselves.
      toggleAfv(elementId)
      for (const id of afvIds) {
        applyMuted(id, false)
        send({ type: 'AUDIO_SET', elementId: id, property: 'mute', value: false })
      }
      if (mixerInput !== null) {
        send({ type: 'AFV_SET', mixerInput, enabled: false })
      }
    }
  }, [mode, elementId, mixerInput, afvIds, send, applyMuted, toggleAfv])

  /**
   * AFV button — enables audio-follows-video routing. Disabling AFV returns to
   * OFF (muted) so the operator must explicitly re-enable.
   */
  const clickAfv = useCallback(() => {
    if (mode === 'afv') {
      // AFV → OFF: mute routing and disable AFV.
      toggleAfv(elementId)
      for (const id of afvIds) {
        applyMuted(id, true)
        send({ type: 'AUDIO_SET', elementId: id, property: 'mute', value: true })
      }
      if (mixerInput !== null) {
        send({ type: 'AFV_SET', mixerInput, enabled: false })
      }
    } else {
      // ON or OFF → AFV: just enable AFV. The AFV_SET handler on the backend
      // immediately applies the correct routing based on current PGM tally —
      // sending AUDIO_SET mute=false first would cause a brief audio burst on
      // non-PGM sources before AFV_SET closes routing again.
      toggleAfv(elementId)
      for (const id of afvIds) applyMuted(id, false)   // local store only — keeps mode='afv' if AFV later disabled via ON
      if (mixerInput !== null) {
        send({ type: 'AFV_SET', mixerInput, enabled: true })
      }
    }
  }, [mode, elementId, mixerInput, afvIds, send, applyMuted, toggleAfv])

  const clickPfl = useCallback(() => {
    const next = !pfl
    applyPfl(elementId, next)
    send({ type: 'PFL_SET', elementId, enabled: next, volume: level })
    // Mutually exclusive per strip — enabling PFL cancels AFL on same channel
    if (next && afl) {
      applyAfl(elementId, false)
      send({ type: 'AFL_SET', elementId, enabled: false })
    }
  }, [pfl, afl, elementId, level, send, applyPfl, applyAfl])

  const clickAfl = useCallback(() => {
    const next = !afl
    applyAfl(elementId, next)
    send({ type: 'AFL_SET', elementId, enabled: next })
    // Mutually exclusive per strip — enabling AFL cancels PFL on same channel
    if (next && pfl) {
      applyPfl(elementId, false)
      send({ type: 'PFL_SET', elementId, enabled: false })
    }
  }, [afl, pfl, elementId, send, applyAfl, applyPfl])

  const toggleGroup = useCallback((bus: number) => {
    const next = !(useAudioStore.getState().grpSendEnabled[elementId]?.[bus] ?? false)
    setGrpEnabled(elementId, bus, next)
    send({ type: 'GRP_SEND_SET', elementId, grpBus: bus, level: 1, enabled: next })
  }, [elementId, send, setGrpEnabled])

  return { level, mode, pfl, afl, changeFader, clickOn, clickAfv, clickPfl, clickAfl, toggleGroup }
}
