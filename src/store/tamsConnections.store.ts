import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import { devtools } from 'zustand/middleware'
import {
  tamsConnectionsApi,
  type ApiTamsConnection,
  type TamsConnectionCreateInput,
  type TamsConnectionPatchInput,
} from '@/lib/api'

/**
 * TAMS gateway connections (open-live #645, OL-81; studio#271), following the
 * storage-connections store. The token is never held here: the API never
 * returns it and the create/patch bodies are passed straight through.
 * Create/update/remove rethrow the `ApiError` so the dialog can show the
 * backend message (and a delete 409's `productionIds`) inline.
 */
interface TamsConnectionsState {
  connections: ApiTamsConnection[]
  lastFetchedAt: number
  isLoading: boolean
  /** Backend message of the last failed list, or null. */
  loadError: string | null
  /** True once a list request has succeeded at least once. */
  loaded: boolean
}

interface TamsConnectionsActions {
  fetchAll: () => Promise<void>
  addConnection: (body: TamsConnectionCreateInput) => Promise<ApiTamsConnection>
  updateConnection: (id: string, body: TamsConnectionPatchInput) => Promise<ApiTamsConnection>
  removeConnection: (id: string) => Promise<void>
}

function byName(a: ApiTamsConnection, b: ApiTamsConnection): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
}

export const useTamsConnectionsStore = create<TamsConnectionsState & TamsConnectionsActions>()(
  devtools(
    immer((set) => ({
      connections: [],
      lastFetchedAt: Date.now(),
      isLoading: false,
      loadError: null,
      loaded: false,

      fetchAll: async () => {
        set((state) => { state.isLoading = true })
        try {
          const data = await tamsConnectionsApi.list()
          set((state) => {
            state.connections = data
            state.isLoading = false
            state.loadError = null
            state.loaded = true
            state.lastFetchedAt = Date.now()
          })
        } catch (err) {
          set((state) => {
            state.isLoading = false
            state.loadError = err instanceof Error ? err.message : 'Failed to load TAMS connections'
          })
        }
      },

      addConnection: async (body) => {
        const created = await tamsConnectionsApi.create(body)
        set((state) => {
          state.connections.push(created)
          state.connections.sort(byName)
        })
        return created
      },

      updateConnection: async (id, body) => {
        const updated = await tamsConnectionsApi.update(id, body)
        set((state) => {
          const idx = state.connections.findIndex((c) => c.id === id)
          if (idx >= 0) state.connections[idx] = updated
          state.connections.sort(byName)
        })
        return updated
      },

      removeConnection: async (id) => {
        await tamsConnectionsApi.remove(id)
        set((state) => { state.connections = state.connections.filter((c) => c.id !== id) })
      },
    })),
    { name: 'tamsConnections', enabled: import.meta.env.DEV },
  ),
)
