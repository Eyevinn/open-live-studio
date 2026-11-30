// @vitest-environment jsdom
/** Secrets a config restore left unset, kept in this browser (studio#266). */
import { afterEach, describe, expect, it } from 'vitest'
import { productionMissingSecrets } from '@/lib/configImport'
import { PENDING_SECRETS_KEY, dismissPendingSecret, hasPendingSecret, loadPendingSecrets, mergePendingSecrets, prunePendingSecrets, usePendingSecretsStore } from './pendingSecrets.store'

const LIVE = { sources: [], outputs: [{ id: 'o1', rtmp: { streamKeySet: true } }], storage: [] }

afterEach(() => {
  localStorage.clear()
  usePendingSecretsStore.setState({ items: [] })
})

describe('pending secrets', () => {
  it('merges one entry per item, fields unioned', () => {
    const merged = mergePendingSecrets(
      [{ kind: 'output', id: 'o1', name: 'Old', fields: ['passphrase'] }],
      [{ kind: 'output', id: 'o1', name: 'YouTube', fields: ['rtmp.streamKey'] }, { kind: 'storage', id: 'c1', name: 'S3', fields: [] }],
    )
    expect(merged).toEqual([{ kind: 'output', id: 'o1', name: 'YouTube', fields: ['passphrase', 'rtmp.streamKey'] }])
  })

  it('drops fields the live markers say are set, keeps those it cannot tell', () => {
    expect(prunePendingSecrets([
      { kind: 'output', id: 'o1', name: 'YouTube', fields: ['rtmp.streamKey'] },
      { kind: 'output', id: 'gone', name: 'Gone', fields: ['rtmp.streamKey'] },
    ], LIVE)).toEqual([{ kind: 'output', id: 'gone', name: 'Gone', fields: ['rtmp.streamKey'] }])
  })

  it('persists to localStorage and ignores malformed stored data', () => {
    usePendingSecretsStore.getState().add([{ kind: 'output', id: 'o1', name: 'YouTube', fields: ['rtmp.streamKey'] }])
    expect(loadPendingSecrets()).toEqual([{ kind: 'output', id: 'o1', name: 'YouTube', fields: ['rtmp.streamKey'] }])
    usePendingSecretsStore.getState().prune(LIVE)
    expect(usePendingSecretsStore.getState().items).toEqual([])
    expect(localStorage.getItem(PENDING_SECRETS_KEY)).toBeNull()

    localStorage.setItem(PENDING_SECRETS_KEY, JSON.stringify([{ kind: 'nope', id: 1 }, { kind: 'source', id: 's', name: 'S', fields: ['passphrase'] }]))
    expect(loadPendingSecrets()).toEqual([{ kind: 'source', id: 's', name: 'S', fields: ['passphrase'] }])
    localStorage.setItem(PENDING_SECRETS_KEY, '{not json')
    expect(loadPendingSecrets()).toEqual([])
  })
})

describe('run without passphrase (studio#269)', () => {
  const SOURCE = { kind: 'source' as const, id: 's1', name: 'Cam 1', fields: ['passphrase', 'auth.header.value'] }
  const OUTPUT = { kind: 'output' as const, id: 'o2', name: 'Feed', fields: ['passphrase'] }
  // Restored without a passphrase: the address carries none, so nothing says it is set.
  const RESTORED = {
    sources: [{ id: 's1', address: 'srt://:9000?mode=listener' }],
    outputs: [{ id: 'o2', name: 'Feed', outputType: 'mpegtssrt', url: 'srt://cdn.example.com:9000?mode=caller' }],
    storage: [],
  }
  const PRODUCTION = { sources: [{ sourceId: 's1' }], outputAssignments: [{ outputId: 'o2' }] }

  it('keeps an undecided passphrase pending (AC4)', () => {
    expect(prunePendingSecrets([SOURCE, OUTPUT], RESTORED)).toEqual([SOURCE, OUTPUT])
    expect(productionMissingSecrets(PRODUCTION, [SOURCE, OUTPUT], RESTORED).map((m) => [m.id, m.fields])).toEqual([
      ['s1', ['passphrase', 'auth.header.value']],
      ['o2', ['passphrase']],
    ])
  })

  it('drops only the dismissed field of the one item', () => {
    expect(dismissPendingSecret([SOURCE, OUTPUT], 'source', 's1', 'passphrase')).toEqual([
      { ...SOURCE, fields: ['auth.header.value'] },
      OUTPUT,
    ])
    expect(dismissPendingSecret([SOURCE, OUTPUT], 'output', 'o2', 'passphrase')).toEqual([SOURCE])
    expect(dismissPendingSecret([SOURCE, OUTPUT], 'output', 's1', 'passphrase')).toEqual([SOURCE, OUTPUT])
    expect(hasPendingSecret([SOURCE, OUTPUT], 'output', 'o2', 'passphrase')).toBe(true)
    expect(hasPendingSecret([SOURCE, OUTPUT], 'source', 'o2', 'passphrase')).toBe(false)
  })

  it('persists the dismissal, so no production warns after a reload (AC1, AC2)', () => {
    usePendingSecretsStore.getState().add([{ ...SOURCE, fields: ['passphrase'] }, OUTPUT])
    usePendingSecretsStore.getState().dismiss('source', 's1', 'passphrase')
    usePendingSecretsStore.getState().dismiss('output', 'o2', 'passphrase')
    expect(usePendingSecretsStore.getState().items).toEqual([])
    expect(localStorage.getItem(PENDING_SECRETS_KEY)).toBeNull()
    const reloaded = loadPendingSecrets()
    expect(productionMissingSecrets(PRODUCTION, reloaded, RESTORED)).toEqual([])
  })

  it('a dismissal of one item survives a reload while another stays pending', () => {
    usePendingSecretsStore.getState().add([{ ...SOURCE, fields: ['passphrase'] }, OUTPUT])
    usePendingSecretsStore.getState().dismiss('source', 's1', 'passphrase')
    expect(loadPendingSecrets()).toEqual([OUTPUT])
  })
})
