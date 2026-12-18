import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'

interface Toast {
  id: number
  message: string
  issues?: string[]
  variant: 'error' | 'info'
  persistent?: boolean
  hasReconnect?: boolean
  tag?: string
  /** Extra text shown on demand (tooltip), not in the headline. */
  detail?: string
}

interface ToastStore {
  toasts: Toast[]
  addToast: (message: string, variant?: Toast['variant'], options?: { persistent?: boolean; onReconnect?: () => Promise<void>; tag?: string; issues?: string[] }) => void
  removeToast: (id: number) => void
  /** The operator closed the toast: runs its `onDismiss`, then removes it. */
  dismissToast: (id: number) => void
  removeToastsByTag: (tag: string) => void
  upsertToastByTag: (tag: string, message: string, variant?: Toast['variant'], options?: { persistent?: boolean; onReconnect?: () => Promise<void>; issues?: string[]; mergeIssues?: boolean; detail?: string; onDismiss?: () => void }) => void
}

// Callbacks stored outside immer to avoid freezing
const reconnectCallbacks = new Map<number, () => Promise<void>>()
const dismissCallbacks = new Map<number, () => void>()

let nextId = 1

export const useToastStore = create<ToastStore>()(
  immer((set, get) => ({
    toasts: [],
    addToast: (message, variant = 'error', options = {}) => {
      const id = nextId++
      if (options.onReconnect) {
        reconnectCallbacks.set(id, options.onReconnect)
      }
      set((s) => {
        s.toasts.push({ id, message, issues: options.issues, variant, persistent: options.persistent, hasReconnect: !!options.onReconnect, tag: options.tag })
      })
      if (!options.persistent) {
        setTimeout(() => {
          set((s) => { s.toasts = s.toasts.filter((t) => t.id !== id) })
          reconnectCallbacks.delete(id)
          dismissCallbacks.delete(id)
        }, 6000)
      }
    },
    removeToast: (id) => {
      reconnectCallbacks.delete(id)
      dismissCallbacks.delete(id)
      set((s) => { s.toasts = s.toasts.filter((t) => t.id !== id) })
    },
    dismissToast: (id) => {
      const onDismiss = dismissCallbacks.get(id)
      get().removeToast(id)
      onDismiss?.()
    },
    removeToastsByTag: (tag) => {
      set((s) => {
        s.toasts.filter((t) => t.tag === tag).forEach((t) => { reconnectCallbacks.delete(t.id); dismissCallbacks.delete(t.id) })
        s.toasts = s.toasts.filter((t) => t.tag !== tag)
      })
    },
    upsertToastByTag: (tag, message, variant = 'error', options = {}) => {
      set((s) => {
        const existing = s.toasts.find((t) => t.tag === tag)
        if (existing) {
          if (options.onReconnect) {
            reconnectCallbacks.set(existing.id, options.onReconnect)
            existing.hasReconnect = true
          }
          if (options.onDismiss) dismissCallbacks.set(existing.id, options.onDismiss)
          existing.message = message
          existing.variant = variant
          existing.detail = options.detail
          if (options.mergeIssues && options.issues) {
            const merged = [...(existing.issues ?? [])]
            for (const issue of options.issues) {
              if (!merged.includes(issue)) merged.push(issue)
            }
            existing.issues = merged
          } else {
            existing.issues = options.issues
          }
          existing.persistent = options.persistent ?? existing.persistent
        } else {
          const id = nextId++
          if (options.onReconnect) reconnectCallbacks.set(id, options.onReconnect)
          if (options.onDismiss) dismissCallbacks.set(id, options.onDismiss)
          s.toasts.push({ id, message, issues: options.issues, variant, persistent: options.persistent, hasReconnect: !!options.onReconnect, tag, detail: options.detail })
        }
      })
    },
  }))
)

export function getReconnectCallback(id: number): (() => Promise<void>) | undefined {
  return reconnectCallbacks.get(id)
}
