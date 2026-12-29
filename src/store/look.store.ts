import { create } from 'zustand'
import { applyLook, browserLookEnvironment, DEFAULT_LOOK, writeStoredLook, type Look } from '@/lib/look'

/**
 * The active look for this browser (OL-107, #310). Purely local UI state:
 * changing it only re-renders the screen and updates `localStorage` — it never
 * calls the API or the controller WebSocket, so switching during a live
 * production cannot affect the program, the sound or the outputs.
 *
 * Deliberately not synced across tabs: nothing changes by itself during a show.
 */
interface LookStore {
  look: Look
  /**
   * The optional "what was missing?" question is open (OL-118a, #371). Kept
   * here, not in the button, because "Back to Classic" swaps the page header,
   * so the button that asked is gone and the Classic one shows the question.
   */
  askingWhatWasMissing: boolean
  setLook: (look: Look) => void
  /** Switch to Classic at once, then ask (never blocks the switch). */
  backToClassic: () => void
  closeMissingQuestion: () => void
}

export const useLookStore = create<LookStore>()((set, get) => ({
  look: DEFAULT_LOOK,
  askingWhatWasMissing: false,
  setLook: (look) => {
    const env = browserLookEnvironment()
    writeStoredLook(env.storage, look)
    applyLook(env.root, look)
    set({ look })
  },
  backToClassic: () => {
    get().setLook('classic')
    set({ askingWhatWasMissing: true })
  },
  closeMissingQuestion: () => set({ askingWhatWasMissing: false }),
}))

/** The active look. Screens with a new version branch on this (or use `<ByLook>`). */
export function useLook(): Look {
  return useLookStore((s) => s.look)
}
