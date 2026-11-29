import { describe, expect, it, vi } from 'vitest'

// api.ts reads `window._env_` and the SAT auth on import; stub both so the real
// ApiError class can be loaded in the node test environment.
vi.mock('./base.js', () => ({ BASE: 'http://test' }))
vi.mock('./sat.js', () => ({ authenticateWithOpenLive: vi.fn(), getApiToken: vi.fn() }))

import { ApiError } from './api'
import {
  IO_SECTIONS,
  exportErrorMessage,
  fileDate,
  instanceName,
  ioFileName,
  productionFileName,
  safeFileNamePart,
  saveFile,
  saveMode,
  saveModeNote,
  sectionsQuery,
  serializeConfigFile,
  type ConfigFile,
  type SaveEnv,
  type ShowSaveFilePicker,
} from './configFile'

const NOW = new Date(2026, 10, 29, 9, 5) // 2026-11-29 local

describe('sectionsQuery', () => {
  it('sends every section by default, in the backend order', () => {
    expect(sectionsQuery(IO_SECTIONS)).toBe('sections=sources,gateways,storage,intercom,graphics,outputs,recordings')
  })

  it('leaves unticked sections out and keeps the backend order', () => {
    expect(sectionsQuery(['recordings', 'sources', 'outputs'])).toBe('sections=sources,outputs,recordings')
  })

  it('is null when nothing is ticked (the backend answers an empty list with 400)', () => {
    expect(sectionsQuery([])).toBeNull()
  })
})

describe('file names', () => {
  it('dates the file in local time', () => {
    expect(fileDate(NOW)).toBe('2026-11-29')
    expect(fileDate(new Date(2026, 0, 3))).toBe('2026-01-03')
  })

  it('names the I/O file <instance>-io-<date>.openlive.json', () => {
    expect(ioFileName('openlivedev', NOW)).toBe('openlivedev-io-2026-11-29.openlive.json')
  })

  it('names the production file <production name>-<date>.openlive.json', () => {
    expect(productionFileName('Friday Match', NOW)).toBe('Friday Match-2026-11-29.openlive.json')
  })

  it('replaces characters file systems refuse and falls back when nothing is left', () => {
    expect(productionFileName('Cup: Final / Leg 2?', NOW)).toBe('Cup- Final - Leg 2--2026-11-29.openlive.json')
    expect(productionFileName('  ..  ', NOW)).toBe('production-2026-11-29.openlive.json')
    expect(safeFileNamePart('a\u0000b\tc  d', 'x')).toBe('a-b-c d')
  })

  it('takes the instance name from the backend URL', () => {
    expect(instanceName('https://olivedev-openlivedev.eyevinn-open-live.auto.prod-se.osaas.io')).toBe('openlivedev')
    expect(instanceName('http://localhost:3000')).toBe('localhost')
    expect(instanceName('https://open-live.example.com/')).toBe('open-live')
    expect(instanceName('http://127.0.0.1:8080')).toBe('127.0.0.1')
    expect(instanceName('not a url')).toBe('open-live')
  })
})

describe('serializeConfigFile', () => {
  it('writes the response as received, adding nothing', () => {
    const file: ConfigFile = {
      format: 'open-live-config', schemaVersion: 1, kind: 'io', exportedAt: '2026-11-29T09:05:00.000Z',
      openLiveVersion: '1.2.3', sections: ['sources'], sources: [{ ref: 's1', name: 'Cam', passphraseSet: true }],
    }
    expect(JSON.parse(serializeConfigFile(file))).toEqual(file)
  })
})

function fakeEnv(picker?: ShowSaveFilePicker) {
  const anchor = { href: '', download: '', rel: '', click: vi.fn(), remove: vi.fn() }
  const env: SaveEnv = {
    showSaveFilePicker: picker,
    document: {
      createElement: vi.fn(() => anchor),
      body: { appendChild: vi.fn() },
    } as unknown as Document,
    URL: { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() },
  }
  return { env, anchor }
}

function domError(name: string): Error {
  const err = new Error(name)
  err.name = name
  return err
}

describe('saveFile', () => {
  it('uses showSaveFilePicker when the browser has it (Chrome, Edge)', async () => {
    const write = vi.fn(() => Promise.resolve())
    const close = vi.fn(() => Promise.resolve())
    const picker = vi.fn<ShowSaveFilePicker>(() => Promise.resolve({ createWritable: () => Promise.resolve({ write, close }) }))
    const { env, anchor } = fakeEnv(picker)

    expect(saveMode(env)).toBe('picker')
    await expect(saveFile('{}', 'a.openlive.json', env)).resolves.toBe('saved')
    expect(picker).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: 'a.openlive.json' }))
    expect(write).toHaveBeenCalledWith('{}')
    expect(close).toHaveBeenCalled()
    expect(anchor.click).not.toHaveBeenCalled()
  })

  it('falls back to an <a download> without the picker (Safari, Firefox)', async () => {
    const { env, anchor } = fakeEnv()

    expect(saveMode(env)).toBe('download')
    await expect(saveFile('{}', 'a.openlive.json', env)).resolves.toBe('downloaded')
    expect(anchor.download).toBe('a.openlive.json')
    expect(anchor.href).toBe('blob:x')
    expect(anchor.click).toHaveBeenCalled()
    expect(env.URL.revokeObjectURL).toHaveBeenCalledWith('blob:x')
  })

  it('does nothing when the user cancels the picker', async () => {
    const { env, anchor } = fakeEnv(() => Promise.reject(domError('AbortError')))
    await expect(saveFile('{}', 'a.openlive.json', env)).resolves.toBe('cancelled')
    expect(anchor.click).not.toHaveBeenCalled()
  })

  it('downloads instead when the picker is not allowed (user gesture expired)', async () => {
    const { env, anchor } = fakeEnv(() => Promise.reject(domError('SecurityError')))
    await expect(saveFile('{}', 'a.openlive.json', env)).resolves.toBe('downloaded')
    expect(anchor.click).toHaveBeenCalled()
  })

  it('rethrows other picker failures', async () => {
    const { env } = fakeEnv(() => Promise.reject(new TypeError('boom')))
    await expect(saveFile('{}', 'a.openlive.json', env)).rejects.toThrow('boom')
  })

  it('says which of the two applies', () => {
    expect(saveModeNote('picker')).toMatch(/ask where to save/)
    expect(saveModeNote('download')).toMatch(/download/)
  })
})

describe('exportErrorMessage', () => {
  it('names a bad section list (400) with the backend message', () => {
    expect(exportErrorMessage(new ApiError('Unknown section(s): foo', 400))).toBe(
      'The server refused the section list: Unknown section(s): foo',
    )
  })

  it('says the production was not found (404)', () => {
    expect(exportErrorMessage(new ApiError('Production not found', 404))).toMatch(/^Production not found/)
  })

  it('says the database read failed (503)', () => {
    expect(exportErrorMessage(new ApiError('Database unavailable', 503))).toMatch(/could not read the configuration from its database \(503\)/)
  })

  it('passes other errors through', () => {
    expect(exportErrorMessage(new ApiError('Bad gateway', 502))).toBe('Could not export the configuration (502): Bad gateway')
    expect(exportErrorMessage(new TypeError('Failed to fetch'))).toBe('Could not save the file: Failed to fetch')
    expect(exportErrorMessage('x')).toBe('Could not save the file.')
  })
})
