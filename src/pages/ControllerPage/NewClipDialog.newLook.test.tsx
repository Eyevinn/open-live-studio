// @vitest-environment jsdom
/**
 * New clip in the new look (OL-136, #401): the form, the "Clip added" step and
 * the bucket browser use the new-look controls (no orange, no capitalised
 * labels or column headings) and keep every Classic behaviour. Classic renders
 * as before.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NewClipDialog } from './NewClipDialog'
import { useLookStore } from '@/store/look.store'
import { useSourcesStore, type Source } from '@/store/sources.store'
import { useStorageStore } from '@/store/storage.store'
import { useProductionStore } from '@/store/production.store'
import { storageConnectionsApi, type ApiS3StorageConnection, type StorageListPage } from '@/lib/api'

const sourcesInitial = useSourcesStore.getState()
const storageInitial = useStorageStore.getState()
const productionInitial = useProductionStore.getState()

const clipConnection: ApiS3StorageConnection = {
  id: 'clips',
  name: 'Clip store',
  endpoint: 'https://s3.example.com',
  region: 'eu-north-1',
  useSsl: true,
  defaultBucket: 'my-clips',
  role: 'clip',
  accessKey: 'AK',
  secretKeySet: true,
  createdAt: null,
  updatedAt: null,
}

const rootPage: StorageListPage = {
  bucket: 'my-clips',
  prefix: '',
  folders: [{ prefix: 'highlights/' }],
  objects: [{ key: 'intro.mp4', name: 'intro.mp4', size: 2048, lastModified: '' }],
}

const slots = [
  { mixerInput: 'video_in_3', name: 'Clip 1' },
  { mixerInput: 'video_in_4', name: 'Clip 2' },
]

let addSource: ReturnType<typeof vi.fn>

beforeEach(() => {
  addSource = vi.fn(async (s: Omit<Source, 'id'>) => ({ ...s, id: 'clip-new' }) as Source)
  useSourcesStore.setState({ addSource: addSource as unknown as typeof sourcesInitial.addSource })
  useStorageStore.setState({ connections: [clipConnection], loaded: true, loadError: null, fetchAll: async () => {} })
  useProductionStore.setState({ clipStates: {} })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useLookStore.setState({ look: 'classic' })
  useSourcesStore.setState(sourcesInitial, true)
  useStorageStore.setState(storageInitial, true)
  useProductionStore.setState(productionInitial, true)
})

/** Every class name inside the open dialogs. */
function dialogClasses(): string {
  return screen.getAllByRole('dialog').flatMap((d) => [d, ...Array.from(d.querySelectorAll('*'))])
    .map((el) => el.getAttribute('class') ?? '').join(' ')
}

function expectNewLookStyle() {
  const classes = dialogClasses()
  expect(classes).not.toMatch(/orange|uppercase|--color-accent|--color-border/)
}

function renderDialog(onCue = vi.fn(), onClose = vi.fn()) {
  render(<NewClipDialog open slots={slots} onCue={onCue} onClose={onClose} />)
  return { onCue, onClose }
}

describe('NewClipDialog in the new look', () => {
  beforeEach(() => { useLookStore.setState({ look: 'new' }) })

  it('uses sentence-case labels, a purple chosen type and new-look buttons, with no orange', () => {
    renderDialog()
    expect(screen.getByLabelText('Name')).toBeTruthy()
    expect(screen.getByLabelText('Clip URL')).toBeTruthy()
    const type = screen.getByRole('group', { name: 'Reference type' })
    expect(within(type).getByRole('button', { name: 'URL' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Save' }).className).toContain('--nl-accent-fill')
    expectNewLookStyle()

    fireEvent.click(within(type).getByRole('button', { name: 'S3' }))
    expect(within(type).getByRole('button', { name: 'S3' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByLabelText('Storage connection')).toBeTruthy()
    expect(screen.getByLabelText('Bucket')).toBeTruthy()
    expect(screen.getByLabelText('Object key')).toBeTruthy()
    expectNewLookStyle()
  })

  it('shows a missing name, a wrong address and a failed save in the window', async () => {
    renderDialog()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByRole('alert').textContent).toBe('Name is required')

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Highlights' } })
    fireEvent.change(screen.getByLabelText('Clip URL'), { target: { value: 'ftp://nope' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByRole('alert').textContent).toBe('Must be a valid http:// or https:// URL')
    expect(addSource).not.toHaveBeenCalled()

    addSource.mockRejectedValueOnce(new Error('Server said no'))
    fireEvent.change(screen.getByLabelText('Clip URL'), { target: { value: 'https://example.com/clip.mp4' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Server said no'))
    expect(screen.getByRole('alert').className).toContain('--nl-warning')
  })

  it('adds a clip from a URL and cues it into a slot; an on-air slot cannot be chosen', async () => {
    useProductionStore.setState({ clipStates: { video_in_3: { mixerInput: 'video_in_3', state: 'playing', clipId: 'x', positionMs: 0, durationMs: 1000 } } })
    const { onCue, onClose } = renderDialog()
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Highlights' } })
    fireEvent.change(screen.getByLabelText('Clip URL'), { target: { value: 'https://example.com/clip.mp4' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await screen.findByText('Clip added')
    expect(addSource).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Highlights',
      streamType: 'clip',
      address: JSON.stringify({ type: 'url', url: 'https://example.com/clip.mp4' }),
    }))
    const slot = screen.getByLabelText('Slot to cue the new clip into') as HTMLSelectElement
    expect((within(slot).getByRole('option', { name: 'Clip 1 (on air)' }) as HTMLOptionElement).disabled).toBe(true)
    expect(slot.value).toBe('video_in_4')
    expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy()
    expectNewLookStyle()

    fireEvent.click(screen.getByRole('button', { name: 'Cue into slot' }))
    expect(onCue).toHaveBeenCalledWith('video_in_4', 'clip-new')
    expect(onClose).toHaveBeenCalled()
  })

  it('adds a clip from S3 by picking the file with Browse; Escape closes only the browser', async () => {
    const list = vi.spyOn(storageConnectionsApi, 'listObjects').mockResolvedValue(rootPage)
    renderDialog()
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Intro' } })
    fireEvent.click(screen.getByRole('button', { name: 'S3' }))
    fireEvent.change(screen.getByLabelText('Storage connection'), { target: { value: 'clips' } })
    expect((screen.getByLabelText('Bucket') as HTMLInputElement).value).toBe('my-clips')

    fireEvent.click(screen.getByRole('button', { name: 'Browse' }))
    await screen.findByText('intro.mp4')
    expect(list).toHaveBeenCalledWith('clips', expect.objectContaining({ bucket: 'my-clips', prefix: '' }))
    expect(screen.getAllByRole('dialog')).toHaveLength(2)
    expect(screen.getByText('Last modified')).toBeTruthy()
    // Every row is a button with a visible focus outline; headings are not capitalised.
    const rows = screen.getAllByRole('button').filter((b) => b.className.includes('grid-cols-[1fr_6rem_11rem]'))
    expect(rows).toHaveLength(2)
    for (const row of rows) expect(row.className).toContain('focus-visible:outline-[var(--nl-accent)]')
    expectNewLookStyle()

    // The breadcrumb back to the bucket is purple text, not orange.
    fireEvent.click(screen.getByText('highlights/'))
    expect((await screen.findByRole('button', { name: 'my-clips' })).className).toContain('--nl-accent-text')
    expectNewLookStyle()

    // Escape closes the browser only; New clip stays open.
    act(() => { fireEvent.keyDown(document, { key: 'Escape' }) })
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(screen.getByText('New clip')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Browse' }))
    fireEvent.click(await screen.findByText('intro.mp4'))
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect((screen.getByLabelText('Object key') as HTMLInputElement).value).toBe('intro.mp4')

    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Clip added')
    expect(addSource).toHaveBeenCalledWith(expect.objectContaining({
      address: JSON.stringify({ type: 's3', bucket: 'my-clips', key: 'intro.mp4', connectionId: 'clips' }),
    }))
  })

  it('asks for a bucket in the new style when the connection has none, and shows a wrong bucket', async () => {
    vi.spyOn(storageConnectionsApi, 'listObjects').mockResolvedValue(rootPage)
    renderDialog()
    fireEvent.click(screen.getByRole('button', { name: 'S3' }))
    fireEvent.click(screen.getByRole('button', { name: 'Browse' }))
    const browser = screen.getAllByRole('dialog')[1] as HTMLElement
    fireEvent.change(within(browser).getByLabelText('Bucket'), { target: { value: 'Bad_Bucket' } })
    fireEvent.click(within(browser).getByRole('button', { name: 'List' }))
    expect(within(browser).getByRole('alert').textContent).toMatch(/Invalid bucket/)
    expectNewLookStyle()
  })
})

describe('NewClipDialog in Classic', () => {
  it('keeps the Classic labels, fields and buttons', () => {
    renderDialog()
    expect(screen.queryByTestId('nl-modal')).toBeNull()
    const nameLabel = screen.getByText('Name')
    expect(nameLabel.className).toContain('uppercase')
    expect(screen.getByText('Reference Type').className).toContain('uppercase')
    expect(screen.getByRole('button', { name: 'URL' }).className).toContain('--color-accent')
    expect(screen.getByRole('button', { name: 'Save' }).className).toContain('--color-accent')
  })

  it('keeps the Classic bucket browser', async () => {
    vi.spyOn(storageConnectionsApi, 'listObjects').mockResolvedValue(rootPage)
    renderDialog()
    fireEvent.click(screen.getByRole('button', { name: 'S3' }))
    fireEvent.change(screen.getByDisplayValue('Default (instance storage)'), { target: { value: 'clips' } })
    fireEvent.click(screen.getByRole('button', { name: 'Browse' }))
    await screen.findByText('intro.mp4')
    expect(screen.getByText('Name', { selector: 'span' }).parentElement?.className).toContain('uppercase')
    fireEvent.click(screen.getByText('highlights/'))
    expect((await screen.findByRole('button', { name: 'my-clips' })).className).toContain('text-orange-500')
  })
})
