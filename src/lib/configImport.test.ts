// @vitest-environment jsdom
/**
 * Restore-from-file logic (studio#266, OL-79b) against the plan/apply contract
 * in open-live `docs/openapi.yaml` (open-live#638 / #639).
 */
import { describe, expect, it } from 'vitest'
import { ApiError } from './api'
import type { ConfigFile } from './configFile'
import {
  NOT_A_CONFIG_FILE,
  REPLACE_ACTIVE_ITEM_REASON,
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
  missingSecretsMessage,
  parseConfigFileText,
  planErrorMessage,
  productionMissingSecrets,
  readConfigFile,
  replaceBlockedReason,
  resolutionChoices,
  secretIsSet,
  secretLabel,
  type ConfigImportApplyResult,
  type ConfigImportPlan,
  type PlanItem,
} from './configImport'

const FILE: ConfigFile = {
  format: 'open-live-config', schemaVersion: 1, kind: 'io', exportedAt: '2026-11-29T09:00:00.000Z',
  openLiveVersion: '1.2.3', sections: ['outputs'], outputs: [],
}

function item(overrides: Partial<PlanItem> & Pick<PlanItem, 'ref'>): PlanItem {
  return { kind: 'output', name: overrides.ref, status: 'new', ...overrides }
}

describe('parseConfigFileText', () => {
  it('accepts an open-live-config object', () => {
    const r = parseConfigFileText(JSON.stringify(FILE))
    expect(r).toEqual({ ok: true, file: FILE })
  })

  it('refuses text that is not JSON', () => {
    const r = parseConfigFileText('<html>')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.message).toMatch(/^This is not an Open Live configuration file\..*not valid JSON/)
  })

  it('refuses JSON that is not an Open Live config file', () => {
    for (const text of ['[]', 'null', '42', JSON.stringify({ format: 'something-else' }), JSON.stringify({ keymap: {} })]) {
      expect(parseConfigFileText(text)).toEqual({ ok: false, message: NOT_A_CONFIG_FILE })
    }
  })

  it('leaves the schema version to the server (it knows which versions it reads)', () => {
    expect(parseConfigFileText(JSON.stringify({ ...FILE, schemaVersion: 99 })).ok).toBe(true)
  })

  it('refuses a file over 10 MB without reading it', async () => {
    const big = { size: 11 * 1024 * 1024, text: () => Promise.reject(new Error('should not read')) } as unknown as Blob
    const r = await readConfigFile(big)
    expect(r.ok).toBe(false)
  })
})

describe('plan helpers', () => {
  const plan: ConfigImportPlan = {
    warnings: [],
    items: [
      item({ ref: 'o1', status: 'conflict', existingId: 'out-1', differingFields: ['url'] }),
      item({ ref: 'o2', status: 'conflict', existingId: 'out-2' }),
      item({ ref: 'o3', status: 'identical', existingId: 'out-3' }),
      item({ ref: 's1', kind: 'source', status: 'new' }),
      item({ ref: 'i1', kind: 'intercom', status: 'conflict', existingId: 'intercom' }),
    ],
  }

  it('groups by kind in Setup order', () => {
    expect(groupByKind(plan.items).map((g) => [g.kind, g.items.length])).toEqual([['source', 1], ['intercom', 1], ['output', 3]])
  })

  it('starts every conflict as Keep existing', () => {
    expect(defaultResolutions(plan)).toEqual({ o1: 'keepExisting', o2: 'keepExisting', i1: 'keepExisting' })
  })

  it('does not offer Keep both for the intercom connection', () => {
    expect(resolutionChoices({ kind: 'intercom' })).toEqual(['keepExisting', 'replace'])
    expect(resolutionChoices({ kind: 'output' })).toEqual(['keepExisting', 'replace', 'keepBoth'])
  })

  it('applies one choice to every conflict of a kind only', () => {
    const next = applyToKind(defaultResolutions(plan), plan, 'output', 'keepBoth')
    expect(next).toEqual({ o1: 'keepBoth', o2: 'keepBoth', i1: 'keepExisting' })
    expect(applyToKind(next, plan, 'intercom', 'keepBoth')).toEqual(next)
  })

  it('skips conflicts whose Replace is blocked when applying Replace to all', () => {
    const use = { sourceIds: new Set<string>(), outputIds: new Set(['out-2']) }
    expect(applyToKind(defaultResolutions(plan), plan, 'output', 'replace', use)).toMatchObject({ o1: 'replace', o2: 'keepExisting' })
  })

  it('flags invalid items', () => {
    expect(hasInvalid(plan)).toBe(false)
    expect(hasInvalid({ ...plan, items: [...plan.items, item({ ref: 'bad', status: 'invalid', reason: 'x' })] })).toBe(true)
  })
})

describe('replaceBlockedReason / activeUse', () => {
  const productions = [
    { status: 'active', sources: [{ sourceId: 'src-live' }], outputAssignments: [{ outputId: 'out-live' }] },
    { status: 'activating', sources: [], outputAssignments: [{ outputId: 'out-activating' }] },
    { status: 'inactive', sources: [{ sourceId: 'src-idle' }], outputAssignments: [{ outputId: 'out-idle' }] },
  ]
  const use = activeUse(productions)

  it('blocks Replace of a source or output an activating or active production uses', () => {
    expect(replaceBlockedReason(item({ ref: 'a', kind: 'source', existingId: 'src-live' }), use)).toBe(REPLACE_ACTIVE_ITEM_REASON)
    expect(replaceBlockedReason(item({ ref: 'b', existingId: 'out-live' }), use)).toBe(REPLACE_ACTIVE_ITEM_REASON)
    expect(replaceBlockedReason(item({ ref: 'c', kind: 'recording', existingId: 'out-activating' }), use)).toBe(REPLACE_ACTIVE_ITEM_REASON)
  })

  it('allows it for items only inactive productions use', () => {
    expect(replaceBlockedReason(item({ ref: 'a', kind: 'source', existingId: 'src-idle' }), use)).toBeNull()
    expect(replaceBlockedReason(item({ ref: 'b', existingId: 'out-idle' }), use)).toBeNull()
    expect(replaceBlockedReason(item({ ref: 'c', kind: 'graphic', existingId: 'out-live' }), use)).toBeNull()
  })
})

describe('buildApplyRequest', () => {
  const plan: ConfigImportPlan = {
    warnings: [],
    items: [item({ ref: 'o1', status: 'conflict', existingId: 'out-1' }), item({ ref: 'o2', status: 'new' })],
  }

  it.each(['keepExisting', 'replace', 'keepBoth'] as const)('sends %s for the conflict, keyed by ref', (choice) => {
    expect(buildApplyRequest(FILE, plan, { o1: choice }, 'new')).toEqual({ file: FILE, resolutions: { o1: choice } })
  })

  it('sends Keep existing for a conflict with no choice, and nothing for non-conflicts', () => {
    expect(buildApplyRequest(FILE, plan, { o2: 'replace' }, 'new')).toEqual({ file: FILE, resolutions: { o1: 'keepExisting' } })
  })

  it('omits resolutions when there are no conflicts', () => {
    expect(buildApplyRequest(FILE, { warnings: [], items: [] }, {}, 'new')).toEqual({ file: FILE })
  })

  it('sends the production mode, with targetId for replace', () => {
    const prodPlan: ConfigImportPlan = { warnings: [], items: [], production: { ref: 'p', name: 'Show', nameTaken: true, existingId: 'prod-1' } }
    expect(buildApplyRequest(FILE, prodPlan, {}, 'new').production).toEqual({ mode: 'new' })
    expect(buildApplyRequest(FILE, prodPlan, {}, 'replace').production).toEqual({ mode: 'replace', targetId: 'prod-1' })
    const free = { ...prodPlan, production: { ref: 'p', name: 'Show', nameTaken: false } }
    expect(buildApplyRequest(FILE, free, {}, 'replace').production).toEqual({ mode: 'new' })
  })
})

describe('secrets', () => {
  it('takes stream keys, storage secret keys and HTML header credentials in the dialog', () => {
    expect(canEnterNow('output', 'rtmp.streamKey')).toBe(true)
    expect(canEnterNow('storage', 'secretKey')).toBe(true)
    expect(canEnterNow('source', 'auth.header.value')).toBe(true)
    expect(canEnterNow('source', 'passphrase')).toBe(false)
    expect(canEnterNow('gateway', 'token')).toBe(false)
    expect(canEnterNow('intercom', 'apiKey')).toBe(false)
  })

  it('lets an SRT passphrase be left out, and no other secret (studio#269)', () => {
    expect(canRunWithout('source', 'passphrase')).toBe(true)
    expect(canRunWithout('output', 'passphrase')).toBe(true)
    expect(canRunWithout('output', 'rtmp.streamKey')).toBe(false)
    expect(canRunWithout('storage', 'secretKey')).toBe(false)
    expect(canRunWithout('source', 'auth.header.value')).toBe(false)
  })

  it('links each kind to its edit dialog', () => {
    expect(editLink('output', 'out 1')).toBe('/setup?tab=outputs&edit=out%201')
    expect(editLink('recording', 'r1')).toBe('/setup?tab=outputs&edit=r1')
    expect(editLink('source', 's1')).toBe('/setup?tab=sources&edit=s1')
    expect(editLink('storage', 'c1')).toBe('/setup?tab=storage&edit=c1')
    expect(editLink('intercom', 'intercom')).toBe('/setup?tab=intercom')
    expect(editLink('gateway', 'g1')).toBe('/setup?tab=gateways')
  })

  it('names a storage token as the TAMS gateway token, set in its edit dialog (OL-83 §8.6)', () => {
    expect(secretLabel('token', 'storage')).toBe('TAMS gateway token')
    expect(secretLabel('token', 'gateway')).toBe('gateway token')
    expect(secretLabel('token')).toBe('gateway token')
    expect(secretLabel('secretKey', 'storage')).toBe('secret key')
    expect(canEnterNow('storage', 'token')).toBe(false)
    expect(canRunWithout('storage', 'token')).toBe(false)
  })

  it('reads the live markers', () => {
    const live = {
      sources: [
        { id: 's1', address: 'srt://:9000?mode=listener&passphrase=***' },
        { id: 's2', address: 'srt://:9001?mode=listener', auth: { header: { valueSet: true } } },
      ],
      outputs: [{ id: 'o1', rtmp: { streamKeySet: false } }, { id: 'o2', url: 'srt://:9100?passphrase=***' }],
      // A TAMS gateway carries `tokenSet`, not `secretKeySet` (OL-82 §3.1).
      storage: [{ id: 'c1', secretKeySet: true }, { id: 'c2', tokenSet: true }],
      intercom: { tokenSet: false, whipKeySet: true },
    }
    expect(secretIsSet('source', 's1', 'passphrase', live)).toBe(true)
    expect(secretIsSet('source', 's2', 'passphrase', live)).toBe(false)
    expect(secretIsSet('source', 's2', 'auth.header.value', live)).toBe(true)
    expect(secretIsSet('output', 'o1', 'rtmp.streamKey', live)).toBe(false)
    expect(secretIsSet('recording', 'o2', 'passphrase', live)).toBe(true)
    expect(secretIsSet('storage', 'c1', 'secretKey', live)).toBe(true)
    expect(secretIsSet('storage', 'c2', 'token', live)).toBe(true)
    expect(secretIsSet('storage', 'c2', 'secretKey', live)).toBe(false)
    expect(secretIsSet('intercom', 'intercom', 'apiKey', live)).toBe(false)
    expect(secretIsSet('intercom', 'intercom', 'whipKey', live)).toBe(true)
    expect(secretIsSet('output', 'missing', 'rtmp.streamKey', live)).toBeNull()
    expect(secretIsSet('gateway', 'g1', 'token', live)).toBeNull()
  })

  it('names applied items from the result, else from the plan', () => {
    const result: ConfigImportApplyResult = {
      created: [{ kind: 'output', ref: 'o1', id: 'out-9', name: 'YouTube (restored)' }],
      reused: [], replaced: [], renamed: [], skipped: [],
      refMap: { o1: 'out-9', s1: 'src-1' }, needsSecret: [],
    }
    const plan: ConfigImportPlan = { warnings: [], items: [item({ ref: 's1', kind: 'source', name: 'Cam 1' })] }
    expect(appliedName(result, plan, 'out-9')).toBe('YouTube (restored)')
    expect(appliedName(result, plan, 'src-1')).toBe('Cam 1')
  })
})

describe('productionMissingSecrets', () => {
  const prod = { sources: [{ sourceId: 'src-1' }], outputAssignments: [{ outputId: 'out-yt' }, { outputId: 'out-rec' }] }
  const outputs = [
    { id: 'out-yt', name: 'YouTube', outputType: 'rtmp', rtmp: { streamKeySet: false } },
    { id: 'out-rec', name: 'Recorder', outputType: 'recording', connectionId: 'c1' },
    { id: 'out-other', name: 'Other', outputType: 'rtmp', rtmp: { streamKeySet: false } },
  ]
  const live = {
    sources: [{ id: 'src-1', address: 'srt://:9000?mode=listener' }],
    outputs,
    storage: [{ id: 'c1', secretKeySet: false }],
  }

  it('lists used items a restore left without a secret, and assigned RTMP outputs with no key', () => {
    const pending = [
      { kind: 'source' as const, id: 'src-1', name: 'Cam 1', fields: ['passphrase'] },
      { kind: 'storage' as const, id: 'c1', name: 'Archive', fields: ['secretKey'] },
      { kind: 'output' as const, id: 'out-yt', name: 'YouTube', fields: ['rtmp.streamKey'] },
      { kind: 'source' as const, id: 'src-unused', name: 'Unused', fields: ['passphrase'] },
    ]
    const missing = productionMissingSecrets(prod, pending, live)
    expect(missing).toEqual([
      { kind: 'source', id: 'src-1', name: 'Cam 1', fields: ['passphrase'] },
      { kind: 'storage', id: 'c1', name: 'Archive', fields: ['secretKey'] },
      { kind: 'output', id: 'out-yt', name: 'YouTube', fields: ['rtmp.streamKey'] },
    ])
    expect(missingSecretsMessage(missing)).toBe('Set before going live: Cam 1 (SRT passphrase); Archive (secret key); YouTube (stream key).')
  })

  it("counts a tams output's TAMS gateway as used, and names its token", () => {
    const tamsProd = { sources: [], outputAssignments: [{ outputId: 'out-tams' }] }
    const tamsLive = {
      sources: [],
      outputs: [{ id: 'out-tams', name: 'Replay', outputType: 'tams', connectionId: 'c-tams' }],
      storage: [{ id: 'c-tams', tokenSet: false }],
    }
    const pending = [{ kind: 'storage' as const, id: 'c-tams', name: 'Replay gateway', fields: ['token'] }]
    const missing = productionMissingSecrets(tamsProd, pending, tamsLive)
    expect(missing).toEqual([{ kind: 'storage', id: 'c-tams', name: 'Replay gateway', fields: ['token'] }])
    expect(missingSecretsMessage(missing)).toBe('Set before going live: Replay gateway (TAMS gateway token).')
    const tokenSet = { ...tamsLive, storage: [{ id: 'c-tams', tokenSet: true }] }
    expect(productionMissingSecrets(tamsProd, pending, tokenSet)).toEqual([])
  })

  it('is empty once the markers say the secrets are set', () => {
    const pending = [{ kind: 'output' as const, id: 'out-yt', name: 'YouTube', fields: ['rtmp.streamKey'] }]
    const setLive = { ...live, outputs: outputs.map((o) => (o.id === 'out-yt' ? { ...o, rtmp: { streamKeySet: true } } : o)) }
    expect(productionMissingSecrets(prod, pending, setLive)).toEqual([])
  })
})

describe('error messages', () => {
  it('passes the server reason for a refused file through (newer version, not a config file)', () => {
    const msg = 'This file has schemaVersion 2, but this server reads schemaVersion 1 and older. Update Open Live to import it.'
    expect(planErrorMessage(new ApiError(msg, 400))).toBe(msg)
    expect(planErrorMessage(new ApiError('Invalid config file: kind must be "io" or "production"', 400)))
      .toBe('This file can\'t be restored: Invalid config file: kind must be "io" or "production".')
    expect(planErrorMessage(new ApiError('Database unavailable', 503))).toMatch(/Nothing was changed/)
  })

  it("shows the server's 400 for an OL-81 TAMS layout file as written (OL-82 §6)", () => {
    const msg = 'This file uses the TAMS layout of an OL-81 development build (tams section, tamsCapture or capture), ' +
      'which this version no longer reads. Export it again from this version.'
    expect(planErrorMessage(new ApiError(msg, 400))).toBe(msg)
  })

  it('says nothing changed for every apply refusal except a failed rollback', () => {
    for (const status of [400, 404, 409, 422, 503]) {
      expect(applyErrorMessage(new ApiError('Refused', status))).toMatch(/Nothing was changed/)
    }
    expect(applyErrorMessage(new ApiError('could not restore out-1', 500))).toMatch(/could not be fully undone: could not restore out-1/)
  })
})
