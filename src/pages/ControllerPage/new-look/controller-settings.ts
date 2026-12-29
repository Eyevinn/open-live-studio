import type { TransitionType } from '@/store/production.store'

/**
 * Transition names, groups and the controller settings of the new-look
 * controller (OL-109a, #334). Local UI state only: the settings are saved in
 * this browser and never sent to the API or the controller WebSocket.
 */

/** Transition names in sentence case, used on the transition button and under More. */
export const TRANSITION_NAMES: Readonly<Record<TransitionType, string>> = {
  fade: 'Fade',
  dip_to_black: 'Dip to black',
  slide_left: 'Slide left',
  slide_right: 'Slide right',
  slide_up: 'Slide up',
  slide_down: 'Slide down',
  push_left: 'Push left',
  push_right: 'Push right',
  push_up: 'Push up',
  push_down: 'Push down',
  wipe_left: 'Wipe left',
  wipe_right: 'Wipe right',
  wipe_up: 'Wipe up',
  wipe_down: 'Wipe down',
  iris_open: 'Iris open',
  iris_close: 'Iris close',
  clock_wipe: 'Clock wipe',
  blinds: 'Blinds',
  checker: 'Checker',
  noise_dissolve: 'Noise dissolve',
  luma_wipe: 'Luma wipe',
  barn_doors: 'Barn doors',
  star_wipe: 'Star wipe',
  pinwheel: 'Pinwheel',
  crosshatch: 'Crosshatch',
  hex_dissolve: 'Hex dissolve',
  warp_wipe: 'Warp wipe',
  melt: 'Melt',
  heart_iris: 'Heart iris',
  glitch_cut: 'Glitch cut',
  flash_dissolve: 'Flash dissolve',
  whip_pan_left: 'Whip pan left',
  whip_pan_right: 'Whip pan right',
  punch_zoom: 'Punch zoom',
  pixelate_take: 'Pixelate',
  zoom_blur: 'Zoom blur',
  spin: 'Spin',
  tv_roll: 'TV roll',
  negative_flash: 'Negative flash',
  ripple: 'Ripple',
}

export interface TransitionGroup {
  label: string
  /** Shown next to the group: these types need a GPU node, as in Classic's options. */
  gpu?: boolean
  types: readonly TransitionType[]
}

/** Every type Classic offers, grouped for More: fades, wipes, slides and pushes, effects. */
export const TRANSITION_GROUPS: readonly TransitionGroup[] = [
  { label: 'Fades', types: ['fade', 'dip_to_black'] },
  {
    label: 'Wipes',
    gpu: true,
    types: [
      'wipe_left', 'wipe_right', 'wipe_up', 'wipe_down', 'iris_open', 'iris_close', 'clock_wipe',
      'blinds', 'checker', 'noise_dissolve', 'luma_wipe', 'barn_doors', 'star_wipe', 'pinwheel',
      'crosshatch', 'hex_dissolve', 'warp_wipe', 'melt', 'heart_iris',
    ],
  },
  {
    label: 'Slides and pushes',
    types: ['slide_left', 'slide_right', 'slide_up', 'slide_down', 'push_left', 'push_right', 'push_up', 'push_down'],
  },
  {
    label: 'Effects',
    gpu: true,
    types: [
      'glitch_cut', 'flash_dissolve', 'whip_pan_left', 'whip_pan_right', 'punch_zoom', 'pixelate_take',
      'zoom_blur', 'spin', 'tv_roll', 'negative_flash', 'ripple',
    ],
  },
]

/** Duration buttons, as in Classic. */
export const DURATION_PRESETS_MS: readonly number[] = [500, 1000, 2000]
/** Limits of the custom duration, as in Classic. */
export const CUSTOM_DURATION_MIN_MS = 100
export const CUSTOM_DURATION_MAX_MS = 10000

/** "0.5 s", "1 s", "1.25 s". */
export function formatDuration(ms: number): string {
  return `${Number((ms / 1000).toFixed(3))} s`
}

/** What the transition button does, for example "Fade 1 s". */
export function transitionLabel(type: TransitionType, durationMs: number): string {
  return `${TRANSITION_NAMES[type]} ${formatDuration(durationMs)}`
}

/** A whole number of ms from 100 to 10,000, or null. */
export function parseCustomDuration(text: string): number | null {
  if (!/^\s*\d+\s*$/.test(text)) return null
  const ms = Number(text)
  return ms >= CUSTOM_DURATION_MIN_MS && ms <= CUSTOM_DURATION_MAX_MS ? ms : null
}

/** Limits of a source's video and audio delay: what the server accepts (whole ms, 0 to 60,000). */
export const DELAY_MIN_MS = 0
export const DELAY_MAX_MS = 60000

/** A whole number of ms from 0 to 60,000, or null. An empty field counts as 0. */
export function parseDelay(text: string): number | null {
  const trimmed = text.trim()
  if (trimmed === '') return 0
  if (!/^\d+$/.test(trimmed)) return null
  const ms = Number(trimmed)
  return ms >= DELAY_MIN_MS && ms <= DELAY_MAX_MS ? ms : null
}

// ─── Settings ────────────────────────────────────────────────────────────────

export const FAVOURITE_COUNT = 3
export const DEFAULT_FAVOURITES: readonly TransitionType[] = ['fade', 'dip_to_black', 'wipe_left']

export interface ControllerSettings {
  /** Show the PGM row above the source buttons. Hidden by default. */
  showPgmRow: boolean
  /** The three transition types shown as buttons. */
  favourites: TransitionType[]
  /** Fade to black needs a half-second hold. On by default. */
  ftbHold: boolean
}

export const DEFAULT_CONTROLLER_SETTINGS: Readonly<ControllerSettings> = {
  showPgmRow: false,
  favourites: [...DEFAULT_FAVOURITES],
  ftbHold: true,
}

/** Separate from Classic's `ol-studio-controller-options`, so neither look changes the other. */
export const CONTROLLER_SETTINGS_KEY = 'ol-studio-nl-controller'

/** Every type, in the order of the groups. */
const ALL_TYPES: readonly TransitionType[] = TRANSITION_GROUPS.flatMap((g) => g.types)

function isTransitionType(value: unknown): value is TransitionType {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(TRANSITION_NAMES, value)
}

/** Exactly three different, known types: the saved ones first, then the defaults. */
export function normaliseFavourites(value: unknown): TransitionType[] {
  const picked: TransitionType[] = []
  const candidates = [...(Array.isArray(value) ? value as unknown[] : []), ...DEFAULT_FAVOURITES, ...ALL_TYPES]
  for (const t of candidates) {
    if (picked.length === FAVOURITE_COUNT) break
    if (isTransitionType(t) && !picked.includes(t)) picked.push(t)
  }
  return picked
}

export function loadControllerSettings(storage: Storage | undefined): ControllerSettings {
  try {
    const raw = storage?.getItem(CONTROLLER_SETTINGS_KEY)
    if (raw) {
      const parsed: unknown = JSON.parse(raw)
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const p = parsed as Record<string, unknown>
        return {
          showPgmRow: p.showPgmRow === true,
          favourites: normaliseFavourites(p.favourites),
          ftbHold: p.ftbHold !== false,
        }
      }
    }
  } catch {
    // intentionally empty — malformed/inaccessible localStorage falls back to defaults
  }
  return { ...DEFAULT_CONTROLLER_SETTINGS, favourites: [...DEFAULT_FAVOURITES] }
}

export function saveControllerSettings(storage: Storage | undefined, settings: ControllerSettings): void {
  try {
    storage?.setItem(CONTROLLER_SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    // intentionally empty — best-effort persistence; ignore quota/availability errors
  }
}
