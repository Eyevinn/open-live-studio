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
  setLook: (look: Look) => void
}

export const useLookStore = create<LookStore>()((set) => ({
  look: DEFAULT_LOOK,
  setLook: (look) => {
    const env = browserLookEnvironment()
    writeStoredLook(env.storage, look)
    applyLook(env.root, look)
    set({ look })
  },
}))

/** The active look. Screens with a new version branch on this (or use `<ByLook>`). */
export function useLook(): Look {
  return useLookStore((s) => s.look)
}
