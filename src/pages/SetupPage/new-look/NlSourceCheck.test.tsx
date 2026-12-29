// @vitest-environment jsdom
/**
 * The Check button of a source in the new look (OL-120, open-live-studio#323):
 * every check result, and every failed request, is said in plain words; the
 * button waits for the answer; and what the source keeps of the check
 * (`lastCheck`) is shown and kept as the server keeps it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApiError, sourcesApi, type SourceCheckResult } from '@/lib/api'
import { CHECKING_TEXT, formatCheckTime } from '@/lib/source-check'
import { useProductionsStore, type Production } from '@/store/productions.store'
import { useSourcesStore, type Source } from '@/store/sources.store'
import { NlSourceCheck } from './NlSourceCheck'

const CHECKED_AT = '2026-12-29T10:00:00.000Z'
const BASE = { sourceId: 'cam-1', checkedAt: CHECKED_AT, durationMs: 2400 }
const CAM: Source = { id: 'cam-1', name: 'Camera 1', address: 'srt://cam1:9000?mode=caller', streamType: 'srt', status: 'inactive', color: '#fff' }
const check = vi.spyOn(sourcesApi, 'check')

function setup(source: Source = CAM) {
  useSourcesStore.setState({ sources: [source] })
  useProductionsStore.setState({
    productions: [{ id: 'p1', name: 'Evening News', status: 'active', sources: [], graphicAssignments: [], outputAssignments: [] } as Production],
  })
  return render(<NlSourceCheck sourceId={source.id} />)
}

function status(): HTMLElement {
  return screen.getByRole('status', { name: `Check of ${CAM.name}` })
}

async function press(result: SourceCheckResult | Error) {
  if (result instanceof Error) check.mockRejectedValueOnce(result)
  else check.mockResolvedValueOnce(result)
  fireEvent.click(screen.getByRole('button', { name: 'Check Camera 1' }))
  await waitFor(() => expect(status().textContent).not.toContain(CHECKING_TEXT))
}

beforeEach(() => { check.mockReset() })
afterEach(() => { cleanup() })

describe('Check button (OL-120)', () => {
  const cases: [string, SourceCheckResult, string[]][] = [
    ['sending', {
      ...BASE, result: 'sending', mode: 'caller', cleanup: 'done',
      video: { width: 1920, height: 1080, framerate: '50/1', interlaced: false },
      audioStreams: [{ index: 0, channels: 2 }, { index: 1, channels: 2 }],
    }, ['Sending', '1920×1080, 50 fps', '2 audio tracks: Stream 0 · 2 ch, Stream 1 · 2 ch']],
    ['sending sound only', {
      ...BASE, result: 'sending', mode: 'listener', cleanup: 'done', video: null, audioStreams: [{ index: 0 }],
    }, ['Sending', 'No picture (sound only)', '1 audio track: Stream 0']],
    ['waiting-for-connection', {
      ...BASE, result: 'waiting-for-connection', mode: 'listener', cleanup: 'done',
    }, ['Waiting for the camera', 'nothing arrived']],
    ['unreachable no-connection', {
      ...BASE, result: 'unreachable', mode: 'caller', reason: 'no-connection', cleanup: 'done',
    }, ['Cannot be reached', 'Nothing came back from the camera']],
    ['unreachable no-media', {
      ...BASE, result: 'unreachable', mode: 'caller', reason: 'no-media', cleanup: 'done',
    }, ['Cannot be reached', 'no picture or sound could be read']],
    ['unreachable flow-failed', {
      ...BASE, result: 'unreachable', mode: 'caller', reason: 'flow-failed', detail: 'pipeline error', cleanup: 'done',
    }, ['Cannot be reached', 'could not run the check', '(pipeline error)']],
    ['unreachable strom-cannot-receive', {
      ...BASE, result: 'unreachable', mode: 'listener', reason: 'strom-cannot-receive', detail: 'srt-listener-unsupported', cleanup: 'done',
    }, ['Cannot be reached', 'cannot receive this kind of address', '(srt-listener-unsupported)']],
    ['unreachable address-not-allowed', {
      ...BASE, result: 'unreachable', mode: 'caller', reason: 'address-not-allowed', cleanup: 'done',
    }, ['Cannot be reached', 'The address is not allowed']],
    ['unreachable passphrase-unreadable', {
      ...BASE, result: 'unreachable', mode: 'caller', reason: 'passphrase-unreadable', cleanup: 'done',
    }, ['Cannot be reached', 'The saved passphrase cannot be read']],
    ['unsupported-type', {
      ...BASE, result: 'unsupported-type', streamType: 'efp',
    }, ['Not supported', 'cannot be checked yet']],
    ['busy live', {
      ...BASE, result: 'busy', reason: 'live', productionId: 'p1',
    }, ['Busy', 'The source is in Evening News, which is running']],
    ['busy address-in-use', {
      ...BASE, result: 'busy', reason: 'address-in-use', productionId: 'p1', otherSourceId: 'cam-9',
    }, ['Busy', 'Another source with the same address is in Evening News']],
    ['busy checking', {
      ...BASE, result: 'busy', reason: 'checking',
    }, ['Busy', 'already being checked']],
    ['busy check-limit', {
      ...BASE, result: 'busy', reason: 'check-limit',
    }, ['Busy', 'Too many sources are being checked']],
    ['busy production-starting', {
      ...BASE, result: 'busy', reason: 'production-starting', productionId: 'p1',
    }, ['Busy', 'Evening News started with this source, so the check was stopped']],
  ]

  it.each(cases)('says %s in plain words', async (_name, result, texts) => {
    setup()
    await press(result)
    expect(check).toHaveBeenCalledWith('cam-1')
    for (const text of texts) expect(status().textContent).toContain(text)
    expect(status().textContent).toContain(`Checked ${formatCheckTime(CHECKED_AT)}`)
  })

  it.each([
    ['404', new ApiError('Not found', 404), 'This source no longer exists'],
    ['429', new ApiError('Too Many Requests', 429), 'Too many checks in a short time'],
    ['503', new ApiError('Strom unavailable', 503), 'The check could not run: Strom unavailable'],
    ['a network error', new Error('Failed to fetch'), 'The check could not run: Failed to fetch'],
  ])('says when the request fails (%s)', async (_name, err, text) => {
    setup()
    await press(err)
    expect(status().textContent).toContain(text)
  })

  it('waits for the answer, up to 15 s, and cannot be pressed twice', async () => {
    let resolve: (r: SourceCheckResult) => void = () => {}
    check.mockReturnValueOnce(new Promise((r) => { resolve = r }))
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Check Camera 1' }))
    const button = screen.getByRole('button', { name: 'Check Camera 1' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(button.textContent).toBe('Checking…')
    expect(status().textContent).toBe(CHECKING_TEXT)
    expect(CHECKING_TEXT).toContain('up to 15 seconds')
    await act(async () => { resolve({ ...BASE, result: 'waiting-for-connection', mode: 'listener', cleanup: 'done' }) })
    expect(button.disabled).toBe(false)
    expect(status().textContent).toContain('Waiting for the camera')
  })

  it('shows the last check the source kept, before any new check', () => {
    setup({ ...CAM, lastCheck: { result: 'unreachable', reason: 'no-connection', checkedAt: CHECKED_AT } })
    expect(status().textContent).toContain('Cannot be reached')
    expect(status().textContent).toContain(`Last checked ${formatCheckTime(CHECKED_AT)}`)
  })

  it('keeps the result on the source as the server does, but not busy or not supported', async () => {
    setup()
    await press({ ...BASE, result: 'unreachable', mode: 'caller', reason: 'no-connection', cleanup: 'done' })
    expect(useSourcesStore.getState().sources[0]!.lastCheck).toEqual({ result: 'unreachable', reason: 'no-connection', checkedAt: CHECKED_AT })
    await press({ ...BASE, checkedAt: '2026-12-29T10:05:00.000Z', result: 'busy', reason: 'checking' })
    expect(useSourcesStore.getState().sources[0]!.lastCheck?.checkedAt).toBe(CHECKED_AT)
    await press({
      ...BASE, checkedAt: '2026-12-29T10:06:00.000Z', result: 'sending', mode: 'caller', cleanup: 'done',
      video: { width: 1280, height: 720, framerate: '25/1', interlaced: false }, audioStreams: [],
    })
    expect(useSourcesStore.getState().sources[0]!.lastCheck).toEqual({
      result: 'sending', video: { width: 1280, height: 720, framerate: '25/1', interlaced: false }, checkedAt: '2026-12-29T10:06:00.000Z',
    })
  })

  it('has no Check button for a source type that is never checked', () => {
    setup({ ...CAM, id: 'h1', name: 'Scoreboard', streamType: 'html' })
    expect(screen.queryByRole('button', { name: /^Check/ })).toBeNull()
  })
})
