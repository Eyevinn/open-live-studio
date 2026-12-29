// @vitest-environment jsdom
/**
 * New-look production settings show the same help text as Classic's "i"
 * tooltips (#383): Production options, New production and Saved settings all
 * render through NlPropertyFields.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { PROP_TOOLTIPS } from '@/lib/production-property-help'
import { PRODUCTION_PROPERTIES } from '@/lib/production-schema'
import { NlPropertyFields } from './NlPropertyFields'
import { NEW_LOOK_PROPERTY_HINTS, NEW_LOOK_PROPERTY_LABELS } from './productionOptionsSections'

const ALL = [{ ids: PRODUCTION_PROPERTIES.map((p) => p.id) }]
const VALUES = Object.fromEntries(PRODUCTION_PROPERTIES.map((p) => [p.id, p.default]))
const noop = () => {}

/** One setting on its own: several settings share a label (for example "Bitrate (kbps)"). */
function renderOne(id: string, editable: boolean) {
  return render(
    <NlPropertyFields groups={[{ ids: [id] }]} properties={PRODUCTION_PROPERTIES} values={VALUES} onChange={editable ? noop : undefined} />,
  )
}

function propertyOf(id: string) {
  const p = PRODUCTION_PROPERTIES.find((x) => x.id === id)
  if (!p) throw new Error(`no property ${id}`)
  return p
}

function labelOf(id: string) {
  return NEW_LOOK_PROPERTY_LABELS[id] ?? propertyOf(id).label
}

function describedText(el: HTMLElement) {
  const ids = el.getAttribute('aria-describedby')
  return ids ? document.getElementById(ids)?.textContent : undefined
}

afterEach(cleanup)

describe('NlPropertyFields help text (#383)', () => {
  it('covers every Classic tooltip with a production setting', () => {
    for (const id of Object.keys(PROP_TOOLTIPS)) expect(PRODUCTION_PROPERTIES.some((p) => p.id === id)).toBe(true)
  })

  it('shows every help text when all settings are rendered together', () => {
    render(<NlPropertyFields groups={ALL} properties={PRODUCTION_PROPERTIES} values={VALUES} onChange={noop} />)
    for (const text of Object.values(PROP_TOOLTIPS)) expect(screen.getByText(text)).toBeTruthy()
  })

  it.each(Object.entries(PROP_TOOLTIPS))('edit mode: %s shows its help text tied to the control', (id, text) => {
    renderOne(id, true)
    expect(screen.getByText(text)).toBeTruthy()
    const control = screen.getByLabelText(labelOf(id))
    expect(describedText(control)).toBe(text)
  })

  it('edit mode: number, select and boolean fields are all covered', () => {
    const types = new Set(Object.keys(PROP_TOOLTIPS).map((id) => propertyOf(id).type))
    expect([...types].sort()).toEqual(['boolean', 'number', 'select'])
  })

  it('edit mode: number inputs point at the hint through aria-describedby', () => {
    renderOne('bitrate', true)
    const input = screen.getByLabelText(labelOf('bitrate'))
    expect(input.getAttribute('type')).toBe('number')
    expect(describedText(input)).toBe(PROP_TOOLTIPS.bitrate)
  })

  it('edit mode: the EBU R128 checkbox is described by its hint', () => {
    renderOne('ebu_main', true)
    const box = screen.getByRole('checkbox', { name: labelOf('ebu_main') })
    expect(describedText(box)).toBe(PROP_TOOLTIPS.ebu_main)
  })

  it('edit mode: a setting without help text gets no aria-describedby', () => {
    renderOne('swap_pvw_pgm', true)
    const box = screen.getByRole('checkbox', { name: labelOf('swap_pvw_pgm') })
    expect(box.hasAttribute('aria-describedby')).toBe(false)
  })

  it.each(Object.entries(PROP_TOOLTIPS))('read-only mode: %s shows its help text', (id, text) => {
    renderOne(id, false)
    expect(screen.getByText(text)).toBeTruthy()
  })

  it('multiview_layout keeps its own new-look hint', () => {
    const hint = NEW_LOOK_PROPERTY_HINTS.multiview_layout!
    renderOne('multiview_layout', true)
    expect(describedText(screen.getByLabelText(labelOf('multiview_layout')))).toBe(hint)
    cleanup()
    renderOne('multiview_layout', false)
    expect(screen.getByText(hint)).toBeTruthy()
  })
})
