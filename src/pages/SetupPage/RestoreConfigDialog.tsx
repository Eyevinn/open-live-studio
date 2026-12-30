/**
 * "Restore from file" (studio#266, OL-79b): pick or drop a config file, see
 * the plan, choose what happens to each conflict, restore, see the summary.
 * Nothing changes on the server until Restore is pressed; see
 * `@/lib/configImport` for the contract.
 */
import { useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Modal } from '@/components/ui/Modal'
import { LookButton } from '@/components/look/LookButton'
import { NlWarning, nlDialog } from '@/components/new-look/nlDialogParts'
import { inputCls, selectCls } from '@/components/ui/ProductionConfigFields'
import { cn } from '@/lib/cn'
import { useLook } from '@/store/look.store'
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

/** Classic's classes for this dialog, as they were. */
const CLASSIC = {
  body: 'flex flex-col gap-3 text-sm',
  planBody: 'flex flex-col gap-4 text-sm',
  dropZone: 'flex flex-col items-center gap-2 rounded border border-dashed px-4 py-6 text-center',
  dropOver: 'border-orange-500 bg-orange-500/5',
  dropIdle: 'border-[--color-border-strong]',
  secondary: 'text-[--color-text-secondary]',
  muted: 'text-xs text-[--color-text-muted]',
  mutedText: 'text-[--color-text-muted]',
  primary: 'text-[--color-text-primary]',
  mono: 'font-mono text-[--color-text-primary]',
  warnings: 'text-xs text-amber-400 list-disc pl-4',
  fieldset: 'flex flex-col gap-1.5 rounded border border-[--color-border] p-3',
  legend: 'px-1 text-xs uppercase tracking-wider text-[--color-text-muted]',
  radio: undefined as string | undefined,
  heading: 'text-xs font-semibold uppercase tracking-wider text-[--color-text-muted]',
  applyAll: 'flex items-center gap-2 text-xs text-[--color-text-secondary]',
  select: cn(selectCls, 'w-auto py-1 text-xs'),
  input: cn(inputCls, 'py-1 text-xs'),
  headRow: 'text-left text-[--color-text-muted]',
  row: 'border-t border-[--color-border] align-top',
  name: 'py-1.5 pr-3 text-[--color-text-primary] break-all',
  status: STATUS_CLASS,
  secretLabel: 'flex flex-col gap-0.5 text-[--color-text-secondary]',
  link: 'text-orange-500 hover:underline',
  runWithout: 'self-start text-xs text-[--color-text-muted] hover:text-orange-500 underline',
  secretsBox: 'rounded border border-amber-500/40 bg-amber-500/5 p-3',
  secretsHeading: 'text-xs font-semibold uppercase tracking-wider text-amber-400',
}

/**
 * The new look's (OL-137 part 4, #406): sentence-case headings, purple for
 * focus, the drop target and links, no orange, and the warning colour instead
 * of amber or red. Texts, steps and checks are the same in both looks.
 */
const NEW_LOOK: typeof CLASSIC = {
  body: cn('flex flex-col gap-3', nlDialog.body),
  planBody: cn('flex flex-col gap-4', nlDialog.body),
  dropZone: 'flex flex-col items-center gap-2 rounded-[var(--nl-radius-panel)] border border-dashed px-4 py-6 text-center',
  dropOver: 'border-[var(--nl-accent)] bg-[var(--nl-accent-tint)]',
  dropIdle: 'border-[var(--nl-line)]',
  secondary: 'text-[var(--nl-text-muted)]',
  muted: nlDialog.muted,
  mutedText: 'text-[var(--nl-text-muted)]',
  primary: 'text-[var(--nl-text)]',
  mono: nlDialog.mono,
  warnings: 'm-0 text-xs text-[var(--nl-warning)] list-disc pl-4',
  fieldset: 'flex flex-col gap-1.5 m-0 border-0 p-0',
  legend: cn('mb-1.5 p-0', nlDialog.heading),
  radio: nlDialog.check,
  heading: nlDialog.heading,
  applyAll: 'flex items-center gap-2 text-xs text-[var(--nl-text-muted)]',
  select: cn(nlDialog.control, 'w-auto'),
  input: cn(nlDialog.control, 'w-full'),
  headRow: 'text-left text-[var(--nl-text-muted)]',
  row: 'border-t border-[var(--nl-line)] align-top',
  name: 'py-1.5 pr-3 text-[var(--nl-text)] break-all',
  status: {
    new: 'text-[var(--nl-accent-text)]',
    identical: 'text-[var(--nl-text-muted)]',
    conflict: 'text-[var(--nl-warning)]',
    invalid: 'text-[var(--nl-warning)]',
  },
  secretLabel: 'flex flex-col gap-0.5 text-[var(--nl-text-muted)]',
  link: nlDialog.link,
  runWithout: cn('self-start text-xs', nlDialog.link),
  secretsBox: cn(nlDialog.callout, 'p-3'),
  secretsHeading: 'm-0 text-xs font-semibold text-[var(--nl-warning)] normal-case tracking-normal',
}

function useClasses(): typeof CLASSIC {
  return useLook() === 'new' ? NEW_LOOK : CLASSIC
}

/** An error or a warning: red in Classic, the warning colour with ⚠ in the new look. */
function Problem({ alert, as = 'p', className, children }: { alert?: boolean; as?: 'p' | 'span'; className: string; children: ReactNode }) {
  const isNewLook = useLook() === 'new'
  if (isNewLook) return <NlWarning as={as} role={alert ? 'alert' : undefined}>{children}</NlWarning>
  const Tag = as
  return <Tag role={alert ? 'alert' : undefined} className={className}>{children}</Tag>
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
  const c = useClasses()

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
      footer={<div className="flex justify-end"><LookButton classic="ghost" onClick={onClose}>Cancel</LookButton></div>}
    >
      <div className={c.body}>
        <div
          data-testid="restore-drop-zone"
          onDragOver={(e) => { e.preventDefault(); setOver(true) }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          className={cn(c.dropZone, over ? c.dropOver : c.dropIdle)}
        >
          <p className={c.secondary}>Drop an Open Live configuration file here</p>
          <p className={c.muted}>or</p>
          <LookButton size="sm" classic="active" nl="primary" disabled={reading} onClick={() => inputRef.current?.click()}>
            {reading ? 'Checking…' : 'Choose file'}
          </LookButton>
          <input
            ref={inputRef}
            type="file"
            accept=".json,application/json"
            aria-label="Configuration file"
            className="hidden"
            onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = '' }}
          />
        </div>
        <p className={c.muted}>
          You will see what the file would change before anything is changed.
        </p>
        {error && <Problem alert className="text-xs text-red-400">{error}</Problem>}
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
  const c = useClasses()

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
          <LookButton classic="ghost" nl="ghost" onClick={onBack} disabled={applying}>Choose another file</LookButton>
          <div className="flex gap-2">
            <LookButton classic="ghost" onClick={onClose} disabled={applying}>Cancel</LookButton>
            <LookButton classic="active" nl="primary" onClick={() => void restore()} disabled={invalid || applying}>
              {applying ? 'Restoring…' : 'Restore'}
            </LookButton>
          </div>
        </div>
      }
    >
      <div className={c.planBody}>
        <p className={c.secondary}>
          <span className={c.mono}>{fileName}</span>
          {' '}· saved {new Date(file.exportedAt).toLocaleString()} by Open Live {file.openLiveVersion}.
          {' '}Nothing has changed yet.
        </p>

        {plan.warnings.length > 0 && (
          <ul className={c.warnings}>
            {plan.warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        )}

        {prod && (
          <fieldset className={c.fieldset}>
            <legend className={c.legend}>Production</legend>
            {!prod.nameTaken ? (
              <p className={c.primary}>
                <span className="font-semibold">{prod.name}</span> will be created as a new production.
              </p>
            ) : (
              <>
                <p className={c.primary}>
                  A production named <span className="font-semibold">{prod.name}</span> already exists.
                </p>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="radio" name="production-mode" className={c.radio} checked={productionMode === 'new'} onChange={() => setProductionMode('new')} disabled={applying} />
                  Restore as a new production ({prod.name} (restored))
                </label>
                <label className={cn('flex items-center gap-2', replaceProductionBlocked ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer')}>
                  <input
                    type="radio"
                    name="production-mode"
                    className={c.radio}
                    checked={productionMode === 'replace' && !replaceProductionBlocked}
                    onChange={() => setProductionMode('replace')}
                    disabled={applying || replaceProductionBlocked}
                  />
                  Replace the settings of the existing production
                </label>
                {replaceProductionBlocked && <p className={c.muted}>{REPLACE_ACTIVE_PRODUCTION_REASON}</p>}
              </>
            )}
          </fieldset>
        )}

        {plan.items.length === 0 && <p className={c.mutedText}>The file has no I/O items.</p>}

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
          <Problem alert className="text-xs text-red-400">
            The file has items that cannot be restored (marked Invalid). Fix or remove them in the file and choose it again.
          </Problem>
        )}
        {error && <Problem alert className="text-xs text-red-400">{error}</Problem>}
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
  const c = useClasses()
  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className={c.heading}>{KIND_LABELS[kind]}</h3>
        {conflicts.length > 1 && (
          <label className={c.applyAll}>
            Apply the same choice to all {conflicts.length} conflicts
            <select
              aria-label={`Apply the same choice to all ${KIND_LABELS[kind]} conflicts`}
              className={c.select}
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
          <tr className={c.headRow}>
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
  const c = useClasses()
  return (
    <tr className={c.row} data-testid={`plan-row-${item.ref}`}>
      <td className={c.name}>{item.name}</td>
      <td className={cn('py-1.5 pr-3 whitespace-nowrap font-medium', c.status[item.status])}>{STATUS_LABELS[item.status]}</td>
      <td className="py-1.5 flex flex-col gap-1.5">
        {item.status === 'invalid' && <Problem as="span" className="text-red-400">{item.reason ?? 'Fails validation.'}</Problem>}
        {item.status === 'conflict' && (
          <>
            {item.differingFields && item.differingFields.length > 0 ? (
              <span className={c.secondary}>
                Differs in: <span className="font-mono">{item.differingFields.join(', ')}</span>
              </span>
            ) : (
              <span className={c.secondary}>Another item has the same name.</span>
            )}
            <select
              aria-label={`Choice for ${item.name}`}
              className={c.select}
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
            {blockedReason && <span className={c.mutedText}>Replace: {blockedReason}</span>}
          </>
        )}
        {needs.map((field) => {
          const key = `${item.ref}:${field}`
          return canEnterNow(item.kind, field) ? (
            <label key={field} className={c.secretLabel}>
              Needs a {secretLabel(field, item.kind)}: type it now, or set it later
              <input
                type="password"
                autoComplete="off"
                aria-label={`${secretLabel(field, item.kind)} for ${item.name}`}
                className={c.input}
                value={secrets[key] ?? ''}
                disabled={disabled}
                onChange={(e) => onSecret(key, e.target.value)}
              />
            </label>
          ) : canRunWithout(item.kind, field) ? (
            <div key={field} className={c.secretLabel}>
              <span>Needs a {secretLabel(field, item.kind)}: set it after the restore in its edit dialog, or run without one.</span>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  className={c.radio}
                  aria-label={`Run ${item.name} without ${secretLabel(field, item.kind)}`}
                  checked={noSecret[key] ?? false}
                  disabled={disabled}
                  onChange={(e) => onNoSecret(key, e.target.checked)}
                />
                Run without passphrase (no SRT encryption)
              </label>
            </div>
          ) : (
            <span key={field} className={c.secondary}>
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
  const c = useClasses()
  if (entries.length === 0) return null
  return (
    <section>
      <h3 className={c.heading}>{title} ({entries.length})</h3>
      <ul className="mt-1 flex flex-col gap-0.5">
        {entries.map((e) => (
          <li key={`${e.kind}:${e.ref}`} className={c.primary}>
            <span className={c.mutedText}>{ENTRY_KIND_LABELS[e.kind]}:</span> {e.name ?? e.ref}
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
  const c = useClasses()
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
      footer={<div className="flex justify-end"><LookButton classic="active" nl="primary" onClick={onClose}>Done</LookButton></div>}
    >
      <div className={c.body}>
        <EntryList title="Created" entries={created} />
        <EntryList title="Created under a new name" entries={result.renamed} />
        <EntryList title="Replaced" entries={result.replaced} />
        <EntryList title="Reused (already the same)" entries={result.reused} />
        <EntryList title="Skipped (kept existing)" entries={result.skipped} />
        {secrets.length > 0 && (
          <section className={c.secretsBox}>
            <h3 className={c.secretsHeading}>Still needs a secret ({secrets.length})</h3>
            <p className={cn('mt-1', c.muted)}>
              Secrets are never saved in a configuration file. Productions that use these items warn before activation until they are set.
            </p>
            <ul className="mt-2 flex flex-col gap-1.5">
              {secrets.map((s) => (
                <li key={`${s.kind}:${s.id}`} className="flex flex-col">
                  <span>
                    <Link to={editLink(s.kind, s.id)} onClick={onClose} className={c.link}>
                      {ENTRY_KIND_LABELS[s.kind]}: {s.name}
                    </Link>
                    <span className={c.secondary}> · {s.fields.map((f) => secretLabel(f, s.kind)).join(', ')}</span>
                  </span>
                  {s.fields.filter((f) => canRunWithout(s.kind, f)).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => runWithout(s.kind, s.id, f)}
                      className={c.runWithout}
                    >
                      Run {s.name} without passphrase
                    </button>
                  ))}
                  {s.kind === 'gateway' && (
                    <span className={c.muted}>
                      Mint a new token for the gateway box (POST /api/v1/gateways/{s.id}/rotate-token).
                    </span>
                  )}
                  {s.error && <Problem as="span" className="text-xs text-red-400">{s.error}</Problem>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Modal>
  )
}
