// @vitest-environment jsdom
/**
 * Restore from file (studio#266, OL-79b). The plan and apply endpoints are
 * stubbed with answers shaped as open-live `docs/openapi.yaml` documents them
 * (open-live#638 / #639).
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { ApiError, configFileApi, outputsApi, storageConnectionsApi, type ApiOutput } from '@/lib/api'
import type { ConfigFile } from '@/lib/configFile'
import type { ConfigImportApplyResult, ConfigImportPlan } from '@/lib/configImport'
import { useProductionsStore } from '@/store/productions.store'
import { useSourcesStore } from '@/store/sources.store'
import { useOutputsStore } from '@/store/outputs.store'
import { useGraphicsStore } from '@/store/graphics.store'
import { useStorageStore } from '@/store/storage.store'
import { useGatewaysStore } from '@/store/gateways.store'
import { useIntercomConnectionStore } from '@/store/intercomConnection.store'
import { loadPendingSecrets, usePendingSecretsStore } from '@/store/pendingSecrets.store'
import { RestoreConfigDialog } from './RestoreConfigDialog'

const IO_FILE: ConfigFile = {
  format: 'open-live-config', schemaVersion: 1, kind: 'io', exportedAt: '2026-11-29T09:00:00.000Z',
  openLiveVersion: '1.2.3', sections: ['outputs'],
  outputs: [{ ref: 'out-a', name: 'Distribution', outputType: 'mpegtssrt', url: 'srt://cdn.example.com:9000?mode=caller' }],
}

const PROD_FILE: ConfigFile = {
  format: 'open-live-config', schemaVersion: 1, kind: 'production', exportedAt: '2026-11-29T09:00:00.000Z',
  openLiveVersion: '1.2.3', sections: ['outputs'],
  production: { ref: 'prod-a', name: 'Friday Match' },
  dependencies: { sources: [], gateways: [], storage: [], graphics: [], outputs: [{ ref: 'yt', name: 'YouTube', outputType: 'rtmp', secretSet: true }], recordings: [] },
}

const CONFLICT_PLAN: ConfigImportPlan = {
  warnings: [],
  items: [{ kind: 'output', ref: 'out-a', name: 'Distribution', status: 'conflict', existingId: 'out-1', differingFields: ['url'] }],
}

const EMPTY_RESULT: ConfigImportApplyResult = {
  created: [], reused: [], replaced: [], renamed: [], skipped: [], refMap: {}, needsSecret: [],
}

let plan: MockInstance<typeof configFileApi.planImport>
let apply: MockInstance<typeof configFileApi.applyImport>

function fileOf(content: string, name = 'show.openlive.json'): File {
  return new File([content], name, { type: 'application/json' })
}

function renderDialog(onClose = vi.fn()) {
  render(<MemoryRouter><RestoreConfigDialog onClose={onClose} /></MemoryRouter>)
  return onClose
}

function pick(file: File) {
  fireEvent.change(screen.getByLabelText('Configuration file'), { target: { files: [file] } })
}

beforeEach(() => {
  plan = vi.spyOn(configFileApi, 'planImport')
  apply = vi.spyOn(configFileApi, 'applyImport')
  // The stores are re-read after a restore; keep that off the network.
  const fetchAll = () => vi.fn(() => Promise.resolve())
  useProductionsStore.setState({ fetchAll: fetchAll() })
  useSourcesStore.setState({ fetchAll: fetchAll() })
  useOutputsStore.setState({ fetchAll: fetchAll() })
  useGraphicsStore.setState({ fetchAll: fetchAll() })
  useStorageStore.setState({ fetchAll: fetchAll() })
  useGatewaysStore.setState({ fetchAll: fetchAll() })
  useIntercomConnectionStore.setState({ fetchStatus: fetchAll() })
  useProductionsStore.setState({ productions: [] })
  usePendingSecretsStore.setState({ items: [] })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('AC1: the plan comes first; cancelling changes nothing', () => {
  it('shows the plan for a picked file and Cancel never calls apply', async () => {
    plan.mockResolvedValueOnce(CONFLICT_PLAN)
    const onClose = renderDialog()
    pick(fileOf(JSON.stringify(IO_FILE)))
    expect(await screen.findByText('Distribution')).toBeTruthy()
    expect(plan).toHaveBeenCalledWith(IO_FILE)
    expect(screen.getByText(/Nothing has changed yet/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalled()
    expect(apply).not.toHaveBeenCalled()
  })

  it('accepts a dropped file', async () => {
    plan.mockResolvedValueOnce({ warnings: [], items: [{ kind: 'output', ref: 'out-a', name: 'Distribution', status: 'new' }] })
    renderDialog()
    fireEvent.drop(screen.getByTestId('restore-drop-zone'), { dataTransfer: { files: [fileOf(JSON.stringify(IO_FILE))] } })
    expect(await screen.findByText('New')).toBeTruthy()
    expect(apply).not.toHaveBeenCalled()
  })

  it('labels each status', async () => {
    plan.mockResolvedValueOnce({
      warnings: ['Unknown field "foo" ignored'],
      items: [
        { kind: 'output', ref: 'a', name: 'A', status: 'new' },
        { kind: 'output', ref: 'b', name: 'B', status: 'identical', existingId: 'out-b' },
        { kind: 'output', ref: 'c', name: 'C', status: 'conflict', existingId: 'out-c', differingFields: ['url'] },
        { kind: 'output', ref: 'd', name: 'D', status: 'invalid', reason: 'url: Invalid SRT URL' },
      ],
    })
    renderDialog()
    pick(fileOf(JSON.stringify(IO_FILE)))
    expect(await screen.findByText('Same, will reuse')).toBeTruthy()
    expect(screen.getByText('New')).toBeTruthy()
    expect(screen.getByText('Conflict')).toBeTruthy()
    expect(screen.getByText('Invalid')).toBeTruthy()
    expect(screen.getByText('url: Invalid SRT URL')).toBeTruthy()
    expect(screen.getByText('Unknown field "foo" ignored')).toBeTruthy()
    // apply refuses a file with an invalid item, so Restore is off.
    expect((screen.getByRole('button', { name: 'Restore' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('AC2: a conflicting output shows the differing field and each choice is sent', () => {
  it.each([
    ['Keep existing', 'keepExisting'],
    ['Replace', 'replace'],
    ['Keep both', 'keepBoth'],
  ] as const)('%s → resolutions.out-a = %s', async (label, value) => {
    plan.mockResolvedValueOnce(CONFLICT_PLAN)
    apply.mockResolvedValueOnce(EMPTY_RESULT)
    renderDialog()
    pick(fileOf(JSON.stringify(IO_FILE)))
    const row = await screen.findByTestId('plan-row-out-a')
    expect(within(row).getByText('url')).toBeTruthy()
    const select = within(row).getByRole('combobox', { name: 'Choice for Distribution' }) as HTMLSelectElement
    expect(select.value).toBe('keepExisting')
    fireEvent.change(select, { target: { value } })
    expect(select.selectedOptions[0]!.textContent).toBe(label)
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    await screen.findByText('Restore complete')
    expect(apply).toHaveBeenCalledWith({ file: IO_FILE, resolutions: { 'out-a': value } })
  })

  it('applies one choice to all conflicts of a kind', async () => {
    plan.mockResolvedValueOnce({
      warnings: [],
      items: [
        { kind: 'output', ref: 'a', name: 'A', status: 'conflict', existingId: 'out-a' },
        { kind: 'output', ref: 'b', name: 'B', status: 'conflict', existingId: 'out-b' },
      ],
    })
    apply.mockResolvedValueOnce(EMPTY_RESULT)
    renderDialog()
    pick(fileOf(JSON.stringify(IO_FILE)))
    fireEvent.change(await screen.findByRole('combobox', { name: 'Apply the same choice to all Outputs conflicts' }), { target: { value: 'keepBoth' } })
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    await waitFor(() => expect(apply).toHaveBeenCalledWith(expect.objectContaining({ resolutions: { a: 'keepBoth', b: 'keepBoth' } })))
  })

  it('greys out Replace for an output a live production uses, with the reason', async () => {
    useProductionsStore.setState({ productions: [{ id: 'p', name: 'Live', status: 'active', sources: [], graphicAssignments: [], outputAssignments: [{ outputId: 'out-1' }] }] })
    plan.mockResolvedValueOnce(CONFLICT_PLAN)
    renderDialog()
    pick(fileOf(JSON.stringify(IO_FILE)))
    const row = await screen.findByTestId('plan-row-out-a')
    const replace = within(row).getByRole('option', { name: /^Replace/ }) as HTMLOptionElement
    expect(replace.disabled).toBe(true)
    expect(within(row).getByText(/Used by a production that is activating or live/)).toBeTruthy()
  })

  it('shows a 409 from apply inline and stays on the plan', async () => {
    plan.mockResolvedValueOnce(CONFLICT_PLAN)
    apply.mockRejectedValueOnce(new ApiError('Output "Distribution" is used by an active production', 409))
    renderDialog()
    pick(fileOf(JSON.stringify(IO_FILE)))
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/is used by an active production\. Nothing was changed/)
    expect(screen.getByTestId('plan-row-out-a')).toBeTruthy()
  })
})

describe('production files', () => {
  const prodPlan = (existingActive: boolean): ConfigImportPlan => ({
    warnings: [],
    items: [{ kind: 'output', ref: 'yt', name: 'YouTube', status: 'new', needsSecret: ['rtmp.streamKey'] }],
    production: { ref: 'prod-a', name: 'Friday Match', nameTaken: true, existingId: 'prod-1', existingActive },
  })

  it('greys out Replace for an active production and gives the reason', async () => {
    plan.mockResolvedValueOnce(prodPlan(true))
    renderDialog()
    pick(fileOf(JSON.stringify(PROD_FILE)))
    const replace = await screen.findByRole('radio', { name: /Replace the settings of the existing production/ }) as HTMLInputElement
    expect(replace.disabled).toBe(true)
    expect(screen.getByText(/That production is activating or live/)).toBeTruthy()
  })

  it('sends mode replace with the existing production as target', async () => {
    plan.mockResolvedValueOnce(prodPlan(false))
    apply.mockResolvedValueOnce(EMPTY_RESULT)
    renderDialog()
    pick(fileOf(JSON.stringify(PROD_FILE)))
    fireEvent.click(await screen.findByRole('radio', { name: /Replace the settings/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    await waitFor(() => expect(apply).toHaveBeenCalledWith({ file: PROD_FILE, production: { mode: 'replace', targetId: 'prod-1' } }))
  })
})

describe('AC3: an RTMP output that needs a stream key', () => {
  const plan3: ConfigImportPlan = {
    warnings: [],
    items: [{ kind: 'output', ref: 'yt', name: 'YouTube', status: 'new', needsSecret: ['rtmp.streamKey'] }],
    production: { ref: 'prod-a', name: 'Friday Match', nameTaken: false },
  }
  const result3: ConfigImportApplyResult = {
    ...EMPTY_RESULT,
    created: [{ kind: 'output', ref: 'yt', id: 'out-9', name: 'YouTube' }, { kind: 'production', ref: 'prod-a', id: 'prod-9', name: 'Friday Match' }],
    refMap: { yt: 'out-9', 'prod-a': 'prod-9' },
    needsSecret: [{ kind: 'output', id: 'out-9', fields: ['rtmp.streamKey'] }],
  }

  it('lists the output in the summary with a link to its edit dialog, and remembers it', async () => {
    plan.mockResolvedValueOnce(plan3)
    apply.mockResolvedValueOnce(result3)
    const onClose = renderDialog()
    pick(fileOf(JSON.stringify(PROD_FILE)))
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }))
    await screen.findByText('Restore complete')
    expect(screen.getByText('Production:')).toBeTruthy()
    const link = screen.getByRole('link', { name: 'Output: YouTube' })
    expect(link.getAttribute('href')).toBe('/setup?tab=outputs&edit=out-9')
    expect(screen.getByText(/stream key/)).toBeTruthy()
    expect(usePendingSecretsStore.getState().items).toEqual([{ kind: 'output', id: 'out-9', name: 'YouTube', fields: ['rtmp.streamKey'] }])
    fireEvent.click(link)
    expect(onClose).toHaveBeenCalled()
  })

  it('sets a stream key typed in the plan right after apply, and does not list it', async () => {
    plan.mockResolvedValueOnce(plan3)
    apply.mockResolvedValueOnce(result3)
    const setKey = vi.spyOn(outputsApi, 'setStreamKey').mockResolvedValueOnce({} as ApiOutput)
    renderDialog()
    pick(fileOf(JSON.stringify(PROD_FILE)))
    fireEvent.change(await screen.findByLabelText('stream key for YouTube'), { target: { value: 'abcd-1234' } })
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    await screen.findByText('Restore complete')
    expect(setKey).toHaveBeenCalledWith('out-9', 'abcd-1234')
    expect(screen.queryByText(/Still needs a secret/)).toBeNull()
    expect(usePendingSecretsStore.getState().items).toEqual([])
    // The typed key is not sent with the apply request.
    expect(JSON.stringify(apply.mock.calls[0])).not.toContain('abcd-1234')
  })

  it('keeps the output listed, with the reason, when the typed key is refused', async () => {
    plan.mockResolvedValueOnce(plan3)
    apply.mockResolvedValueOnce(result3)
    vi.spyOn(outputsApi, 'setStreamKey').mockRejectedValueOnce(new ApiError('Invalid streamKey', 400))
    renderDialog()
    pick(fileOf(JSON.stringify(PROD_FILE)))
    fireEvent.change(await screen.findByLabelText('stream key for YouTube'), { target: { value: 'bad key' } })
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    await screen.findByText('Restore complete')
    expect(screen.getByRole('link', { name: 'Output: YouTube' })).toBeTruthy()
    expect(screen.getByText('stream key not set: Invalid streamKey')).toBeTruthy()
  })
})

describe('a secret for a conflict kept as Keep existing', () => {
  // Apply lists no `needsSecret` for it (open-live config-import-apply.ts:
  // keepExisting only skips), but the existing item still lacks the secret.
  const planK: ConfigImportPlan = {
    warnings: [],
    items: [{ kind: 'storage', ref: 'st-a', name: 'Archive', status: 'conflict', existingId: 'st-1', differingFields: ['bucket'], needsSecret: ['secretKey'] }],
  }
  const resultK: ConfigImportApplyResult = {
    ...EMPTY_RESULT,
    skipped: [{ kind: 'storage', ref: 'st-a', id: 'st-1', name: 'Archive' }],
    refMap: { 'st-a': 'st-1' },
  }

  it('sets a typed secret on the existing item', async () => {
    plan.mockResolvedValueOnce(planK)
    apply.mockResolvedValueOnce(resultK)
    const update = vi.spyOn(storageConnectionsApi, 'update').mockResolvedValueOnce({} as Awaited<ReturnType<typeof storageConnectionsApi.update>>)
    renderDialog()
    pick(fileOf(JSON.stringify(IO_FILE)))
    fireEvent.change(await screen.findByLabelText('secret key for Archive'), { target: { value: 's3cret' } })
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    await screen.findByText('Restore complete')
    expect(apply).toHaveBeenCalledWith({ file: IO_FILE, resolutions: { 'st-a': 'keepExisting' } })
    expect(update).toHaveBeenCalledWith('st-1', { secretKey: 's3cret' })
    expect(screen.queryByText(/Still needs a secret/)).toBeNull()
    expect(usePendingSecretsStore.getState().items).toEqual([])
  })

  it('lists the existing item as still needing the secret when none was typed', async () => {
    plan.mockResolvedValueOnce(planK)
    apply.mockResolvedValueOnce(resultK)
    const update = vi.spyOn(storageConnectionsApi, 'update')
    renderDialog()
    pick(fileOf(JSON.stringify(IO_FILE)))
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }))
    await screen.findByText('Restore complete')
    expect(update).not.toHaveBeenCalled()
    expect(screen.getByText(/Still needs a secret \(1\)/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Storage: Archive' }).getAttribute('href')).toBe('/setup?tab=storage&edit=st-1')
    expect(usePendingSecretsStore.getState().items).toEqual([{ kind: 'storage', id: 'st-1', name: 'Archive', fields: ['secretKey'] }])
  })

  it('does not touch the existing item when the conflict is replaced', async () => {
    plan.mockResolvedValueOnce(planK)
    apply.mockResolvedValueOnce({ ...EMPTY_RESULT, replaced: [{ kind: 'storage', ref: 'st-a', id: 'st-1', name: 'Archive' }], refMap: { 'st-a': 'st-1' } })
    renderDialog()
    pick(fileOf(JSON.stringify(IO_FILE)))
    fireEvent.change(await screen.findByLabelText('Choice for Archive'), { target: { value: 'replace' } })
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    await screen.findByText('Restore complete')
    // Replace keeps the secret on the item, so apply's `needsSecret` (empty here) is the whole story.
    expect(screen.queryByText(/Still needs a secret/)).toBeNull()
  })
})

describe('AC4: a file that is not a config file, or is too new', () => {
  it('refuses a non-JSON file without asking the server', async () => {
    renderDialog()
    pick(fileOf('\u0000\u0001binary', 'clip.mp4'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/This is not an Open Live configuration file/)
    expect(plan).not.toHaveBeenCalled()
    expect(apply).not.toHaveBeenCalled()
  })

  it('refuses JSON that is not an Open Live config file without asking the server', async () => {
    renderDialog()
    pick(fileOf(JSON.stringify({ bindings: { cut: 'Space' } }), 'keymap.json'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/This is not an Open Live configuration file/)
    expect(plan).not.toHaveBeenCalled()
  })

  it('shows the server reason for a newer schema version and changes nothing', async () => {
    const msg = 'This file has schemaVersion 2, but this server reads schemaVersion 1 and older. Update Open Live to import it.'
    plan.mockRejectedValueOnce(new ApiError(msg, 400))
    renderDialog()
    pick(fileOf(JSON.stringify({ ...IO_FILE, schemaVersion: 2 })))
    expect((await screen.findByRole('alert')).textContent).toBe(msg)
    expect(apply).not.toHaveBeenCalled()
  })
})

describe('an SRT passphrase the operator runs without (studio#269)', () => {
  const planP: ConfigImportPlan = {
    warnings: [],
    items: [
      { kind: 'source', ref: 'cam-a', name: 'Cam 1', status: 'new', needsSecret: ['passphrase'] },
      { kind: 'output', ref: 'out-a', name: 'Distribution', status: 'new', needsSecret: ['passphrase'] },
    ],
  }
  const resultP: ConfigImportApplyResult = {
    ...EMPTY_RESULT,
    created: [
      { kind: 'source', ref: 'cam-a', id: 'src-9', name: 'Cam 1' },
      { kind: 'output', ref: 'out-a', id: 'out-9', name: 'Distribution' },
    ],
    refMap: { 'cam-a': 'src-9', 'out-a': 'out-9' },
    needsSecret: [
      { kind: 'source', id: 'src-9', fields: ['passphrase'] },
      { kind: 'output', id: 'out-9', fields: ['passphrase'] },
    ],
  }

  it('does not list or remember a passphrase chosen to run without in the plan', async () => {
    plan.mockResolvedValueOnce(planP)
    apply.mockResolvedValueOnce(resultP)
    renderDialog()
    pick(fileOf(JSON.stringify(IO_FILE)))
    fireEvent.click(await screen.findByLabelText('Run Cam 1 without SRT passphrase'))
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    await screen.findByText('Restore complete')
    // The output was left undecided: it stays listed and remembered (AC4).
    expect(screen.queryByRole('link', { name: 'Source: Cam 1' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Output: Distribution' })).toBeTruthy()
    expect(usePendingSecretsStore.getState().items).toEqual([{ kind: 'output', id: 'out-9', name: 'Distribution', fields: ['passphrase'] }])
  })

  it('drops the reminder when chosen in the summary, also after a reload', async () => {
    plan.mockResolvedValueOnce(planP)
    apply.mockResolvedValueOnce(resultP)
    renderDialog()
    pick(fileOf(JSON.stringify(IO_FILE)))
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }))
    await screen.findByText('Restore complete')
    expect(usePendingSecretsStore.getState().items).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Run Distribution without passphrase' }))
    expect(screen.queryByRole('link', { name: 'Output: Distribution' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Source: Cam 1' })).toBeTruthy()
    expect(loadPendingSecrets()).toEqual([{ kind: 'source', id: 'src-9', name: 'Cam 1', fields: ['passphrase'] }])
  })
})

describe('TAMS items (OL-83 §8.6, AC6)', () => {
  // An I/O file as open-live#668 writes it: the gateway under storage, the
  // output under outputs; no top-level `tams` section.
  const TAMS_FILE: ConfigFile = {
    format: 'open-live-config', schemaVersion: 1, kind: 'io', exportedAt: '2026-12-02T16:00:00.000Z',
    openLiveVersion: '1.3.0', sections: ['storage', 'outputs'],
    storage: [{ ref: 'tams-a', kind: 'tams', name: 'Replay gateway', gatewayUrl: 'https://tams.example.com', authMode: 'static', modeOverridden: false, secretSet: true }],
    outputs: [{ ref: 'replay', name: 'Replay', outputType: 'tams', storageRef: 'tams-a', tams: {} }],
  }
  const planT: ConfigImportPlan = {
    warnings: [],
    items: [
      { kind: 'storage', ref: 'tams-a', name: 'Replay gateway', status: 'new', needsSecret: ['token'] },
      { kind: 'output', ref: 'replay', name: 'Replay', status: 'new' },
    ],
  }
  const resultT: ConfigImportApplyResult = {
    ...EMPTY_RESULT,
    created: [
      { kind: 'storage', ref: 'tams-a', id: 'st-tams', name: 'Replay gateway' },
      { kind: 'output', ref: 'replay', id: 'out-tams', name: 'Replay' },
    ],
    refMap: { 'tams-a': 'st-tams', replay: 'out-tams' },
    needsSecret: [{ kind: 'storage', id: 'st-tams', fields: ['token'] }],
  }

  it('lists a TAMS storage item with a stored token under "needs a secret", linked to its edit dialog', async () => {
    plan.mockResolvedValueOnce(planT)
    apply.mockResolvedValueOnce(resultT)
    const update = vi.spyOn(storageConnectionsApi, 'update')
    renderDialog()
    pick(fileOf(JSON.stringify(TAMS_FILE)))
    const row = await screen.findByTestId('plan-row-tams-a')
    // The token is set in the storage edit dialog, not typed here.
    expect(within(row).getByText('Needs a TAMS gateway token: set it after the restore in its edit dialog.')).toBeTruthy()
    expect(within(row).queryByLabelText(/TAMS gateway token for/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    await screen.findByText('Restore complete')
    expect(apply).toHaveBeenCalledWith({ file: TAMS_FILE })
    expect(update).not.toHaveBeenCalled()
    expect(screen.getByText(/Still needs a secret \(1\)/)).toBeTruthy()
    const link = screen.getByRole('link', { name: 'Storage: Replay gateway' })
    expect(link.getAttribute('href')).toBe('/setup?tab=storage&edit=st-tams')
    expect(screen.getByText(/TAMS gateway token/, { selector: 'span' })).toBeTruthy()
    expect(usePendingSecretsStore.getState().items).toEqual([{ kind: 'storage', id: 'st-tams', name: 'Replay gateway', fields: ['token'] }])
  })

  it("shows the server's 400 text for an old file with a top-level tams section, and changes nothing", async () => {
    const msg = 'This file uses the TAMS layout of an OL-81 development build (tams section, tamsCapture or capture), ' +
      'which this version no longer reads. Export it again from this version.'
    plan.mockRejectedValueOnce(new ApiError(msg, 400))
    renderDialog()
    const old = { ...IO_FILE, sections: ['tams'], tams: [{ ref: 'g', name: 'Old gateway', gatewayUrl: 'https://tams.example.com' }] }
    pick(fileOf(JSON.stringify(old)))
    expect((await screen.findByRole('alert')).textContent).toBe(msg)
    expect(plan).toHaveBeenCalledWith(old)
    expect(apply).not.toHaveBeenCalled()
  })
})
