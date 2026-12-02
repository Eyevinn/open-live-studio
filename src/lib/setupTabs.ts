// ─── Setup tab links (OL-83 §8.2) ────────────────────────────────────────────
// The OL-81 `TAMS` tab is gone: a TAMS gateway is now a storage connection of
// `kind: 'tams'` on the Storage tab. Old links (`/setup?tab=tams`, optionally
// with `&edit=<id>`) open Storage instead, keeping `edit` so the restore
// summary's "needs a secret" links still open the right dialog.

/** Tabs that no longer exist, and the tab that replaced each. */
const RENAMED_TABS: Readonly<Record<string, string>> = {
  tams: 'storage',
}

/**
 * The query to `replace` the current one with when `tab` names a removed
 * tab, or null when nothing needs rewriting. Every other parameter (`edit`,
 * `production`, …) is kept as it is.
 */
export function legacyTabRedirect(params: URLSearchParams): URLSearchParams | null {
  const tab = params.get('tab')
  const target = tab !== null ? RENAMED_TABS[tab] : undefined
  if (!target) return null
  const next = new URLSearchParams(params)
  next.set('tab', target)
  return next
}
