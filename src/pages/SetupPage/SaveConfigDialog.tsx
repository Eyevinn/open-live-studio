/**
 * "Save configuration" (I/O) and a production's "Save to file" (studio#265,
 * OL-79a). The file is built by the backend; see `@/lib/configFile`.
 */
import { useState, type ReactNode } from 'react'
import { Modal } from '@/components/ui/Modal'
import { LookButton } from '@/components/look/LookButton'
import { NlWarning, nlDialog } from '@/components/new-look/nlDialogParts'
import { cn } from '@/lib/cn'
import { useLook } from '@/store/look.store'
import { BASE, configFileApi } from '@/lib/api'
import {
  IO_SECTIONS,
  IO_SECTION_LABELS,
  exportErrorMessage,
  instanceName,
  ioFileName,
  productionFileName,
  saveFile,
  saveMode,
  saveModeNote,
  sectionsQuery,
  serializeConfigFile,
  type ConfigFile,
  type IoSection,
} from '@/lib/configFile'

type Status = { kind: 'saving' } | { kind: 'error'; message: string } | null

/** Fetch the file, then write it; closes the dialog once the file is saved. */
function useSave(onClose: () => void) {
  const [status, setStatus] = useState<Status>(null)
  async function run(load: () => Promise<ConfigFile>, fileName: string) {
    setStatus({ kind: 'saving' })
    try {
      const file = await load()
      const outcome = await saveFile(serializeConfigFile(file), fileName)
      if (outcome === 'cancelled') {
        setStatus(null)
        return
      }
      onClose()
    } catch (err) {
      setStatus({ kind: 'error', message: exportErrorMessage(err) })
    }
  }
  return { status, run }
}

function SaveDialogBody({ fileName, status, children }: { fileName: string; status: Status; children?: ReactNode }) {
  // New look (OL-137 part 4, #406): same texts, the new look's colours, and
  // the warning colour instead of red. Classic below is unchanged.
  if (useLook() === 'new') {
    return (
      <div className={cn('flex flex-col gap-3', nlDialog.body)}>
        {children}
        <p className="m-0 text-[var(--nl-text-muted)]">
          File: <span className={nlDialog.mono}>{fileName}</span>
        </p>
        <p className={cn('m-0', nlDialog.muted)}>{saveModeNote(saveMode())}</p>
        <p className={cn('m-0', nlDialog.muted)}>
          Secrets (keys, passphrases, passwords) are never written to the file.
        </p>
        {status?.kind === 'error' && (
          <NlWarning role="alert">{status.message}</NlWarning>
        )}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-3 text-sm">
      {children}
      <p className="text-[--color-text-secondary]">
        File: <span className="font-mono text-[--color-text-primary]">{fileName}</span>
      </p>
      <p className="text-xs text-[--color-text-muted]">{saveModeNote(saveMode())}</p>
      <p className="text-xs text-[--color-text-muted]">
        Secrets (keys, passphrases, passwords) are never written to the file.
      </p>
      {status?.kind === 'error' && (
        <p role="alert" className="text-xs text-red-400">{status.message}</p>
      )}
    </div>
  )
}

/** Cancel and Save: side by side on the right in the new look; Classic as before. */
function SaveFooter({ children }: { children: ReactNode }) {
  if (useLook() === 'new') return <div className="flex justify-end gap-2">{children}</div>
  return <>{children}</>
}

export function SaveIoConfigDialog({ onClose }: { onClose: () => void }) {
  const [selected, setSelected] = useState<Set<IoSection>>(() => new Set(IO_SECTIONS))
  const { status, run } = useSave(onClose)
  const query = sectionsQuery(selected)
  const fileName = ioFileName(instanceName(BASE))
  const saving = status?.kind === 'saving'
  const isNewLook = useLook() === 'new'

  function toggle(section: IoSection) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(section)) next.delete(section)
      else next.add(section)
      return next
    })
  }

  return (
    <Modal
      open
      title="Save configuration"
      onClose={onClose}
      className="max-w-md"
      footer={
        <SaveFooter>
          <LookButton classic="ghost" onClick={onClose} disabled={saving}>Cancel</LookButton>
          <LookButton
            classic="active"
            nl="primary"
            disabled={query === null || saving}
            onClick={() => { if (query) void run(() => configFileApi.exportIo(query), fileName) }}
          >
            {saving ? 'Saving…' : 'Save'}
          </LookButton>
        </SaveFooter>
      }
    >
      <SaveDialogBody fileName={fileName} status={status}>
        <fieldset className={cn('flex flex-col gap-1.5', isNewLook && 'm-0 p-0 border-0')}>
          <legend className={isNewLook ? 'mb-1.5 p-0 text-xs font-medium text-[var(--nl-text-muted)]' : 'mb-1.5 text-[--color-text-secondary]'}>Sections to save</legend>
          {IO_SECTIONS.map((section) => (
            <label key={section} className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                className={isNewLook ? nlDialog.check : undefined}
                checked={selected.has(section)}
                onChange={() => toggle(section)}
                disabled={saving}
              />
              {IO_SECTION_LABELS[section]}
            </label>
          ))}
        </fieldset>
        <p className={isNewLook ? cn('m-0', nlDialog.muted) : 'text-xs text-[--color-text-muted]'}>
          Gateways and storage that saved items use are included even when their section is not ticked.
        </p>
        <p className={isNewLook ? cn('m-0', nlDialog.muted) : 'text-xs text-[--color-text-muted]'}>
          TAMS gateways are saved with Storage and TAMS outputs with Outputs. A production's feed choice is saved with the production.
        </p>
        {query === null && (isNewLook
          ? <NlWarning>Tick at least one section.</NlWarning>
          : <p className="text-xs text-orange-400">Tick at least one section.</p>)}
      </SaveDialogBody>
    </Modal>
  )
}

export function SaveProductionDialog({ production, onClose }: { production: { id: string; name: string }; onClose: () => void }) {
  const { status, run } = useSave(onClose)
  const fileName = productionFileName(production.name)
  const saving = status?.kind === 'saving'
  const isNewLook = useLook() === 'new'

  return (
    <Modal
      open
      title="Save production to file"
      onClose={onClose}
      className="max-w-md"
      footer={
        <SaveFooter>
          <LookButton classic="ghost" onClick={onClose} disabled={saving}>Cancel</LookButton>
          <LookButton
            classic="active"
            nl="primary"
            disabled={saving}
            onClick={() => void run(() => configFileApi.exportProduction(production.id), fileName)}
          >
            {saving ? 'Saving…' : 'Save'}
          </LookButton>
        </SaveFooter>
      }
    >
      <SaveDialogBody fileName={fileName} status={status}>
        <p className={isNewLook ? 'm-0' : 'text-[--color-text-primary]'}>
          Saves <span className="font-semibold">{production.name}</span> and the sources, graphics, outputs and storage it uses.
        </p>
      </SaveDialogBody>
    </Modal>
  )
}
