/**
 * New-look audio panel preferences (OL-111a, #337), saved per browser:
 *  - the view: Simple (Listen, On, AFV — the default) or Full (every button);
 *  - what Listen in Simple does: PFL, before the fader (the default), or AFL,
 *    after the fader.
 * Local UI state only: nothing here is sent to the API or the controller.
 */
export type AudioView = 'simple' | 'full'
export type ListenMode = 'pfl' | 'afl'

export interface AudioViewPrefs {
  view: AudioView
  listen: ListenMode
}

export const AUDIO_VIEW_STORAGE_KEY = 'ol-nl-audio-view'
export const DEFAULT_AUDIO_VIEW_PREFS: AudioViewPrefs = { view: 'simple', listen: 'pfl' }

export function loadAudioViewPrefs(storage: Pick<Storage, 'getItem'> | undefined): AudioViewPrefs {
  try {
    const raw = storage?.getItem(AUDIO_VIEW_STORAGE_KEY)
    if (!raw) return DEFAULT_AUDIO_VIEW_PREFS
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return DEFAULT_AUDIO_VIEW_PREFS
    const p = parsed as Record<string, unknown>
    return {
      view: p.view === 'full' || p.view === 'simple' ? p.view : DEFAULT_AUDIO_VIEW_PREFS.view,
      listen: p.listen === 'afl' || p.listen === 'pfl' ? p.listen : DEFAULT_AUDIO_VIEW_PREFS.listen,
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
