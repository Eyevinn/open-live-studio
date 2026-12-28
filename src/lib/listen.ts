/**
 * "Listen to" for the new-look multiviewer and PGM panels (OL-110, #313).
 *
 * A WHEP monitor stream carries one audio track per bus, in a fixed order:
 * 0 = program, 1 = monitor (what PFL and AFL put on MON), 2.. = AUX 1, AUX 2, ...
 * (the same order Classic's PGM/MON/AUXn list uses). One choice picks the track
 * and turns the sound on; `'off'` is the default when the page opens.
 *
 * Choosing sound only changes how the already-received audio is played
 * (gain per track, or the video element's mute). It never touches the WHEP
 * connection, so the picture does not reconnect.
 */
export type ListenChoice = 'off' | number

export interface ListenOption {
  /** Value for a `<select>`: `'off'` or the track index as a string. */
  value: string
  label: string
}

/** Name of audio track `index` in a monitor stream. */
export function listenTrackLabel(index: number): string {
  if (index === 0) return 'Program'
  if (index === 1) return 'Monitor'
  return `AUX ${index - 1}`
}

/**
 * The choices for a stream with `trackCount` audio tracks: Off, then one per
 * track. Program is always offered (a stream that has not connected yet has no
 * known track count). The current choice stays listed even if a reconnect
 * brought fewer tracks, so the control never shows a value it does not have.
 */
export function listenOptions(trackCount: number, current: ListenChoice): ListenOption[] {
  const count = Math.max(trackCount, 1, current === 'off' ? 0 : current + 1)
  return [
    { value: 'off', label: 'Off' },
    ...Array.from({ length: count }, (_, i) => ({ value: String(i), label: listenTrackLabel(i) })),
  ]
}

export function listenChoiceToValue(choice: ListenChoice): string {
  return choice === 'off' ? 'off' : String(choice)
}

export function listenChoiceFromValue(value: string): ListenChoice {
  if (value === 'off') return 'off'
  const n = Number.parseInt(value, 10)
  return Number.isInteger(n) && n >= 0 ? n : 'off'
}

/** The audioOn / audioTrack pair the existing preview components take. */
export function listenAudio(choice: ListenChoice): { audioOn: boolean; audioTrack: number } {
  return choice === 'off' ? { audioOn: false, audioTrack: 0 } : { audioOn: true, audioTrack: choice }
}

/**
 * Whether the `<video>` element itself must stay muted. With more than one
 * track the previews play the chosen track through an AudioContext, so the
 * element stays muted to avoid hearing every track at once. With a single track
 * the element plays it directly — but only when that track is the one chosen.
 */
export function listenVideoMuted(choice: ListenChoice, trackCount: number): boolean {
  if (choice === 'off') return true
  if (trackCount > 1) return true
  return choice !== 0
}
