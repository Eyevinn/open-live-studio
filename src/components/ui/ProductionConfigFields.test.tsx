// @vitest-environment jsdom
/**
 * The AUX Buses setting no longer offers '8' (studio#303), but productions
 * saved earlier with num_aux_buses '8' must still open and edit: the stored
 * value is shown (as a legacy option) and never rewritten unless the user
 * picks another value.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { PRODUCTION_PROPERTIES } from '@/lib/production-schema'
import { ConfigFieldGroup } from './ProductionConfigFields'

afterEach(() => cleanup())

function auxSelect(): HTMLSelectElement {
  return screen.getAllByRole('combobox')[0] as HTMLSelectElement
}

describe('ConfigFieldGroup with a legacy num_aux_buses value', () => {
  it('shows a saved 8 as a legacy option without calling onChange', () => {
    const onChange = vi.fn()
    render(
      <ConfigFieldGroup ids={['num_aux_buses']} properties={PRODUCTION_PROPERTIES} values={{ num_aux_buses: '8' }} onChange={onChange} />,
    )
    const select = auxSelect()
    expect(select.value).toBe('8')
    expect(select.selectedOptions[0]?.textContent).toBe('8 (legacy)')
    // Aux send routing still lists all 8 stored buses.
    expect(screen.getByText('AUX 8')).toBeTruthy()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('lets the user move a legacy 8 to an offered value', () => {
    const onChange = vi.fn()
    render(
      <ConfigFieldGroup ids={['num_aux_buses']} properties={PRODUCTION_PROPERTIES} values={{ num_aux_buses: '8' }} onChange={onChange} />,
    )
    fireEvent.change(auxSelect(), { target: { value: '6' } })
    expect(onChange).toHaveBeenCalledWith('num_aux_buses', '6')
  })

  it('adds no legacy option for an offered value', () => {
    render(
      <ConfigFieldGroup ids={['num_aux_buses']} properties={PRODUCTION_PROPERTIES} values={{ num_aux_buses: '6' }} onChange={() => {}} />,
    )
    const values = Array.from(auxSelect().options).map((o) => o.value)
    expect(values).toEqual(['0', '1', '2', '4', '6'])
  })

  it('read-only view shows a saved 8 as 8', () => {
    render(<ConfigFieldGroup ids={['num_aux_buses']} properties={PRODUCTION_PROPERTIES} values={{ num_aux_buses: '8' }} />)
    expect(screen.getByText('8')).toBeTruthy()
    expect(screen.getByText('AUX 8: Pre-fader')).toBeTruthy()
  })
})
