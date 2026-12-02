/**
 * "Save configuration" (I/O) and a production's "Save to file" (studio#265,
 * OL-79a). The file is built by the backend; see `@/lib/configFile`.
 */
import { useState, type ReactNode } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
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

export function SaveIoConfigDialog({ onClose }: { onClose: () => void }) {
  const [selected, setSelected] = useState<Set<IoSection>>(() => new Set(IO_SECTIONS))
  const { status, run } = useSave(onClose)
  const query = sectionsQuery(selected)
  const fileName = ioFileName(instanceName(BASE))
  const saving = status?.kind === 'saving'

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
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button
            variant="active"
            disabled={query === null || saving}
            onClick={() => { if (query) void run(() => configFileApi.exportIo(query), fileName) }}
          >
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </>
      }
    >
      <SaveDialogBody fileName={fileName} status={status}>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-[--color-text-secondary]">Sections to save</legend>
          {IO_SECTIONS.map((section) => (
            <label key={section} className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={selected.has(section)}
                onChange={() => toggle(section)}
                disabled={saving}
              />
              {IO_SECTION_LABELS[section]}
            </label>
          ))}
        </fieldset>
        <p className="text-xs text-[--color-text-muted]">
          Gateways and storage that saved items use are included even when their section is not ticked.
        </p>
        <p className="text-xs text-[--color-text-muted]">
          TAMS gateways are saved with Storage and TAMS outputs with Outputs. A production's feed choice is saved with the production.
        </p>
        {query === null && <p className="text-xs text-orange-400">Tick at least one section.</p>}
      </SaveDialogBody>
    </Modal>
  )
}

export function SaveProductionDialog({ production, onClose }: { production: { id: string; name: string }; onClose: () => void }) {
  const { status, run } = useSave(onClose)
  const fileName = productionFileName(production.name)
  const saving = status?.kind === 'saving'

  return (
    <Modal
      open
      title="Save production to file"
      onClose={onClose}
      className="max-w-md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button
            variant="active"
            disabled={saving}
            onClick={() => void run(() => configFileApi.exportProduction(production.id), fileName)}
          >
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </>
      }
    >
      <SaveDialogBody fileName={fileName} status={status}>
        <p className="text-[--color-text-primary]">
          Saves <span className="font-semibold">{production.name}</span> and the sources, graphics, outputs and storage it uses.
        </p>
      </SaveDialogBody>
    </Modal>
  )
}
