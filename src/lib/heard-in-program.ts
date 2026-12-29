/**
 * "Heard in the program" for the new-look audio panel (OL-111a, #337): the red
 * dot on a channel, and the yellow "Group N off" / "Group N low" note.
 *
 * A channel reaches the program when all of these hold:
 *  - it is routed: On, or AFV with its source on air (the picture alone does
 *    not count — a channel that is Off stays silent even on air);
 *  - its fader is above −∞;
 *  - in no group, it goes straight to Main; in one or more groups it goes to
 *    Main only through them, so at least one of its groups must be on with its
 *    fader above −∞ (open-live#733, OL-119);
 *  - Main is on with its fader above −∞.
 *
 * Pure: the inputs come from the shared audio and production stores, which the
 * controller WebSocket keeps in step with every client and Companion, so the dot
 * follows changes made anywhere.
 */

/** A strip's routing mode, derived as in Classic: AFV wins, otherwise On/Off from mute. */
export type ChannelMode = 'on' | 'off' | 'afv'

export function channelMode(afv: boolean, muted: boolean): ChannelMode {
  return afv ? 'afv' : muted ? 'off' : 'on'
}

/** A group bus the channel is assigned to. */
export interface AssignedGroup {
  bus: number
  muted: boolean
  /** Group master fader, linear 0–10 (1 = 0 dB). */
  level: number
}

export interface ProgramPath {
  mode: ChannelMode
  /** The channel's source is the program source (only matters for AFV). */
  sourceOnAir: boolean
  /** Channel fader, linear 0–10. */
  level: number
  /** Only the groups the channel is assigned to. */
  groups: readonly AssignedGroup[]
  mainMuted: boolean
  mainLevel: number
}

/** −20 dB as a linear level: a group fader under this makes its channels "low". */
export const GROUP_LOW_LEVEL = 0.1

function groupPasses(g: AssignedGroup): boolean {
  return !g.muted && g.level > 0
}

export function isRouted(path: Pick<ProgramPath, 'mode' | 'sourceOnAir'>): boolean {
  return path.mode === 'on' || (path.mode === 'afv' && path.sourceOnAir)
}

/** The red dot: is this channel heard in the program right now? */
export function isHeardInProgram(path: ProgramPath): boolean {
  if (!isRouted(path)) return false
  if (!(path.level > 0)) return false
  if (path.groups.length > 0 && !path.groups.some(groupPasses)) return false
  return !path.mainMuted && path.mainLevel > 0
}

export interface GroupNote {
  state: 'off' | 'low'
  /** The assigned buses the note is about. */
  buses: number[]
  /** Short text for the strip, e.g. "Group 1 off", "Groups 1+2 low". */
  text: string
}

/**
 * The yellow note shown in Simple when the channel's groups keep it silent
 * ("off": none of its groups lets it through) or weak ("low": every group that
 * lets it through has its fader under −20 dB). `null` in a channel with no
 * group, or when a group passes it at a normal level.
 */
export function groupNote(groups: readonly AssignedGroup[]): GroupNote | null {
  if (groups.length === 0) return null
  const buses = groups.map((g) => g.bus).sort((a, b) => a - b)
  const name = buses.length === 1 ? `Group ${buses[0]}` : `Groups ${buses.join('+')}`
  const passing = groups.filter(groupPasses)
  if (passing.length === 0) return { state: 'off', buses, text: `${name} off` }
  if (passing.every((g) => g.level < GROUP_LOW_LEVEL)) return { state: 'low', buses, text: `${name} low` }
  return null
}

/** The slices of the audio store `programPath` reads. */
export interface ProgramPathAudioState {
  levels: Record<string, number>
  muted: Record<string, boolean>
  afv: Record<string, boolean>
  grpSendEnabled: Record<string, Record<number, boolean>>
  grpMasterLevel: Record<number, number>
  grpMasterMuted: Record<number, boolean>
}

/** The Main strip's element id (the program bus). */
export const MAIN_ELEMENT_ID = 'main'

/**
 * Build a strip's program path from store state, with the same defaults the
 * strips render (level 1 = 0 dB, not muted, group master at 0 dB and on).
 * Groups count only up to `numGroups`, the production's group count.
 */
export function programPath(
  audio: ProgramPathAudioState,
  pgmInput: string | null,
  elementId: string,
  mixerInput: string | null,
  numGroups: number,
): ProgramPath {
  const sends = audio.grpSendEnabled[elementId] ?? {}
  const groups: AssignedGroup[] = []
  for (let bus = 1; bus <= numGroups; bus++) {
    if (sends[bus]) {
      groups.push({ bus, muted: audio.grpMasterMuted[bus] ?? false, level: audio.grpMasterLevel[bus] ?? 1.0 })
    }
  }
  return {
    mode: channelMode(audio.afv[elementId] ?? false, audio.muted[elementId] ?? false),
    sourceOnAir: !!pgmInput && mixerInput === pgmInput,
    level: audio.levels[elementId] ?? 1.0,
    groups,
    mainMuted: audio.muted[MAIN_ELEMENT_ID] ?? false,
    mainLevel: audio.levels[MAIN_ELEMENT_ID] ?? 1.0,
  }
}
