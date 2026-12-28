import { useState } from 'react'
import { NlButton } from '@/components/new-look'
import { recordingSlotConflict } from '@/lib/recordingOutput'
import { tamsSlotConflict } from '@/lib/tamsOutput'
import { useOutputsStore } from '@/store/outputs.store'
import { NewSourceDialog } from '../SourcesPanel'
import { NewOutputDialog } from '../OutputsPanel'
import { mixerInput } from '../ProductionsPanel'

/**
 * "+ New source" and "+ New output" in new-look Production options (OL-116c,
 * studio#329). They open the same New Source and New Output dialogs as Setup,
 * so the item is created with the existing `POST /sources` and `POST /outputs`.
 * The page then puts it in the production in the same step, the way
 * "Add existing" does. The new item is also listed under Inputs and outputs,
 * and other productions can use it too.
 */

/** The input row a new source goes in: the first empty row, else a new row. `null` = no room. */
export function newSourceSlot(assignments: Record<string, string>, slotCount: number, maxSlots: number): number | null {
  for (let i = 0; i < slotCount; i++) {
    if (!assignments[mixerInput(i)]) return i
  }
  return slotCount < maxSlots ? slotCount : null
}

/** The output row a new output goes in: the first empty row, else a new row. `null` = no room. */
export function newOutputSlot(outputList: string[], maxOutputs: number): number | null {
  const empty = outputList.indexOf('')
  if (empty >= 0) return empty
  return outputList.length < maxOutputs ? outputList.length : null
}

/**
 * Why output `id` cannot go in row `index` (one Recording and one TAMS output
 * per production), or `null`. Reads the outputs store now, so the output that
 * was just created is in it.
 */
export function newOutputConflict(outputList: string[], index: number, id: string): string | null {
  const outputs = useOutputsStore.getState().outputs
  return recordingSlotConflict(outputList, index, id, outputs) ?? tamsSlotConflict(outputList, index, id, outputs)
}

function addedTo(productionName: string): string {
  const name = productionName.trim()
  return `It is added to ${name || 'this production'}, and can be used in other productions too.`
}

function notAddedMessage(itemName: string, err: unknown): string {
  const reason = err instanceof Error && err.message ? err.message : 'it could not be added.'
  return `${itemName} was created and is listed under Inputs and outputs, but it is not in this production: ${reason}`
}

interface Created {
  id: string
  name: string
}

interface CreateActionProps {
  /** Production name for the note in the dialog (empty for a production not named yet). */
  productionName: string
  /** No room left in the production for another one. */
  full?: boolean
  /** Puts the created item in the production. A rejection is shown under the button. */
  onCreated: (item: Created) => void | Promise<void>
}

function useAddAfterCreate(onCreated: CreateActionProps['onCreated']) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function handleCreated(item: Created) {
    setError(null)
    try {
      await onCreated(item)
    } catch (err) {
      setError(notAddedMessage(item.name, err))
    }
  }
  return { open, setOpen, error, setError, handleCreated }
}

function ErrorNote({ text }: { text: string | null }) {
  return text ? <p role="alert" className="m-0 basis-full text-xs text-[var(--nl-warning)]">{text}</p> : null
}

export function NewSourceAction({ productionName, full, onCreated }: CreateActionProps) {
  const a = useAddAfterCreate(onCreated)
  return (
    <>
      <NlButton size="sm" disabled={full} title={full ? 'All inputs are in use.' : undefined} onClick={() => { a.setError(null); a.setOpen(true) }}>+ New source</NlButton>
      <NewSourceDialog
        open={a.open}
        onClose={() => a.setOpen(false)}
        onCreated={(source) => void a.handleCreated(source)}
        intro={<p className="m-0 text-xs text-[var(--color-text-muted)]">{addedTo(productionName)}</p>}
      />
      <ErrorNote text={a.error} />
    </>
  )
}

export function NewOutputAction({ productionName, full, onCreated }: CreateActionProps) {
  const a = useAddAfterCreate(onCreated)
  return (
    <>
      <NlButton size="sm" disabled={full} title={full ? 'The production has the most outputs it can have.' : undefined} onClick={() => { a.setError(null); a.setOpen(true) }}>+ New output</NlButton>
      <NewOutputDialog
        open={a.open}
        onClose={() => a.setOpen(false)}
        onCreated={(output) => void a.handleCreated(output)}
        intro={<p className="m-0 text-xs text-[var(--color-text-muted)]">{addedTo(productionName)}</p>}
      />
      <ErrorNote text={a.error} />
    </>
  )
}
