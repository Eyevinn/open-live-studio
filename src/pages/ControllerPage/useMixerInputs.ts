import { useProductionStore } from '@/store/production.store'
import { useProductionsStore } from '@/store/productions.store'
import { useSourcesStore } from '@/store/sources.store'
import { useGuestsStore } from '@/store/guests.store'
import { compareMixerInput } from '@/lib/mixer-input-order'
import { guestSlotName } from '@/lib/guest-slots'
import { audioStreamWarningsByInput, inputRecordingWarningsByInput } from '@/lib/activation-warnings'
import { recordedInputSet } from '@/lib/input-recording'

const VIRTUAL_SOURCE_NAMES: Record<string, string> = {
  '__test1__': 'PINWHEEL',
  '__test2__': 'COLORS',
}

export interface MixerInputSlot {
  mixerInput: string
  sourceId: string
  /** Display name as stored (Classic upper-cases it). */
  name: string
}

export interface TileWarning {
  /** Tooltip: every activation warning for the input, or "Recording this input". */
  title: string | undefined
  /** Accessible name of the warning mark, when the input has a warning. */
  badgeLabel: string | undefined
}

/**
 * The active production's mixer inputs in bus order (sorted by mixerInput, so
 * index 0 is key 1), with their display names, REC marks and activation
 * warnings. Shared by Classic's TransitionPanel and the new-look controller
 * (OL-109a, #334) so both show the same sources with the same marks.
 */
export function useMixerInputs(): {
  slots: MixerInputSlot[]
  recordedInputs: Set<string>
  tileWarning: (mixerInput: string) => TileWarning
} {
  const activeProductionId = useProductionStore((s) => s.activeProductionId)
  const production = useProductionsStore((s) => s.productions.find((p) => p.id === activeProductionId))
  const sources = useSourcesStore((s) => s.sources)
  const guests = useGuestsStore((s) => s.guests)
  const audioStreamWarnings = audioStreamWarningsByInput(production)
  // ISO input recording (OL-32, studio#233): REC mark from RECORDING_STATE,
  // and the input-recording-* activation warnings for inputs set to record
  // that this activation does not record.
  const recordingState = useProductionStore((s) => s.recordingState)
  const recordedInputs = recordedInputSet(recordingState, production)
  const recordingWarnings = inputRecordingWarningsByInput(production)
  const tileWarning = (mixerInput: string): TileWarning => {
    const audio = audioStreamWarnings.get(mixerInput) ?? []
    const rec = recordingWarnings.get(mixerInput) ?? []
    return {
      title: [...audio, ...rec].join('\n') || (recordedInputs.has(mixerInput) ? 'Recording this input' : undefined),
      badgeLabel: audio.length > 0 ? (rec.length > 0 ? 'Activation warnings' : 'Audio stream not applied') : rec.length > 0 ? 'Input not recorded' : undefined,
    }
  }

  const assignments = production?.sources ?? []
  const guestList = Object.values(guests)
  const slots = [...assignments]
    .sort((a, b) => compareMixerInput(a.mixerInput, b.mixerInput))
    .map((a) => {
      // Guest slots (open-live#381, a `returnFeed` assignment): the joined
      // guest's label or "Guest N", never the raw `Whip` sourceId.
      const name = guestSlotName(assignments, a.mixerInput, guestList)
        ?? sources.find((s) => s.id === a.sourceId)?.name
        ?? VIRTUAL_SOURCE_NAMES[a.sourceId]
        ?? a.sourceId
      return { mixerInput: a.mixerInput, sourceId: a.sourceId, name }
    })

  return { slots, recordedInputs, tileWarning }
}

/**
 * The Looks panel's sources (OL-139): the controller's own slots and names, so
 * test pictures and guest slots read as they do on the source buttons (never
 * the raw `video_in_N`). Classic's Looks upper-cases them in CSS, as Classic's
 * controller does in TransitionPanel.
 */
export function looksSourcesFromSlots(slots: readonly MixerInputSlot[]): Array<{ mixerInput: string; name: string }> {
  return slots.map(({ mixerInput, name }) => ({ mixerInput, name }))
}
