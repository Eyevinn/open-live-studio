// @vitest-environment jsdom
/**
 * New-look Guests panel (OL-113, #316): slot state, invite with label and
 * lifetime, copy and revoke, remove, return sound, a clear warning for a guest
 * without picture or sound, and talkback held / latched / listen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useGuestsStore, type GuestView } from '@/store/guests.store'
import { useIntercomStore } from '@/store/intercom.store'
import { useProductionStore } from '@/store/production.store'
import type { Production } from '@/store/productions.store'
import { guestsApi } from '@/lib/api'
import { FakePeerConnection, FakeStream, FakeTrack, makeTalkbackFetch } from '@/lib/talkback.test-helpers'
import { NlGuestPanel } from './NlGuestPanel'

vi.mock('@/lib/sat', () => ({
  authenticateWithOpenLive: vi.fn(async () => 0),
  getApiToken: vi.fn(async () => 'crew-token'),
}))
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...actual,
    guestsApi: {
      ...actual.guestsApi,
      listInvites: vi.fn(async () => []),
      listGuests: vi.fn(async () => []),
      kickGuest: vi.fn(async () => undefined),
      revokeInvite: vi.fn(async () => undefined),
      createInvite: vi.fn(async (_p: string, body: { mixerInput: string; label?: string; expiresInS?: number }) => ({
        id: 'inv1', productionId: 'p1', mixerInput: body.mixerInput, label: body.label,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(), joinUrl: 'https://join.example/#t',
      })),
    },
  }
})

function production(overrides: Partial<Production> = {}): Production {
  return {
    id: 'p1',
    name: 'Show',
    status: 'active',
    sources: [{ sourceId: 'Whip', mixerInput: 'video_in_15', returnFeed: { synced: 'program' } }],
    graphicAssignments: [],
    outputAssignments: [],
    ...overrides,
  } as Production
}

const guest = (overrides: Partial<GuestView> = {}): GuestView => ({
  guestId: 'g1', mixerInput: 'video_in_15', state: 'joined', label: 'Ana', intercomLine: '7', muted: false, ...overrides,
})

beforeEach(() => {
  FakePeerConnection.instances = []
  vi.stubGlobal('RTCPeerConnection', FakePeerConnection)
  vi.stubGlobal('fetch', makeTalkbackFetch().fetch)
  const micTrack = new FakeTrack('mic')
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: vi.fn(async () => new FakeStream([micTrack])),
      enumerateDevices: vi.fn(async () => []),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    },
  })
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async () => {})
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  useGuestsStore.getState().reset()
  useIntercomStore.setState({ micActive: false, localStream: null, micDeviceId: null })
  useProductionStore.setState({ pgmInput: null, pvwInput: null })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function renderPanel(send = vi.fn()) {
  const utils = render(<NlGuestPanel production={production()} send={send} onHide={() => {}} />)
  await act(async () => {})
  return { ...utils, send }
}

const seedGuest = (g: GuestView) => act(() => { useGuestsStore.getState().applyGuestState(g) })

describe('NlGuestPanel', () => {
  it('invites a guest with a label and lifetime, then copies and revokes the link', async () => {
    await renderPanel()
    expect(screen.getByText('Free')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Invite for slot 1' }))
    fireEvent.change(screen.getByLabelText('Guest label'), { target: { value: 'Bo' } })
    fireEvent.change(screen.getByLabelText('Invite lifetime'), { target: { value: '3600' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create invite' }))
    await waitFor(() => expect(guestsApi.createInvite).toHaveBeenCalledWith('p1', { mixerInput: 'video_in_15', expiresInS: 3600, label: 'Bo' }))

    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    fireEvent.click(await screen.findByRole('button', { name: 'Copy the invite link for slot 1' }))
    expect(writeText).toHaveBeenCalledWith('https://join.example/#t')

    fireEvent.click(screen.getByRole('button', { name: 'Revoke the invite for slot 1' }))
    expect(guestsApi.revokeInvite).toHaveBeenCalledWith('p1', 'inv1')
  })

  it('shows the slot state as text, sets the return sound and removes a guest', async () => {
    const { send } = await renderPanel()
    seedGuest(guest({ intercomLine: undefined }))
    expect(screen.getByText('Joined').getAttribute('data-state')).toBe('on')

    act(() => { useProductionStore.setState({ pgmInput: 'video_in_15' }) })
    expect(screen.getByText('On air').getAttribute('data-state')).toBe('onAir')

    fireEvent.click(screen.getByRole('button', { name: 'Mix-minus' }))
    expect(send).toHaveBeenCalledWith({ type: 'RETURN_SET', mixerInput: 'video_in_15', mode: 'program-minus' })

    fireEvent.click(screen.getByRole('button', { name: 'Remove guest (Ana)' }))
    expect(guestsApi.kickGuest).toHaveBeenCalledWith('p1', 'g1')
  })

  it('gives a guest without sound a clear warning with text', async () => {
    await renderPanel()
    seedGuest(guest())
    act(() => { useGuestsStore.getState().applyGuestHealth('video_in_15', { media: ['audio'] }) })
    expect(screen.getByRole('alert').textContent).toMatch(/^Warning: Guest 1: no audio/i)
  })

  it('talks while the button is held and stops on release; latch and listen toggle', async () => {
    await renderPanel()
    seedGuest(guest())
    expect(screen.getByLabelText('Talkback microphone')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Open talkback to Ana/ }))
    const talk = await screen.findByRole('button', { name: 'Talk to Ana (hold)' })
    await waitFor(() => expect(talk).toHaveProperty('disabled', false))
    const whipPc = FakePeerConnection.instances.find((pc) => pc.transceivers[0]?.direction === 'sendonly')!
    const sent = () => whipPc.transceivers[0]!.sender.track!
    expect(sent().enabled).toBe(false)

    fireEvent.pointerDown(talk, { button: 0, pointerId: 1 })
    expect(sent().enabled).toBe(true)
    expect(talk.getAttribute('aria-pressed')).toBe('true')
    fireEvent.pointerUp(talk, { button: 0, pointerId: 1 })
    expect(sent().enabled).toBe(false)

    // Keyboard: held Space talks, releasing it stops.
    fireEvent.keyDown(talk, { key: ' ' })
    expect(sent().enabled).toBe(true)
    fireEvent.keyUp(talk, { key: ' ' })
    expect(sent().enabled).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Latch talk to Ana' }))
    expect(sent().enabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Latch talk to Ana' }))
    expect(sent().enabled).toBe(false)

    const listen = screen.getByRole('button', { name: 'Listen to Ana' })
    expect(listen.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(listen)
    expect(screen.getByRole('button', { name: 'Listen to Ana' }).getAttribute('aria-pressed')).toBe('false')
  })
})
