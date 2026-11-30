import { create } from 'zustand'
import { devtools } from 'zustand/middleware'
import type { ConfigItemKind, LiveItems, PendingSecret } from '@/lib/configImport'
import { secretIsSet } from '@/lib/configImport'

/**
 * Secrets a config restore left unset (studio#266, OL-79b), kept in this
 * browser so a production that uses one of those items warns before it is
 * activated. An entry goes once the item's live marker (`streamKeySet`,
 * `secretKeySet`, …) says the secret is set, or once the operator decides to
 * do without it (`dismiss`, studio#269: an SRT item run without a passphrase);
 * see `productionMissingSecrets`.
 */
export const PENDING_SECRETS_KEY = 'openlive.pendingSecrets.v1'

const KINDS: ReadonlySet<string> = new Set<ConfigItemKind>(['source', 'gateway', 'storage', 'intercom', 'graphic', 'output', 'recording'])

function isPendingSecret(v: unknown): v is PendingSecret {
  if (typeof v !== 'object' || v === null) return false
  const p = v as Record<string, unknown>
  return typeof p.kind === 'string' && KINDS.has(p.kind) && typeof p.id === 'string' && typeof p.name === 'string'
    && Array.isArray(p.fields) && p.fields.every((f) => typeof f === 'string')
}

export function loadPendingSecrets(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): PendingSecret[] {
  try {
    const raw = storage?.getItem(PENDING_SECRETS_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(isPendingSecret) : []
  } catch {
    return []
  }
}

function savePendingSecrets(items: readonly PendingSecret[]): void {
  try {
    if (items.length === 0) globalThis.localStorage?.removeItem(PENDING_SECRETS_KEY)
    else globalThis.localStorage?.setItem(PENDING_SECRETS_KEY, JSON.stringify(items))
  } catch {
    // Storage full or blocked: the warning just does not survive a reload.
  }
}

/** `next` merged into `current`: one entry per item, fields unioned. */
export function mergePendingSecrets(current: readonly PendingSecret[], next: readonly PendingSecret[]): PendingSecret[] {
  const out = current.map((p) => ({ ...p, fields: [...p.fields] }))
  for (const n of next) {
    if (n.fields.length === 0) continue
    const hit = out.find((p) => p.kind === n.kind && p.id === n.id)
    if (hit) {
      hit.name = n.name
      for (const f of n.fields) if (!hit.fields.includes(f)) hit.fields.push(f)
    } else {
      out.push({ ...n, fields: [...n.fields] })
    }
  }
  return out
}

/** Entries without the fields the live data says are set now. Fields it cannot tell about stay. */
export function prunePendingSecrets(current: readonly PendingSecret[], live: LiveItems): PendingSecret[] {
  return current
    .map((p) => ({ ...p, fields: p.fields.filter((f) => secretIsSet(p.kind, p.id, f, live) !== true) }))
    .filter((p) => p.fields.length > 0)
}

const family = (k: ConfigItemKind): ConfigItemKind => (k === 'recording' ? 'output' : k)
const sameItem = (p: PendingSecret, kind: ConfigItemKind, id: string) => family(p.kind) === family(kind) && p.id === id

/**
 * Entries without `field` of one item: the operator decided it (studio#269,
 * e.g. an SRT item run without a passphrase), so it is no longer pending even
 * though the live data cannot say it is set. An output and a recording output
 * share their ids, so either kind matches the other.
 */
export function dismissPendingSecret(current: readonly PendingSecret[], kind: ConfigItemKind, id: string, field: string): PendingSecret[] {
  return current
    .map((p) => (sameItem(p, kind, id) ? { ...p, fields: p.fields.filter((f) => f !== field) } : p))
    .filter((p) => p.fields.length > 0)
}

/** Whether `field` of the item is still pending in `items`. */
export function hasPendingSecret(items: readonly PendingSecret[], kind: ConfigItemKind, id: string, field: string): boolean {
  return items.some((p) => sameItem(p, kind, id) && p.fields.includes(field))
}

interface PendingSecretsState {
  items: PendingSecret[]
  add: (items: readonly PendingSecret[]) => void
  prune: (live: LiveItems) => void
  /** Drops one field of one item (the operator's decision), and persists it. */
  dismiss: (kind: ConfigItemKind, id: string, field: string) => void
}

export const usePendingSecretsStore = create<PendingSecretsState>()(
  devtools(
    (set, get) => ({
      items: loadPendingSecrets(),
      add: (items) => {
        const next = mergePendingSecrets(get().items, items)
        savePendingSecrets(next)
        set({ items: next })
      },
      prune: (live) => {
        const current = get().items
        const next = prunePendingSecrets(current, live)
        if (next.length === current.length && next.every((p, i) => p.fields.length === current[i]!.fields.length)) return
        savePendingSecrets(next)
        set({ items: next })
      },
      dismiss: (kind, id, field) => {
        const current = get().items
        const next = dismissPendingSecret(current, kind, id, field)
        if (next.length === current.length && next.every((p, i) => p.fields.length === current[i]!.fields.length)) return
        savePendingSecrets(next)
        set({ items: next })
      },
    }),
    { name: 'pendingSecrets' },
  ),
)
