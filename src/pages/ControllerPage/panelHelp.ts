/**
 * Help ("i") text on the production-screen panels (OL #382).
 *
 * `PANEL_HELP` is Classic's text, word for word; Classic's `SectionLabel`
 * reads it. `NEW_LOOK_PANEL_HELP` reuses it where it still fits the new look
 * and rewrites only what is wrong there (controls that moved, were renamed or
 * work differently).
 */
export type PanelHelpKey = 'multiviewer' | 'pgm' | 'controller' | 'looks' | 'clips' | 'guests' | 'pip' | 'audio'

export const PANEL_HELP: Record<PanelHelpKey, string> = {
  multiviewer: 'Shows all camera sources in a grid. Use the audio track selector to switch between PGM, monitor, and AUX mixes. Click the speaker to toggle monitor audio. Pop out into a separate window for a dedicated confidence monitor. The position of the multiviewer relative to PGM can be swapped in the production config.',
  pgm: 'Live programme output — exactly what is going to air. Use the audio track selector to monitor PGM, monitor bus, or AUX. Pop out into a separate window for a dedicated programme monitor.',
  controller: 'Vision mixer controls. Click a source to set it on preview, then press Cut or Auto to take it to programme. Toggle FTB to fade to black. Use DSK to layer graphics over programme. Press the gear icon to set transition types and source timing offsets.',
  looks: 'Per-source GPU shader effects. Select a source tab, then pick an effect type and adjust its parameters. Changes apply live to the programme output. Requires a GPU node — a note is shown if unavailable.',
  clips: 'Clip bin. Pick a clip for each slot and Cue to preload it (preview-ready, does not go to air), then Play, Pause, Stop, or scrub. Live state and playhead come from the server. Take a cued clip to programme with the vision-mixer controls.',
  guests: "Guest calling. Invite a guest into a reserved slot (configured in Production Options → Guest Slots) and share the guest-page link. Joined guests appear here and in the vision-mixer tiles — take them to air with the vision-mixer controls. A muted-mic badge shows when a guest has muted, emphasized while they're on PVW/PGM. Switch a guest's return-feed mode between full program (PGM) and mix-minus (PGM-N1, program without the guest's own audio). When a guest has an intercom line, click Talkback to open operator talkback: hold Talk to speak to that guest (Latch keeps it on, one guest at a time), Listen plays their line. Pick the talkback mic above the slots.",
  pip: 'Picture-in-Picture editor. Select a PiP slot, then drag zones on the canvas to position them. Assign sources to zones by clicking the source chips. Use Crop / Zoom to pan and zoom individual sources within a zone. Set a border colour and width per zone. Click Take to bring the PiP to programme.',
  audio: 'Audio mixer. Drag faders or click the level to adjust channel volume. Toggle On/Off to mute a channel. Use AUX sends to route audio to commentary or recording feeds. Group channels together to control them as one. Adjust the monitor level with the master fader. Press the gear icon to set AFV ramp times.',
}

export const NEW_LOOK_PANEL_HELP: Record<PanelHelpKey, string> = {
  ...PANEL_HELP,
  // No speaker button or track selector: one "Listen to" control does both. Labels moved here from the Controller.
  multiviewer: 'Shows all camera sources in a grid. Use Listen to to hear Program, Monitor or an AUX mix, or choose Off. Labels sets how visible the source names are. Go full screen, or pop out into a separate window for a dedicated confidence monitor. Preview and program can be swapped in Production options.',
  pgm: 'Live program output: exactly what is going to air. Use Listen to to hear Program, Monitor or an AUX mix, or choose Off. Go full screen, or pop out into a separate window for a dedicated program monitor.',
  // Take instead of Cut, Fade to black is a hold, and Settings instead of the gear icon.
  controller: 'Vision mixer controls. Click a source to choose it as next, then press Take to cut, or the transition button to take it to program with the chosen transition. Shift+click a source to cut it straight to air. Hold Fade to black to fade to black (the hold can be turned off in Settings). Use DSK to layer graphics over program. Settings sets the PGM row, favourite transitions and video and audio delay per source. The label slider is on the Multiviewer.',
  // One card per source instead of source tabs.
  looks: 'Per-source GPU shader effects. Pick an effect for a source or for the program (master), then open Settings on its card to adjust the parameters. Changes apply live to the program output. Requires a GPU node; a note is shown if unavailable.',
  guests: "Guest calling. Invite a guest into a reserved slot (set in Production options → Guests) and share the guest-page link. Joined guests appear here and in the vision-mixer tiles — take them to air with the vision-mixer controls. A muted-mic badge shows when a guest has muted, emphasized while they're on PVW/PGM. Switch a guest's Return between full program (PGM) and mix-minus (PGM-N1, program without the guest's own audio). When a guest has an intercom line, click Talkback to open operator talkback: hold Talk to speak to that guest (Latch keeps it on, one guest at a time), Listen plays their line. Pick the talkback microphone above the slots.",
  // Zones are edited after Edit layout; there is no Take here, the PiP goes to air from the Controller.
  pip: 'Picture-in-Picture editor. Select a PiP, then assign sources to its zones by clicking the source chips. Press Edit layout to drag zones on the canvas, set a border colour and width per zone, and use Crop / Zoom to pan and zoom a source within its zone. Take the PiP to program with the Controller.',
  // Settings instead of the gear icon; Simple/Full views, AUX tabs and the MON strip.
  audio: 'Audio mixer. Drag a fader to adjust channel volume. Press On to mute or unmute a channel, AFV to have it follow video. Simple shows Listen, On and AFV; Full shows every button. Use the AUX tabs to choose what goes into each AUX mix. Group channels together to control them as one. Adjust the monitor level on the MON strip. Settings sets the AFV fade times and which parts are shown.',
}
