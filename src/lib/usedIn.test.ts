import { describe, expect, it } from 'vitest'
import type { Production } from '@/store/productions.store'
import { deleteUsedInMessage, joinNames, productionsUsingGraphic, productionsUsingOutput, productionsUsingSource } from './usedIn'

function production(id: string, name: string, sourceIds: string[]): Production {
  return {
    id, name, status: 'inactive',
    sources: sourceIds.map((sourceId, i) => ({ sourceId, mixerInput: `video_in_${i}` })),
    graphicAssignments: [], outputAssignments: [],
  } as Production
}

describe('productionsUsingSource (OL-117a)', () => {
  const productions = [
    production('p1', 'Morning Show', ['cam-1', 'cam-2']),
    production('p2', 'Evening News', ['cam-1', 'cam-1']),
    production('p3', 'Football', ['cam-3']),
  ]

  it('is empty for a source no production uses', () => {
    expect(productionsUsingSource('spare', productions)).toEqual([])
  })

  it('names the one production that uses a source', () => {
    expect(productionsUsingSource('cam-2', productions).map((p) => p.name)).toEqual(['Morning Show'])
  })

  it('names two productions once each, in name order', () => {
    expect(productionsUsingSource('cam-1', productions).map((p) => p.name)).toEqual(['Evening News', 'Morning Show'])
  })
})

describe('joinNames and deleteUsedInMessage', () => {
  it('joins names in plain words', () => {
    expect(joinNames([])).toBe('')
    expect(joinNames(['A'])).toBe('A')
    expect(joinNames(['A', 'B'])).toBe('A and B')
    expect(joinNames(['A', 'B', 'C'])).toBe('A, B and C')
  })

  it('says nothing when the source is not used, and names the productions otherwise', () => {
    expect(deleteUsedInMessage([])).toBe('')
    expect(deleteUsedInMessage([{ name: 'Evening News' }])).toBe('It is used in Evening News. That production will lose this source.')
    expect(deleteUsedInMessage([{ name: 'Evening News' }, { name: 'Morning Show' }])).toBe('It is used in Evening News and Morning Show. Those productions will lose this source.')
  })
})

describe('productionsUsingOutput and the output delete message (OL-117b)', () => {
  const withOutputs = (id: string, name: string, outputIds: string[]) =>
    ({ ...production(id, name, []), outputAssignments: outputIds.map((outputId) => ({ outputId })) }) as Production
  const productions = [withOutputs('p1', 'Morning Show', ['o1', 'o2']), withOutputs('p2', 'Evening News', ['o1']), withOutputs('p3', 'Football', [])]

  it('is right for an output in no, one and two productions, in name order', () => {
    expect(productionsUsingOutput('spare', productions)).toEqual([])
    expect(productionsUsingOutput('o2', productions).map((p) => p.name)).toEqual(['Morning Show'])
    expect(productionsUsingOutput('o1', productions).map((p) => p.name)).toEqual(['Evening News', 'Morning Show'])
  })

  it('says the productions will lose this output', () => {
    expect(deleteUsedInMessage([{ name: 'Evening News' }], 'output')).toBe('It is used in Evening News. That production will lose this output.')
  })
})

describe('productionsUsingGraphic and the graphic delete message (OL-117c)', () => {
  const withGraphics = (id: string, name: string, graphicIds: string[]) =>
    ({ ...production(id, name, []), graphicAssignments: graphicIds.map((graphicId, i) => ({ graphicId, dskInput: `dsk_in_${i}` })) }) as unknown as Production
  const productions = [withGraphics('p1', 'Morning Show', ['g1', 'g2']), withGraphics('p2', 'Evening News', ['g1', 'g1']), withGraphics('p3', 'Football', [])]

  it('is right for a graphic in no, one and two productions, each named once in name order', () => {
    expect(productionsUsingGraphic('spare', productions)).toEqual([])
    expect(productionsUsingGraphic('g2', productions).map((p) => p.name)).toEqual(['Morning Show'])
    expect(productionsUsingGraphic('g1', productions).map((p) => p.name)).toEqual(['Evening News', 'Morning Show'])
  })

  it('says the productions will lose this graphic', () => {
    expect(deleteUsedInMessage([{ name: 'Evening News' }, { name: 'Football' }], 'graphic')).toBe('It is used in Evening News and Football. Those productions will lose this graphic.')
  })
})
