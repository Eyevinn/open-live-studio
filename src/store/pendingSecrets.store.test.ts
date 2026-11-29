// @vitest-environment jsdom
/** Secrets a config restore left unset, kept in this browser (studio#266). */
import { afterEach, describe, expect, it } from 'vitest'
import { PENDING_SECRETS_KEY, loadPendingSecrets, mergePendingSecrets, prunePendingSecrets, usePendingSecretsStore } from './pendingSecrets.store'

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
