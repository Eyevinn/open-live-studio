import { describe, expect, it } from 'vitest'
import {
  channelMode,
  groupNote,
  isHeardInProgram,
  programPath,
  type ProgramPath,
  type ProgramPathAudioState,
} from './heard-in-program'

const on: ProgramPath = { mode: 'on', sourceOnAir: false, level: 1, groups: [], mainMuted: false, mainLevel: 1 }

describe('isHeardInProgram (the red dot, OL-111a)', () => {
  it('channel on: heard', () => {
    expect(isHeardInProgram(on)).toBe(true)
  })

  it('channel off: not heard, even with its source on air', () => {
    expect(isHeardInProgram({ ...on, mode: 'off' })).toBe(false)
    expect(isHeardInProgram({ ...on, mode: 'off', sourceOnAir: true })).toBe(false)
  })

  it('AFV with the source on air: heard', () => {
    expect(isHeardInProgram({ ...on, mode: 'afv', sourceOnAir: true })).toBe(true)
  })

  it('AFV with the source off air: not heard', () => {
    expect(isHeardInProgram({ ...on, mode: 'afv', sourceOnAir: false })).toBe(false)
  })

  it('fader all the way down: not heard', () => {
    expect(isHeardInProgram({ ...on, level: 0 })).toBe(false)
    expect(isHeardInProgram({ ...on, level: 0.001 })).toBe(true)
  })

  it('group off: not heard; group on: heard (a grouped channel reaches Main only through its groups)', () => {
    expect(isHeardInProgram({ ...on, groups: [{ bus: 1, muted: true, level: 1 }] })).toBe(false)
    expect(isHeardInProgram({ ...on, groups: [{ bus: 1, muted: false, level: 1 }] })).toBe(true)
    expect(isHeardInProgram({ ...on, groups: [{ bus: 1, muted: false, level: 0 }] })).toBe(false)
  })

  it('in two groups: heard while at least one is on', () => {
    const g1off = { bus: 1, muted: true, level: 1 }
    const g2on = { bus: 2, muted: false, level: 1 }
    expect(isHeardInProgram({ ...on, groups: [g1off, g2on] })).toBe(true)
    expect(isHeardInProgram({ ...on, groups: [g1off, { ...g2on, muted: true }] })).toBe(false)
  })

  it('Main off or Main fader down: nothing is heard', () => {
    expect(isHeardInProgram({ ...on, mainMuted: true })).toBe(false)
    expect(isHeardInProgram({ ...on, mainLevel: 0 })).toBe(false)
  })

  it('the picture alone does not count: AFV is only heard if the channel is otherwise open', () => {
    expect(isHeardInProgram({ ...on, mode: 'afv', sourceOnAir: true, groups: [{ bus: 1, muted: true, level: 1 }] })).toBe(false)
  })
})

describe('groupNote', () => {
  it('no group: nothing', () => {
    expect(groupNote([])).toBeNull()
  })

  it('"Group 1 off" when its group is off', () => {
    expect(groupNote([{ bus: 1, muted: true, level: 1 }])).toEqual({ state: 'off', buses: [1], text: 'Group 1 off' })
    expect(groupNote([{ bus: 1, muted: false, level: 0 }])?.text).toBe('Group 1 off')
  })

  it('"Group 1 low" when the group fader is under −20 dB, nothing at −20 dB or above', () => {
    expect(groupNote([{ bus: 1, muted: false, level: 0.09 }])).toEqual({ state: 'low', buses: [1], text: 'Group 1 low' })
    expect(groupNote([{ bus: 1, muted: false, level: 0.1 }])).toBeNull()
    expect(groupNote([{ bus: 1, muted: false, level: 1 }])).toBeNull()
  })

  it('several groups: off only when all are off, low only when every passing one is low', () => {
    expect(groupNote([{ bus: 2, muted: true, level: 1 }, { bus: 1, muted: true, level: 1 }])?.text).toBe('Groups 1+2 off')
    expect(groupNote([{ bus: 1, muted: true, level: 1 }, { bus: 2, muted: false, level: 0.05 }])?.text).toBe('Groups 1+2 low')
    expect(groupNote([{ bus: 1, muted: true, level: 1 }, { bus: 2, muted: false, level: 1 }])).toBeNull()
  })
})

describe('programPath from store state', () => {
  const empty: ProgramPathAudioState = { levels: {}, muted: {}, afv: {}, grpSendEnabled: {}, grpMasterLevel: {}, grpMasterMuted: {} }

  it('uses the strip defaults: on, 0 dB, no group, Main on', () => {
    expect(programPath(empty, null, 'ch1', 'video_in_0', 2)).toEqual(on)
  })

  it('derives the mode like Classic (AFV wins over mute)', () => {
    expect(channelMode(true, true)).toBe('afv')
    expect(channelMode(false, true)).toBe('off')
    expect(channelMode(false, false)).toBe('on')
  })

  it('marks the source on air from the program input, and reads groups up to the production count', () => {
    const audio: ProgramPathAudioState = {
      ...empty,
      afv: { ch1: true },
      grpSendEnabled: { ch1: { 1: true, 2: false, 3: true } },
      grpMasterMuted: { 1: true },
      grpMasterLevel: { 3: 0.5 },
      muted: { main: true },
      levels: { main: 0.5 },
    }
    expect(programPath(audio, 'video_in_0', 'ch1', 'video_in_0', 2)).toEqual({
      mode: 'afv', sourceOnAir: true, level: 1,
      groups: [{ bus: 1, muted: true, level: 1 }],
      mainMuted: true, mainLevel: 0.5,
    })
    expect(programPath(audio, 'video_in_1', 'ch1', 'video_in_0', 3).groups).toEqual([
      { bus: 1, muted: true, level: 1 },
      { bus: 3, muted: false, level: 0.5 },
    ])
    expect(programPath(audio, 'video_in_1', 'ch1', 'video_in_0', 3).sourceOnAir).toBe(false)
    expect(programPath(audio, null, 'ch1', null, 2).sourceOnAir).toBe(false)
  })
})
