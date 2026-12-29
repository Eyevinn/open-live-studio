/**
 * New-look audio panel preferences (OL-111a, #337; OL-111c, #339), saved per browser:
 *  - the view: Simple (Listen, On, AFV — the default) or Full (every button).
 *    The Audio layout (OL-108b, #326) has its own choice and starts in Full;
 *    every other layout starts in Simple. A choice made in either is remembered
 *    for it;
 *  - what Listen in Simple does: PFL, before the fader (the default), or AFL,
 *    after the fader;
 *  - which parts are hidden (Settings → Show): MON, the groups, the channels.
 * Local UI state only: nothing here is sent to the API or the controller.
 */
export type AudioView = 'simple' | 'full'
export type ListenMode = 'pfl' | 'afl'
/** The parts of the Main mix that can be hidden from Settings. */
export type AudioPart = 'mon' | 'groups' | 'channels'
export type HiddenParts = Record<AudioPart, boolean>

export const AUDIO_PARTS: readonly AudioPart[] = ['mon', 'groups', 'channels']

export interface AudioViewPrefs {
  /** The view outside the Audio layout. */
  view: AudioView
  /** The view in the Audio layout. */
  audioLayoutView: AudioView
  listen: ListenMode
  hidden: HiddenParts
}

export const AUDIO_VIEW_STORAGE_KEY = 'ol-nl-audio-view'
export const NO_HIDDEN_PARTS: Readonly<HiddenParts> = { mon: false, groups: false, channels: false }
export const DEFAULT_AUDIO_VIEW_PREFS: Readonly<AudioViewPrefs> = {
  view: 'simple',
  audioLayoutView: 'full',
  listen: 'pfl',
  hidden: NO_HIDDEN_PARTS,
}

function isView(value: unknown): value is AudioView {
  return value === 'simple' || value === 'full'
}

export function loadAudioViewPrefs(storage: Pick<Storage, 'getItem'> | undefined): AudioViewPrefs {
  try {
    const raw = storage?.getItem(AUDIO_VIEW_STORAGE_KEY)
    if (!raw) return DEFAULT_AUDIO_VIEW_PREFS
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return DEFAULT_AUDIO_VIEW_PREFS
    const p = parsed as Record<string, unknown>
    const h = p.hidden !== null && typeof p.hidden === 'object' && !Array.isArray(p.hidden) ? p.hidden as Record<string, unknown> : {}
    return {
      view: isView(p.view) ? p.view : DEFAULT_AUDIO_VIEW_PREFS.view,
      audioLayoutView: isView(p.audioLayoutView) ? p.audioLayoutView : DEFAULT_AUDIO_VIEW_PREFS.audioLayoutView,
      listen: p.listen === 'afl' || p.listen === 'pfl' ? p.listen : DEFAULT_AUDIO_VIEW_PREFS.listen,
      hidden: { mon: h.mon === true, groups: h.groups === true, channels: h.channels === true },
    }
  } catch {
    return DEFAULT_AUDIO_VIEW_PREFS
  }
}

export function saveAudioViewPrefs(storage: Pick<Storage, 'setItem'> | undefined, prefs: AudioViewPrefs): void {
  try {
    storage?.setItem(AUDIO_VIEW_STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    // best-effort: quota or privacy mode — the choice just is not remembered
  }
}

/** The view to show: the Audio layout's own choice there (Full at first), otherwise the general one (Simple at first). */
export function viewFor(prefs: AudioViewPrefs, inAudioLayout: boolean): AudioView {
  return inAudioLayout ? prefs.audioLayoutView : prefs.view
}

/** The prefs after the user picks `view`: remembered for the Audio layout when made there, otherwise for the others. */
export function withView(prefs: AudioViewPrefs, inAudioLayout: boolean, view: AudioView): AudioViewPrefs {
  return inAudioLayout ? { ...prefs, audioLayoutView: view } : { ...prefs, view }
}

/**
 * Effects view (OL-112, #315): whether the curve is shown. Shown at first; the
 * operator's Hide/Show choice is remembered in this browser.
 */
export const FX_CURVE_STORAGE_KEY = 'ol-nl-audio-fx-curve'

export function loadFxCurveShown(storage: Pick<Storage, 'getItem'> | undefined): boolean {
  try {
    return storage?.getItem(FX_CURVE_STORAGE_KEY) !== 'hidden'
  } catch {
    return true
  }
}

export function saveFxCurveShown(storage: Pick<Storage, 'setItem'> | undefined, shown: boolean): void {
  try {
    storage?.setItem(FX_CURVE_STORAGE_KEY, shown ? 'shown' : 'hidden')
  } catch {
    // best-effort, as saveAudioViewPrefs
  }
}
