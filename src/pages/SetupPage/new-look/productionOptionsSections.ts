/**
 * Sections of the new-look Production options page (OL-116a, #327; design
 * OL-116 #319). Every configuration value Classic shows (PRODUCTION_PROPERTIES)
 * belongs to exactly one section, so nothing in Classic is left out. Multiviewer
 * tiles (`multiview_layout`, OL-116e #331) is new-look only: Classic has no
 * control for it, but keeps the saved value.
 */

export type OptionsSectionId =
  | 'general' | 'sources' | 'guests' | 'graphics' | 'outputs'
  | 'picture' | 'audio' | 'pip' | 'advanced'

export interface OptionsSection {
  id: OptionsSectionId
  label: string
  description: string
}

/** Menu order. No numbers in the menu (#319 requirement 1). */
export const OPTIONS_SECTIONS: readonly OptionsSection[] = [
  { id: 'general', label: 'General', description: 'What the crew sees in the control room.' },
  { id: 'sources', label: 'Sources', description: 'The order here is the order of the buttons in the controller. At least two are needed.' },
  { id: 'guests', label: 'Guests', description: 'Places kept free for people who join by video call.' },
  { id: 'graphics', label: 'Graphics', description: 'Shown on top of the program.' },
  { id: 'outputs', label: 'Outputs', description: 'Where the program is sent, and the recordings you want to make.' },
  { id: 'picture', label: 'Picture quality', description: 'Higher values need more from the server and the network.' },
  { id: 'audio', label: 'Audio', description: 'Extra mixes and groups in the audio mixer.' },
  { id: 'pip', label: 'Picture in picture', description: 'How many PiP setups you can prepare.' },
  { id: 'advanced', label: 'Advanced', description: 'Rarely needs to be changed.' },
]

export interface PropertyGroup {
  heading?: string
  ids: readonly string[]
}

/** Which configuration values (PRODUCTION_PROPERTIES ids) each section shows. */
export const SECTION_PROPERTIES: Partial<Record<OptionsSectionId, readonly PropertyGroup[]>> = {
  picture: [
    { heading: 'Program', ids: ['pgm_resolution', 'pgm_framerate', 'bitrate'] },
    { heading: 'Multiviewer', ids: ['multiview_resolution', 'multiview_framerate', 'multiview_bitrate', 'multiview_layout', 'swap_pvw_pgm'] },
  ],
  audio: [{ ids: ['num_aux_buses', 'num_groups', 'ebu_main'] }],
  pip: [{ ids: ['num_pips'] }],
  advanced: [{ ids: ['mix_latency', 'clock'] }],
}

/** Plain labels for the new look; the section already says "Program" or "Multiviewer". */
export const NEW_LOOK_PROPERTY_LABELS: Record<string, string> = {
  pgm_resolution: 'Resolution',
  pgm_framerate: 'Frame rate',
  bitrate: 'Bitrate (kbps)',
  multiview_resolution: 'Resolution',
  multiview_framerate: 'Frame rate',
  multiview_bitrate: 'Bitrate (kbps)',
  multiview_layout: 'Tiles',
  swap_pvw_pgm: 'Swap preview and program',
  num_aux_buses: 'AUX buses',
  num_groups: 'Groups',
  ebu_main: 'Loudness meter on Main (EBU R128)',
  num_pips: 'PiP slots',
  mix_latency: 'Mix latency (ms)',
  clock: 'Flow clock',
}

/** Help text under a value in the new look. */
export const NEW_LOOK_PROPERTY_HINTS: Record<string, string> = {
  // OL-116e (#331): Strom builds the layout when the production starts, so a
  // change applies from the next activation (open-live multiviewer-tile-layout spec §2.2).
  multiview_layout: 'Large makes the source tiles fill the space below preview and program. Applies from the next activation.',
}
