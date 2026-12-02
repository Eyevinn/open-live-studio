/**
 * Restore an Open Live config file (studio#266, OL-79b). The backend does the
 * work (open-live#638 / #639, OL-78b/c, `docs/openapi.yaml`):
 *
 *   POST /api/v1/config/import/plan    dry run: one line per item in the file
 *   POST /api/v1/config/import/apply   do it, all or nothing
 *
 * Studio reads the file, shows the plan, collects a choice per conflict and
 * sends it to apply. Nothing changes before apply. Secrets are never in the
 * file: apply lists the items created without theirs (`needsSecret`), and they
 * are set afterwards through each item's own endpoint. The ones this browser
 * still knows about are kept (see `pendingSecrets`) so a production that uses
 * one warns before activation.
 */

import { ApiError } from './api'
import type { ConfigFile } from './configFile'
import { passphraseOf } from './srt'

// ---------------------------------------------------------------------------
// Contract (open-live `docs/openapi.yaml`, ConfigImportPlan / ConfigImportApply*)
// ---------------------------------------------------------------------------

export type ConfigItemKind = 'source' | 'gateway' | 'storage' | 'intercom' | 'graphic' | 'output' | 'recording'
export type PlanItemStatus = 'new' | 'identical' | 'conflict' | 'invalid'

export interface PlanItem {
  kind: ConfigItemKind
  ref: string
  /** The item's name (intercom, which has none: its URL). */
  name: string
  status: PlanItemStatus
  /** `identical` / `conflict`: the matching item on this instance. */
  existingId?: string
  /** `conflict` only, in file field names (`url`, `rtmp.ingestUrl`, …). */
  differingFields?: string[]
  /** `invalid` only. */
  reason?: string
  /** Secret fields to enter after apply (`passphrase`, `rtmp.streamKey`, …). */
  needsSecret?: string[]
}

export interface PlanProduction {
  ref: string
  name: string
  nameTaken: boolean
  existingId?: string
  /** Whether the production with the same name is activating or active. */
  existingActive?: boolean
}

export interface ConfigImportPlan {
  warnings: string[]
  items: PlanItem[]
  /** Production files only. */
  production?: PlanProduction
}

export type Resolution = 'keepExisting' | 'replace' | 'keepBoth'
export type ProductionMode = 'new' | 'replace'

export interface ConfigImportApplyRequest {
  file: ConfigFile
  resolutions?: Record<string, Resolution>
  production?: { mode: ProductionMode; targetId?: string }
}

export interface ApplyEntry {
  kind: ConfigItemKind | 'production'
  ref: string
  id?: string
  name?: string
}

export interface NeedsSecretEntry {
  kind: ConfigItemKind
  id: string
  fields: string[]
}

export interface ConfigImportApplyResult {
  created: ApplyEntry[]
  reused: ApplyEntry[]
  replaced: ApplyEntry[]
  renamed: ApplyEntry[]
  skipped: ApplyEntry[]
  refMap: Record<string, string>
  needsSecret: NeedsSecretEntry[]
}

// ---------------------------------------------------------------------------
// Reading the file
// ---------------------------------------------------------------------------

/** Larger than any real config file; refuses a mis-picked video file before it is read. */
export const MAX_CONFIG_FILE_BYTES = 10 * 1024 * 1024

export const NOT_A_CONFIG_FILE =
  'This is not an Open Live configuration file. Pick a file saved with "Save configuration" or a production\'s "Save to file" (*.openlive.json).'

export type ParsedConfigFile = { ok: true; file: ConfigFile } | { ok: false; message: string }

/**
 * Check what Studio can check without asking the server: that the text is a
 * JSON object with `format: "open-live-config"`. The server checks the rest
 * (schema version, kind, items) in the plan and answers 400 with a message
 * that names the problem, so a newer file is refused by the server that knows
 * which versions it reads.
 */
export function parseConfigFileText(text: string): ParsedConfigFile {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, message: `${NOT_A_CONFIG_FILE} (The file is not valid JSON.)` }
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, message: NOT_A_CONFIG_FILE }
  if ((raw as { format?: unknown }).format !== 'open-live-config') return { ok: false, message: NOT_A_CONFIG_FILE }
  return { ok: true, file: raw as ConfigFile }
}

/** Read a picked or dropped file. */
export async function readConfigFile(file: Blob): Promise<ParsedConfigFile> {
  if (file.size > MAX_CONFIG_FILE_BYTES) return { ok: false, message: `${NOT_A_CONFIG_FILE} (The file is larger than 10 MB.)` }
  let text: string
  try {
    text = await file.text()
  } catch {
    return { ok: false, message: 'Could not read the file.' }
  }
  return parseConfigFileText(text)
}

// ---------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------

/** Plan order of the kinds, as the file sections are listed in Setup. */
export const KIND_ORDER: readonly ConfigItemKind[] = ['source', 'gateway', 'storage', 'intercom', 'graphic', 'output', 'recording']

export const KIND_LABELS: Record<ConfigItemKind, string> = {
  source: 'Sources',
  gateway: 'Gateways',
  storage: 'Storage',
  intercom: 'Intercom',
  graphic: 'Graphics',
  output: 'Outputs',
  recording: 'Recording outputs',
}

export const STATUS_LABELS: Record<PlanItemStatus, string> = {
  new: 'New',
  identical: 'Same, will reuse',
  conflict: 'Conflict',
  invalid: 'Invalid',
}

export const RESOLUTION_LABELS: Record<Resolution, string> = {
  keepExisting: 'Keep existing',
  replace: 'Replace',
  keepBoth: 'Keep both',
}

/** Plan items grouped by kind, in `KIND_ORDER`; empty kinds left out. */
export function groupByKind(items: readonly PlanItem[]): Array<{ kind: ConfigItemKind; items: PlanItem[] }> {
  return KIND_ORDER
    .map((kind) => ({ kind, items: items.filter((i) => i.kind === kind) }))
    .filter((g) => g.items.length > 0)
}

/** Apply refuses (400) a file with an `invalid` item, so Restore is off while there is one. */
export function hasInvalid(plan: ConfigImportPlan): boolean {
  return plan.items.some((i) => i.status === 'invalid')
}

/**
 * Choices a conflict offers. The intercom connection is a single item, so it
 * cannot be kept twice (apply answers `keepBoth` for it with 400).
 */
export function resolutionChoices(item: Pick<PlanItem, 'kind'>): Resolution[] {
  return item.kind === 'intercom' ? ['keepExisting', 'replace'] : ['keepExisting', 'replace', 'keepBoth']
}

/** What Replace is refused for, as apply would refuse it (409); `null` when it is allowed. */
export interface ActiveUse {
  sourceIds: ReadonlySet<string>
  outputIds: ReadonlySet<string>
}

export const REPLACE_ACTIVE_ITEM_REASON =
  'Used by a production that is activating or live. Deactivate it first, or keep both.'
export const REPLACE_ACTIVE_PRODUCTION_REASON =
  'That production is activating or live. Deactivate it first, or restore as a new production.'

/** The ids of sources and outputs an activating or active production uses. */
export function activeUse(
  productions: ReadonlyArray<{
    status: string
    sources?: ReadonlyArray<{ sourceId: string }>
    outputAssignments?: ReadonlyArray<{ outputId: string }>
  }>,
): ActiveUse {
  const sourceIds = new Set<string>()
  const outputIds = new Set<string>()
  for (const p of productions) {
    if (p.status !== 'active' && p.status !== 'activating') continue
    for (const s of p.sources ?? []) sourceIds.add(s.sourceId)
    for (const o of p.outputAssignments ?? []) outputIds.add(o.outputId)
  }
  return { sourceIds, outputIds }
}

/** Why Replace is greyed out for this conflict, or `null`. */
export function replaceBlockedReason(item: PlanItem, use: ActiveUse): string | null {
  if (!item.existingId) return null
  if (item.kind === 'source' && use.sourceIds.has(item.existingId)) return REPLACE_ACTIVE_ITEM_REASON
  if ((item.kind === 'output' || item.kind === 'recording') && use.outputIds.has(item.existingId)) return REPLACE_ACTIVE_ITEM_REASON
  return null
}

/** Every conflict starts as Keep existing (the backend's default too). */
export function defaultResolutions(plan: ConfigImportPlan): Record<string, Resolution> {
  const out: Record<string, Resolution> = {}
  for (const item of plan.items) if (item.status === 'conflict') out[item.ref] = 'keepExisting'
  return out
}

/**
 * "Apply the same choice to all conflicts" for one kind. A choice a conflict
 * does not offer (Keep both for intercom, Replace where it is blocked) leaves
 * that conflict as it was.
 */
export function applyToKind(
  resolutions: Record<string, Resolution>,
  plan: ConfigImportPlan,
  kind: ConfigItemKind,
  choice: Resolution,
  use: ActiveUse = { sourceIds: new Set(), outputIds: new Set() },
): Record<string, Resolution> {
  const next = { ...resolutions }
  for (const item of plan.items) {
    if (item.kind !== kind || item.status !== 'conflict') continue
    if (!resolutionChoices(item).includes(choice)) continue
    if (choice === 'replace' && replaceBlockedReason(item, use)) continue
    next[item.ref] = choice
  }
  return next
}

/** The apply body: the file as read, the choice for each conflict, and the production mode. */
export function buildApplyRequest(
  file: ConfigFile,
  plan: ConfigImportPlan,
  resolutions: Record<string, Resolution>,
  productionMode: ProductionMode,
): ConfigImportApplyRequest {
  const chosen: Record<string, Resolution> = {}
  for (const item of plan.items) {
    if (item.status === 'conflict') chosen[item.ref] = resolutions[item.ref] ?? 'keepExisting'
  }
  const body: ConfigImportApplyRequest = { file }
  if (Object.keys(chosen).length > 0) body.resolutions = chosen
  if (plan.production) {
    body.production = productionMode === 'replace' && plan.production.existingId
      ? { mode: 'replace', targetId: plan.production.existingId }
      : { mode: 'new' }
  }
  return body
}

// ---------------------------------------------------------------------------
// Secrets
// ---------------------------------------------------------------------------

const SECRET_LABELS: Record<string, string> = {
  passphrase: 'SRT passphrase',
  'auth.header.value': 'header credential',
  secretKey: 'secret key',
  'rtmp.streamKey': 'stream key',
  apiKey: 'manager API key',
  whipKey: 'WHIP key',
  token: 'gateway token',
}

/**
 * A secret field said plainly. `token` is the ingest gateway's minted token,
 * except on a storage item, where it is a TAMS gateway's static token
 * (OL-82 §6: a `tams` storage item with `secretSet` needs `token`).
 */
export function secretLabel(field: string, kind?: ConfigItemKind): string {
  if (kind === 'storage' && field === 'token') return 'TAMS gateway token'
  return SECRET_LABELS[field] ?? field
}

/**
 * Secrets the restore dialog can take before apply and set right after it,
 * through the item's own endpoint. The rest are set in the item's edit dialog:
 * an SRT passphrase lives in the address the server may have just changed
 * (a taken port is replaced), the intercom keys go with the whole connection,
 * and a gateway token is minted, not typed.
 */
export function canEnterNow(kind: ConfigItemKind, field: string): boolean {
  return (
    (field === 'rtmp.streamKey' && kind === 'output') ||
    (field === 'secretKey' && kind === 'storage') ||
    (field === 'auth.header.value' && kind === 'source')
  )
}

/**
 * Whether the operator may decide to do without the secret (studio#269): an
 * SRT passphrase is optional (no passphrase = no SRT encryption), so a blank
 * one is a valid choice rather than a secret still to set.
 */
export function canRunWithout(kind: ConfigItemKind, field: string): boolean {
  return field === 'passphrase' && (kind === 'source' || kind === 'output')
}

/** Where an item's secret is set: its Setup tab, with its edit dialog open where Setup has one. */
export function editLink(kind: ConfigItemKind, id: string): string {
  const edit = `&edit=${encodeURIComponent(id)}`
  switch (kind) {
    case 'source': return `/setup?tab=sources${edit}`
    case 'output':
    case 'recording': return `/setup?tab=outputs${edit}`
    case 'storage': return `/setup?tab=storage${edit}`
    case 'intercom': return '/setup?tab=intercom'
    case 'gateway': return '/setup?tab=gateways'
    case 'graphic': return '/setup?tab=graphics'
  }
}

/** The name of an applied item: from the apply result, else from the plan line of a ref that maps to it. */
export function appliedName(result: ConfigImportApplyResult, plan: ConfigImportPlan, id: string): string {
  for (const list of [result.created, result.replaced, result.reused, result.skipped]) {
    const hit = list.find((e) => e.id === id && e.name)
    if (hit?.name) return hit.name
  }
  const ref = Object.keys(result.refMap).find((r) => result.refMap[r] === id)
  return plan.items.find((i) => i.ref === ref)?.name ?? id
}

/** Refs the server mapped to `id` (more than one when two conflicts were kept as the same item). */
export function refsFor(result: ConfigImportApplyResult, id: string): string[] {
  return Object.keys(result.refMap).filter((r) => result.refMap[r] === id)
}

/** A secret still to set, as kept by this browser after a restore. */
export interface PendingSecret {
  kind: ConfigItemKind
  id: string
  name: string
  fields: string[]
}

/** What the live markers say about the items (the stores' data). */
export interface LiveItems {
  sources: ReadonlyArray<{ id: string; address?: string; auth?: { header?: { valueSet?: boolean } } }>
  outputs: ReadonlyArray<{ id: string; url?: string; rtmp?: { streamKeySet: boolean } }>
  /** S3 connections carry `secretKeySet`; TAMS gateways `tokenSet` (OL-82 §3.1). */
  storage: ReadonlyArray<{ id: string; secretKeySet?: boolean; tokenSet?: boolean }>
  intercom?: { tokenSet: boolean; whipKeySet: boolean } | null
}

/**
 * Whether the live data says `field` of the item is set now
 * (`streamKeySet`, `secretKeySet`, `header.valueSet`, a masked `passphrase=`
 * in the address, the intercom `tokenSet` / `whipKeySet`). `null` when it
 * cannot tell: the item is not loaded, or it is a gateway token.
 */
export function secretIsSet(kind: ConfigItemKind, id: string, field: string, live: LiveItems): boolean | null {
  switch (kind) {
    case 'source': {
      const s = live.sources.find((x) => x.id === id)
      if (!s) return null
      if (field === 'passphrase') return passphraseOf(s.address ?? '') !== null
      if (field === 'auth.header.value') return s.auth?.header?.valueSet === true
      return null
    }
    case 'output':
    case 'recording': {
      const o = live.outputs.find((x) => x.id === id)
      if (!o) return null
      if (field === 'rtmp.streamKey') return o.rtmp?.streamKeySet === true
      if (field === 'passphrase') return passphraseOf(o.url ?? '') !== null
      return null
    }
    case 'storage': {
      const c = live.storage.find((x) => x.id === id)
      if (!c) return null
      if (field === 'secretKey') return c.secretKeySet === true
      if (field === 'token') return c.tokenSet === true
      return null
    }
    case 'intercom': {
      if (!live.intercom) return null
      if (field === 'apiKey') return live.intercom.tokenSet
      if (field === 'whipKey') return live.intercom.whipKeySet
      return null
    }
    default:
      return null
  }
}

/** A production's item still missing a secret, for the pre-activation warning. */
export interface MissingSecret {
  kind: ConfigItemKind
  id: string
  name: string
  fields: string[]
}

/**
 * The items a production uses that still miss a secret: those a restore in
 * this browser left without one and whose live marker still says unset, plus
 * any assigned RTMP output with no stream key (it cannot publish without one,
 * whoever restored it). The storage connection of a recording or `tams`
 * output counts as used (a TAMS gateway's token, OL-83 §8.6). Items not
 * loaded yet are left out rather than guessed.
 */
export function productionMissingSecrets(
  production: {
    sources: ReadonlyArray<{ sourceId: string }>
    outputAssignments?: ReadonlyArray<{ outputId: string }>
  },
  pending: readonly PendingSecret[],
  live: LiveItems & {
    outputs: ReadonlyArray<{ id: string; name: string; outputType?: string; url?: string; rtmp?: { streamKeySet: boolean }; connectionId?: string }>
  },
): MissingSecret[] {
  const sourceIds = new Set(production.sources.map((s) => s.sourceId))
  const outputIds = new Set((production.outputAssignments ?? []).map((o) => o.outputId))
  const storageIds = new Set<string>()
  for (const o of live.outputs) {
    if (outputIds.has(o.id) && (o.outputType === 'recording' || o.outputType === 'tams') && o.connectionId) storageIds.add(o.connectionId)
  }
  const uses = (kind: ConfigItemKind, id: string) =>
    kind === 'source' ? sourceIds.has(id)
      : kind === 'output' || kind === 'recording' ? outputIds.has(id)
        : kind === 'storage' ? storageIds.has(id)
          : false

  const byKey = new Map<string, MissingSecret>()
  const add = (kind: ConfigItemKind, id: string, name: string, field: string) => {
    const key = `${kind === 'recording' ? 'output' : kind}:${id}`
    const hit = byKey.get(key)
    if (hit) {
      if (!hit.fields.includes(field)) hit.fields.push(field)
    } else {
      byKey.set(key, { kind, id, name, fields: [field] })
    }
  }

  for (const p of pending) {
    if (!uses(p.kind, p.id)) continue
    for (const field of p.fields) {
      if (secretIsSet(p.kind, p.id, field, live) === false) add(p.kind, p.id, p.name, field)
    }
  }
  for (const o of live.outputs) {
    if (outputIds.has(o.id) && o.outputType === 'rtmp' && o.rtmp && !o.rtmp.streamKeySet) add('output', o.id, o.name, 'rtmp.streamKey')
  }
  return [...byKey.values()]
}

/** The warning line for a production about to be activated. */
export function missingSecretsMessage(missing: readonly MissingSecret[]): string {
  const parts = missing.map((m) => `${m.name} (${m.fields.map((f) => secretLabel(f, m.kind)).join(', ')})`)
  return `Set before going live: ${parts.join('; ')}.`
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** The backend message without a trailing full stop, so a sentence can follow it. */
function bare(message: string): string {
  return message.trim().replace(/[.\s]+$/, '')
}

/**
 * A `400` that already says what is wrong with the file and what to do
 * ("This file has schemaVersion 2, … Update Open Live to import it.", or an
 * OL-81 development build's TAMS layout, OL-82 §6: "This file uses the TAMS
 * layout … Export it again from this version.") is shown as the server wrote it.
 *
 * The "This file" prefix is a server contract: open-live's `400` messages for
 * schemaVersion and the OL-81 layout refusal start with it. Editing either
 * backend message must keep the prefix, or the Studio wraps it a second time.
 */
function isWholeFileMessage(message: string): boolean {
  return /^This file\b/.test(message.trim())
}

/** A failed plan, said plainly. Nothing changed: the plan only reads. */
export function planErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 400) {
      return isWholeFileMessage(err.message) ? err.message.trim() : `This file can't be restored: ${bare(err.message)}.`
    }
    if (err.status === 503) return 'The server could not read its configuration from the database (503). Nothing was changed. Try again in a moment.'
    return `Could not check the file (${err.status}): ${bare(err.message)}. Nothing was changed.`
  }
  return 'Could not reach the server to check the file. Nothing was changed.'
}

/** A failed apply, said plainly. Every status except 500 means nothing changed. */
export function applyErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 400: return `The server refused the restore: ${bare(err.message)}. Nothing was changed.`
      case 404: return 'The production to replace no longer exists. Nothing was changed; check the file again.'
      case 409: return `${bare(err.message)}. Nothing was changed. Deactivate the production that uses it, or choose Keep existing / Keep both.`
      case 422: return `${bare(err.message)}. Nothing was changed.`
      case 500: return `The restore failed and could not be fully undone: ${bare(err.message)}. Check the items it names.`
      case 503: return 'The server could not finish the restore and undid it (503). Nothing was changed. Try again in a moment.'
      default: return `The restore failed (${err.status}): ${bare(err.message)}.`
    }
  }
  return 'Lost contact with the server during the restore. It may still have finished; refresh and check before trying again.'
}
