/**
 * "Restore from file" (studio#266, OL-79b): pick or drop a config file, see
 * the plan, choose what happens to each conflict, restore, see the summary.
 * Nothing changes on the server until Restore is pressed; see
 * `@/lib/configImport` for the contract.
 */
import { useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { inputCls, selectCls } from '@/components/ui/ProductionConfigFields'
import { cn } from '@/lib/cn'
import { configFileApi, outputsApi, sourcesApi, storageConnectionsApi, ApiError } from '@/lib/api'
import type { ConfigFile } from '@/lib/configFile'
import {
  KIND_LABELS,
  REPLACE_ACTIVE_PRODUCTION_REASON,
  RESOLUTION_LABELS,
  STATUS_LABELS,
  activeUse,
  appliedName,
  applyErrorMessage,
  applyToKind,
  buildApplyRequest,
  canEnterNow,
  canRunWithout,
  defaultResolutions,
  editLink,
  groupByKind,
  hasInvalid,
  planErrorMessage,
  readConfigFile,
  refsFor,
  replaceBlockedReason,
  resolutionChoices,
  secretLabel,
  type ActiveUse,
  type ApplyEntry,
  type ConfigImportApplyResult,
  type ConfigImportPlan,
  type ConfigItemKind,
  type PlanItem,
  type ProductionMode,
  type Resolution,
} from '@/lib/configImport'
import { useProductionsStore } from '@/store/productions.store'
import { useSourcesStore } from '@/store/sources.store'
import { useOutputsStore } from '@/store/outputs.store'
import { useGraphicsStore } from '@/store/graphics.store'
import { useStorageStore } from '@/store/storage.store'
import { useGatewaysStore } from '@/store/gateways.store'
import { useIntercomConnectionStore } from '@/store/intercomConnection.store'
import { usePendingSecretsStore } from '@/store/pendingSecrets.store'

/** A secret still to set after the restore; `error` when typing it in the dialog did not take. */
interface SecretLeft {
  kind: ConfigItemKind
  id: string
  name: string
  fields: string[]
  error?: string
}

type Step =
  | { kind: 'pick'; reading: boolean; error: string | null }
  | { kind: 'plan'; file: ConfigFile; fileName: string; plan: ConfigImportPlan }
  | { kind: 'done'; result: ConfigImportApplyResult; secrets: SecretLeft[] }

const STATUS_CLASS: Record<PlanItem['status'], string> = {
  new: 'text-emerald-400',
  identical: 'text-[--color-text-muted]',
  conflict: 'text-amber-400',
  invalid: 'text-red-400',
}

/** Set one typed secret through the item's own endpoint. */
async function setSecret(kind: ConfigItemKind, id: string, field: string, value: string): Promise<void> {
  if (kind === 'output' && field === 'rtmp.streamKey') await outputsApi.setStreamKey(id, value)
  else if (kind === 'storage' && field === 'secretKey') await storageConnectionsApi.update(id, { secretKey: value })
  else if (kind === 'source' && field === 'auth.header.value') await sourcesApi.rotateAuth(id, value)
  else throw new Error(`cannot set ${field} here`)
}

/** Re-read everything a restore can touch, so the pages show it at once. */
function refreshStores(): void {
  void useProductionsStore.getState().fetchAll()
  void useSourcesStore.getState().fetchAll()
  void useOutputsStore.getState().fetchAll()
  void useGraphicsStore.getState().fetchAll()
  void useStorageStore.getState().fetchAll()
  void useGatewaysStore.getState().fetchAll()
  void useIntercomConnectionStore.getState().fetchStatus()
}

export function RestoreConfigDialog({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState<Step>({ kind: 'pick', reading: false, error: null })
  const productions = useProductionsStore((s) => s.productions)
  const use = activeUse(productions)

  async function choose(file: File | undefined) {
    if (!file) return
    setStep({ kind: 'pick', reading: true, error: null })
    const parsed = await readConfigFile(file)
    if (!parsed.ok) {
      setStep({ kind: 'pick', reading: false, error: parsed.message })
      return
    }
    try {
      const plan = await configFileApi.planImport(parsed.file)
      setStep({ kind: 'plan', file: parsed.file, fileName: file.name, plan })
    } catch (err) {
      setStep({ kind: 'pick', reading: false, error: planErrorMessage(err) })
    }
  }

  if (step.kind === 'pick') {
    return <PickStep reading={step.reading} error={step.error} onFile={(f) => void choose(f)} onClose={onClose} />
  }
  if (step.kind === 'plan') {
    return (
      <PlanStep
        key={step.fileName}
        file={step.file}
        fileName={step.fileName}
        plan={step.plan}
        use={use}
        onBack={() => setStep({ kind: 'pick', reading: false, error: null })}
        onClose={onClose}
        onDone={(result, secrets) => setStep({ kind: 'done', result, secrets })}
      />
    )
  }
  return <SummaryStep result={step.result} secrets={step.secrets} onClose={onClose} />
}

// ---------------------------------------------------------------------------
// 1. Pick a file
// ---------------------------------------------------------------------------

function PickStep({ reading, error, onFile, onClose }: {
  reading: boolean
  error: string | null
  onFile: (file: File | undefined) => void
  onClose: () => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setOver(false)
    if (!reading) onFile(e.dataTransfer.files[0])
  }

  return (
    <Modal
      open
      title="Restore from file"
      onClose={onClose}
      className="max-w-md"
      footer={<div className="flex justify-end"><Button variant="ghost" onClick={onClose}>Cancel</Button></div>}
    >
      <div className="flex flex-col gap-3 text-sm">
        <div
          data-testid="restore-drop-zone"
          onDragOver={(e) => { e.preventDefault(); setOver(true) }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          className={cn(
            'flex flex-col items-center gap-2 rounded border border-dashed px-4 py-6 text-center',
            over ? 'border-orange-500 bg-orange-500/5' : 'border-[--color-border-strong]',
          )}
        >
          <p className="text-[--color-text-secondary]">Drop an Open Live configuration file here</p>
          <p className="text-xs text-[--color-text-muted]">or</p>
          <Button size="sm" variant="active" disabled={reading} onClick={() => inputRef.current?.click()}>
            {reading ? 'Checking…' : 'Choose file'}
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".json,application/json"
            aria-label="Configuration file"
            className="hidden"
            onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = '' }}
          />
        </div>
        <p className="text-xs text-[--color-text-muted]">
          You will see what the file would change before anything is changed.
        </p>
        {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// 2. The plan
// ---------------------------------------------------------------------------

function PlanStep({ file, fileName, plan, use, onBack, onClose, onDone }: {
  file: ConfigFile
  fileName: string
  plan: ConfigImportPlan
  use: ActiveUse
  onBack: () => void
  onClose: () => void
  onDone: (result: ConfigImportApplyResult, secrets: SecretLeft[]) => void
}) {
  const [resolutions, setResolutions] = useState<Record<string, Resolution>>(() => defaultResolutions(plan))
  const [productionMode, setProductionMode] = useState<ProductionMode>('new')
  const [secrets, setSecrets] = useState<Record<string, string>>({})
  /** `<ref>:passphrase` keys of SRT items the operator runs without a passphrase (studio#269). */
  const [noSecret, setNoSecret] = useState<Record<string, boolean>>({})
  const [applying, setApplying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const addPending = usePendingSecretsStore((s) => s.add)

  const invalid = hasInvalid(plan)
  const prod = plan.production
  const replaceProductionBlocked = !!prod?.existingActive

  async function restore() {
    setApplying(true)
    setError(null)
    const mode: ProductionMode = productionMode === 'replace' && !replaceProductionBlocked ? 'replace' : 'new'
    // A Replace that became blocked while the dialog was open shows as Keep existing; send that.
    const effective = { ...resolutions }
    for (const item of plan.items) {
      if (effective[item.ref] === 'replace' && replaceBlockedReason(item, use)) effective[item.ref] = 'keepExisting'
    }
    let result: ConfigImportApplyResult
    try {
      result = await configFileApi.applyImport(buildApplyRequest(file, plan, effective, mode))
    } catch (err) {
      setApplying(false)
      setError(applyErrorMessage(err))
      return
    }
    // Secrets typed in the dialog go to each item's own endpoint now; the
    // ones that did not take stay listed with the reason.
    const left: SecretLeft[] = []
    const handled = new Set<string>()
    async function take(kind: ConfigItemKind, id: string, wanted: readonly string[], refs: readonly string[]): Promise<void> {
      const fields: string[] = []
      const errors: string[] = []
      for (const field of wanted) {
        if (handled.has(`${id}:${field}`)) continue
        handled.add(`${id}:${field}`)
        // Chosen to run without it: decided, so neither set nor listed.
        if (canRunWithout(kind, field) && refs.some((r) => noSecret[`${r}:${field}`])) continue
        const value = canEnterNow(kind, field)
          ? refs.map((r) => secrets[`${r}:${field}`]?.trim()).find((v) => !!v)
          : undefined
        if (!value) { fields.push(field); continue }
        try {
          await setSecret(kind, id, field, value)
        } catch (err) {
          fields.push(field)
          errors.push(`${secretLabel(field, kind)} not set: ${err instanceof ApiError || err instanceof Error ? err.message : 'request failed'}`)
        }
      }
      if (fields.length === 0) return
      const hit = left.find((s) => s.kind === kind && s.id === id)
      if (hit) {
        hit.fields.push(...fields)
        if (errors.length) hit.error = [hit.error, ...errors].filter(Boolean).join('; ')
      } else {
        left.push({ kind, id, name: appliedName(result, plan, id), fields, ...(errors.length ? { error: errors.join('; ') } : {}) })
      }
    }
    for (const entry of result.needsSecret) await take(entry.kind, entry.id, entry.fields, refsFor(result, entry.id))
    // Apply does not list a conflict kept as Keep existing in `needsSecret`
    // (open-live config-import-apply.ts), but the plan's `needsSecret` says
    // the existing item lacks a secret the file has: set what was typed for it
    // on the existing item, and list the rest.
    for (const item of plan.items) {
      if (item.status !== 'conflict' || (effective[item.ref] ?? 'keepExisting') !== 'keepExisting') continue
      const id = result.refMap[item.ref] ?? item.existingId
      if (!id || !item.needsSecret?.length) continue
      await take(item.kind, id, item.needsSecret, refsFor(result, id).concat(item.ref))
    }
    setSecrets({})
    addPending(left.filter((s) => s.kind !== 'gateway' && s.kind !== 'graphic').map(({ kind, id, name, fields }) => ({ kind, id, name, fields })))
    refreshStores()
    onDone(result, left)
  }

  return (
    <Modal
      open
      title="Restore from file"
      onClose={applying ? () => {} : onClose}
      className="max-w-3xl"
      footer={
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" onClick={onBack} disabled={applying}>Choose another file</Button>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose} disabled={applying}>Cancel</Button>
            <Button variant="active" onClick={() => void restore()} disabled={invalid || applying}>
              {applying ? 'Restoring…' : 'Restore'}
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        <p className="text-[--color-text-secondary]">
          <span className="font-mono text-[--color-text-primary]">{fileName}</span>
          {' '}· saved {new Date(file.exportedAt).toLocaleString()} by Open Live {file.openLiveVersion}.
          {' '}Nothing has changed yet.
        </p>

        {plan.warnings.length > 0 && (
          <ul className="text-xs text-amber-400 list-disc pl-4">
            {plan.warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        )}

        {prod && (
          <fieldset className="flex flex-col gap-1.5 rounded border border-[--color-border] p-3">
            <legend className="px-1 text-xs uppercase tracking-wider text-[--color-text-muted]">Production</legend>
            {!prod.nameTaken ? (
              <p className="text-[--color-text-primary]">
                <span className="font-semibold">{prod.name}</span> will be created as a new production.
              </p>
            ) : (
              <>
                <p className="text-[--color-text-primary]">
                  A production named <span className="font-semibold">{prod.name}</span> already exists.
                </p>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="radio" name="production-mode" checked={productionMode === 'new'} onChange={() => setProductionMode('new')} disabled={applying} />
                  Restore as a new production ({prod.name} (restored))
                </label>
                <label className={cn('flex items-center gap-2', replaceProductionBlocked ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer')}>
                  <input
                    type="radio"
                    name="production-mode"
                    checked={productionMode === 'replace' && !replaceProductionBlocked}
                    onChange={() => setProductionMode('replace')}
                    disabled={applying || replaceProductionBlocked}
                  />
                  Replace the settings of the existing production
                </label>
                {replaceProductionBlocked && <p className="text-xs text-[--color-text-muted]">{REPLACE_ACTIVE_PRODUCTION_REASON}</p>}
              </>
            )}
          </fieldset>
        )}

        {plan.items.length === 0 && <p className="text-[--color-text-muted]">The file has no I/O items.</p>}

        {groupByKind(plan.items).map(({ kind, items }) => (
          <KindTable
            key={kind}
            kind={kind}
            items={items}
            resolutions={resolutions}
            secrets={secrets}
            noSecret={noSecret}
            use={use}
            disabled={applying}
            onResolution={(ref, r) => setResolutions((prev) => ({ ...prev, [ref]: r }))}
            onAll={(r) => setResolutions((prev) => applyToKind(prev, plan, kind, r, use))}
            onSecret={(key, v) => setSecrets((prev) => ({ ...prev, [key]: v }))}
            onNoSecret={(key, v) => setNoSecret((prev) => ({ ...prev, [key]: v }))}
          />
        ))}

        {invalid && (
          <p role="alert" className="text-xs text-red-400">
            The file has items that cannot be restored (marked Invalid). Fix or remove them in the file and choose it again.
          </p>
        )}
        {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
      </div>
    </Modal>
  )
}

function KindTable({ kind, items, resolutions, secrets, noSecret, use, disabled, onResolution, onAll, onSecret, onNoSecret }: {
  kind: ConfigItemKind
  items: PlanItem[]
  resolutions: Record<string, Resolution>
  secrets: Record<string, string>
  noSecret: Record<string, boolean>
  use: ActiveUse
  disabled: boolean
  onResolution: (ref: string, r: Resolution) => void
  onAll: (r: Resolution) => void
  onSecret: (key: string, value: string) => void
  onNoSecret: (key: string, value: boolean) => void
}) {
  const conflicts = items.filter((i) => i.status === 'conflict')
  const choicesForAll = resolutionChoices({ kind })
  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[--color-text-muted]">{KIND_LABELS[kind]}</h3>
        {conflicts.length > 1 && (
          <label className="flex items-center gap-2 text-xs text-[--color-text-secondary]">
            Apply the same choice to all {conflicts.length} conflicts
            <select
              aria-label={`Apply the same choice to all ${KIND_LABELS[kind]} conflicts`}
              className={cn(selectCls, 'w-auto py-1 text-xs')}
              value=""
              disabled={disabled}
              onChange={(e) => { if (e.target.value) onAll(e.target.value as Resolution) }}
            >
              <option value="">Choose…</option>
              {choicesForAll.map((r) => <option key={r} value={r}>{RESOLUTION_LABELS[r]}</option>)}
            </select>
          </label>
        )}
      </div>
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-[--color-text-muted]">
            <th className="py-1 pr-3 font-normal">Name</th>
            <th className="py-1 pr-3 font-normal">Status</th>
            <th className="py-1 font-normal">Details</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <PlanRow
              key={item.ref}
              item={item}
              resolution={resolutions[item.ref] ?? 'keepExisting'}
              secrets={secrets}
              noSecret={noSecret}
              blockedReason={item.status === 'conflict' ? replaceBlockedReason(item, use) : null}
              disabled={disabled}
              onResolution={(r) => onResolution(item.ref, r)}
              onSecret={onSecret}
              onNoSecret={onNoSecret}
            />
          ))}
        </tbody>
      </table>
    </section>
  )
}

function PlanRow({ item, resolution, secrets, noSecret, blockedReason, disabled, onResolution, onSecret, onNoSecret }: {
  item: PlanItem
  resolution: Resolution
  secrets: Record<string, string>
  noSecret: Record<string, boolean>
  blockedReason: string | null
  disabled: boolean
  onResolution: (r: Resolution) => void
  onSecret: (key: string, value: string) => void
  onNoSecret: (key: string, value: boolean) => void
}) {
  const needs = item.status === 'invalid' ? [] : (item.needsSecret ?? [])
  return (
    <tr className="border-t border-[--color-border] align-top" data-testid={`plan-row-${item.ref}`}>
      <td className="py-1.5 pr-3 text-[--color-text-primary] break-all">{item.name}</td>
      <td className={cn('py-1.5 pr-3 whitespace-nowrap font-medium', STATUS_CLASS[item.status])}>{STATUS_LABELS[item.status]}</td>
      <td className="py-1.5 flex flex-col gap-1.5">
        {item.status === 'invalid' && <span className="text-red-400">{item.reason ?? 'Fails validation.'}</span>}
        {item.status === 'conflict' && (
          <>
            {item.differingFields && item.differingFields.length > 0 ? (
              <span className="text-[--color-text-secondary]">
                Differs in: <span className="font-mono">{item.differingFields.join(', ')}</span>
              </span>
            ) : (
              <span className="text-[--color-text-secondary]">Another item has the same name.</span>
            )}
            <select
              aria-label={`Choice for ${item.name}`}
              className={cn(selectCls, 'w-auto py-1 text-xs')}
              value={resolution === 'replace' && blockedReason ? 'keepExisting' : resolution}
              disabled={disabled}
              onChange={(e) => onResolution(e.target.value as Resolution)}
            >
              {resolutionChoices(item).map((r) => (
                <option key={r} value={r} disabled={r === 'replace' && !!blockedReason}>
                  {RESOLUTION_LABELS[r]}{r === 'replace' && blockedReason ? ' (in use)' : ''}
                </option>
              ))}
            </select>
            {blockedReason && <span className="text-[--color-text-muted]">Replace: {blockedReason}</span>}
          </>
        )}
        {needs.map((field) => {
          const key = `${item.ref}:${field}`
          return canEnterNow(item.kind, field) ? (
            <label key={field} className="flex flex-col gap-0.5 text-[--color-text-secondary]">
              Needs a {secretLabel(field, item.kind)}: type it now, or set it later
              <input
                type="password"
                autoComplete="off"
                aria-label={`${secretLabel(field, item.kind)} for ${item.name}`}
                className={cn(inputCls, 'py-1 text-xs')}
                value={secrets[key] ?? ''}
                disabled={disabled}
                onChange={(e) => onSecret(key, e.target.value)}
              />
            </label>
          ) : canRunWithout(item.kind, field) ? (
            <div key={field} className="flex flex-col gap-0.5 text-[--color-text-secondary]">
              <span>Needs a {secretLabel(field, item.kind)}: set it after the restore in its edit dialog, or run without one.</span>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  aria-label={`Run ${item.name} without ${secretLabel(field, item.kind)}`}
                  checked={noSecret[key] ?? false}
                  disabled={disabled}
                  onChange={(e) => onNoSecret(key, e.target.checked)}
                />
                Run without passphrase (no SRT encryption)
              </label>
            </div>
          ) : (
            <span key={field} className="text-[--color-text-secondary]">
              Needs a {secretLabel(field, item.kind)}: set it after the restore in its edit dialog.
            </span>
          )
        })}
      </td>
    </tr>
  )
}

// ---------------------------------------------------------------------------
// 3. Summary
// ---------------------------------------------------------------------------

const ENTRY_KIND_LABELS: Record<ApplyEntry['kind'], string> = {
  source: 'Source',
  gateway: 'Gateway',
  storage: 'Storage',
  intercom: 'Intercom',
  graphic: 'Graphic',
  output: 'Output',
  recording: 'Recording output',
  production: 'Production',
}

function EntryList({ title, entries }: { title: string; entries: ApplyEntry[] }) {
  if (entries.length === 0) return null
  return (
    <section>
      <h3 className="text-xs font-semibold uppercase tracking-wider text-[--color-text-muted]">{title} ({entries.length})</h3>
      <ul className="mt-1 flex flex-col gap-0.5">
        {entries.map((e) => (
          <li key={`${e.kind}:${e.ref}`} className="text-[--color-text-primary]">
            <span className="text-[--color-text-muted]">{ENTRY_KIND_LABELS[e.kind]}:</span> {e.name ?? e.ref}
          </li>
        ))}
      </ul>
    </section>
  )
}

function SummaryStep({ result, secrets: left, onClose }: {
  result: ConfigImportApplyResult
  secrets: SecretLeft[]
  onClose: () => void
}) {
  const dismissPending = usePendingSecretsStore((s) => s.dismiss)
  // Fields the operator chose to run without here (studio#269), as `<kind>:<id>:<field>`.
  const [without, setWithout] = useState<ReadonlySet<string>>(() => new Set())
  const secrets = left
    .map((s) => ({ ...s, fields: s.fields.filter((f) => !without.has(`${s.kind}:${s.id}:${f}`)) }))
    .filter((s) => s.fields.length > 0)
  function runWithout(kind: ConfigItemKind, id: string, field: string) {
    dismissPending(kind, id, field)
    setWithout((prev) => new Set(prev).add(`${kind}:${id}:${field}`))
  }
  // `created` includes the renamed items; list those once, under Renamed.
  const renamed = new Set(result.renamed.map((e) => `${e.kind}:${e.ref}`))
  const created = result.created.filter((e) => !renamed.has(`${e.kind}:${e.ref}`))
  return (
    <Modal
      open
      title="Restore complete"
      onClose={onClose}
      className="max-w-lg"
      footer={<div className="flex justify-end"><Button variant="active" onClick={onClose}>Done</Button></div>}
    >
      <div className="flex flex-col gap-3 text-sm">
        <EntryList title="Created" entries={created} />
        <EntryList title="Created under a new name" entries={result.renamed} />
        <EntryList title="Replaced" entries={result.replaced} />
        <EntryList title="Reused (already the same)" entries={result.reused} />
        <EntryList title="Skipped (kept existing)" entries={result.skipped} />
        {secrets.length > 0 && (
          <section className="rounded border border-amber-500/40 bg-amber-500/5 p-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-400">Still needs a secret ({secrets.length})</h3>
            <p className="mt-1 text-xs text-[--color-text-muted]">
              Secrets are never saved in a configuration file. Productions that use these items warn before activation until they are set.
            </p>
            <ul className="mt-2 flex flex-col gap-1.5">
              {secrets.map((s) => (
                <li key={`${s.kind}:${s.id}`} className="flex flex-col">
                  <span>
                    <Link to={editLink(s.kind, s.id)} onClick={onClose} className="text-orange-500 hover:underline">
                      {ENTRY_KIND_LABELS[s.kind]}: {s.name}
                    </Link>
                    <span className="text-[--color-text-secondary]"> · {s.fields.map((f) => secretLabel(f, s.kind)).join(', ')}</span>
                  </span>
                  {s.fields.filter((f) => canRunWithout(s.kind, f)).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => runWithout(s.kind, s.id, f)}
                      className="self-start text-xs text-[--color-text-muted] hover:text-orange-500 underline"
                    >
                      Run {s.name} without passphrase
                    </button>
                  ))}
                  {s.kind === 'gateway' && (
                    <span className="text-xs text-[--color-text-muted]">
                      Mint a new token for the gateway box (POST /api/v1/gateways/{s.id}/rotate-token).
                    </span>
                  )}
                  {s.error && <span className="text-xs text-red-400">{s.error}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Modal>
  )
}
