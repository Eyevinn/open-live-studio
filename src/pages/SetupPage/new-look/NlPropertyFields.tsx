import { useId } from 'react'
import { NlButton, NlSelectField, NlTextField } from '@/components/new-look'
import { PROP_TOOLTIPS } from '@/lib/production-property-help'
import type { TemplateProperty } from '@/lib/production-schema'
import { NEW_LOOK_PROPERTY_HINTS, NEW_LOOK_PROPERTY_LABELS, type PropertyGroup } from './productionOptionsSections'

/**
 * Configuration values of one Production options section in the new look
 * (OL-116a, #327). Writes the same keys and values as Classic's
 * ConfigFieldGroup, including the per-AUX `aux<n>_pre` send setting. Without
 * `onChange` (a running production) the values are shown read-only.
 * `warnings` are shown under the value they are about (for example Multiviewer
 * tiles that the running Strom could not apply, OL-116e #331).
 * Each value shows the same help text as Classic's "i" tooltip, as an inline
 * hint (#383).
 */

type Value = string | number | boolean

interface Props {
  groups: readonly PropertyGroup[]
  properties: TemplateProperty[]
  values: Record<string, Value>
  onChange?: (id: string, value: Value) => void
  /** Messages per configuration value id. */
  warnings?: Readonly<Record<string, readonly string[]>>
}

export function NlPropertyFields({ groups, properties, values, onChange, warnings }: Props) {
  return (
    <div className="flex flex-col gap-5">
      {groups.map((group, gi) => {
        const props = group.ids.map((id) => properties.find((p) => p.id === id)).filter((p): p is TemplateProperty => !!p)
        return (
          <div key={group.heading ?? gi} className="flex flex-col gap-3">
            {group.heading && <h4 className="m-0 text-[13px] font-semibold">{group.heading}</h4>}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {props.map((prop) => (
                <PropertyField key={prop.id} property={prop} values={values} onChange={onChange} warnings={warnings?.[prop.id]} />
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function labelOf(property: TemplateProperty) {
  return NEW_LOOK_PROPERTY_LABELS[property.id] ?? property.label
}

/** A new-look hint wins over Classic's tooltip text for the same setting. */
function hintOf(property: TemplateProperty): string | undefined {
  return NEW_LOOK_PROPERTY_HINTS[property.id] ?? PROP_TOOLTIPS[property.id]
}

function displayValue(property: TemplateProperty, value: Value) {
  if (property.type === 'boolean') return value ? 'On' : 'Off'
  if (property.type === 'select') return property.options?.find((o) => o.value === String(value))?.label ?? String(value)
  return `${value}${property.unit ? ` ${property.unit}` : ''}`
}

function Warnings({ messages }: { messages?: readonly string[] }) {
  if (!messages || messages.length === 0) return null
  return (
    <>
      {messages.map((m, i) => <p key={i} role="alert" className="m-0 text-xs text-[var(--nl-warning)]">{m}</p>)}
    </>
  )
}

function PropertyField({ property, values, onChange, warnings }: { property: TemplateProperty; values: Record<string, Value>; onChange?: (id: string, value: Value) => void; warnings?: readonly string[] }) {
  const value = values[property.id] ?? property.default
  const label = labelOf(property)
  const hint = hintOf(property)
  const hintId = `${useId()}-hint`
  const auxSends = property.id === 'num_aux_buses' ? <AuxSends count={Number(value)} values={values} onChange={onChange} /> : null

  if (!onChange) {
    return (
      <div className="flex flex-col gap-1">
        <span className="text-xs font-medium text-[var(--nl-text-muted)]">{label}</span>
        <span className="text-[13px]">{displayValue(property, value)}</span>
        {hint !== undefined && <p className="m-0 text-[11px] text-[var(--nl-text-muted)]">{hint}</p>}
        <Warnings messages={warnings} />
        {auxSends}
      </div>
    )
  }

  if (property.type === 'boolean') {
    return (
      <div className="flex flex-col gap-1 self-end">
        <label className="flex items-center gap-2 cursor-pointer select-none h-8">
          <input
            type="checkbox"
            checked={Boolean(value)}
            onChange={(e) => onChange(property.id, e.target.checked)}
            aria-describedby={hint !== undefined ? hintId : undefined}
            className="accent-[var(--nl-accent)]"
          />
          <span className="text-xs">{label}</span>
        </label>
        {hint !== undefined && <p id={hintId} className="m-0 text-[11px] text-[var(--nl-text-muted)]">{hint}</p>}
      </div>
    )
  }

  if (property.type === 'select') {
    const current = String(value)
    // Same as Classic: a stored value no longer offered is shown, not rewritten.
    const isLegacy = !(property.options ?? []).some((o) => o.value === current)
    return (
      <div className="flex flex-col gap-3">
        <NlSelectField label={label} hint={hint} value={current} onChange={(e) => onChange(property.id, e.target.value)}>
          {property.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          {isLegacy && <option value={current}>{`${current} (legacy)`}</option>}
        </NlSelectField>
        <Warnings messages={warnings} />
        {auxSends}
      </div>
    )
  }

  return (
    <NlTextField
      label={label}
      hint={hint}
      type="number"
      value={value as number}
      min={property.min}
      max={property.max}
      onChange={(e) => onChange(property.id, e.target.valueAsNumber)}
    />
  )
}

/** "AUX n send: Before fader / After fader" — Classic's Pre/Post (`aux<n>_pre`, default before). */
function AuxSends({ count, values, onChange }: { count: number; values: Record<string, Value>; onChange?: (id: string, value: Value) => void }) {
  if (!(count > 0)) return null
  return (
    <div className="flex flex-col gap-2">
      {Array.from({ length: count }, (_, i) => i + 1).map((bus) => {
        const key = `aux${bus}_pre`
        const isPre = values[key] !== false
        if (!onChange) {
          return <span key={bus} className="text-xs">AUX {bus} send: {isPre ? 'Before fader' : 'After fader'}</span>
        }
        return (
          <div key={bus} role="group" aria-label={`AUX ${bus} send`} className="flex items-center gap-2">
            <span className="text-xs text-[var(--nl-text-muted)] w-20 shrink-0">AUX {bus} send</span>
            <NlButton size="sm" selected={isPre} onClick={() => { if (!isPre) onChange(key, true) }}>Before fader</NlButton>
            <NlButton size="sm" selected={!isPre} onClick={() => { if (isPre) onChange(key, false) }}>After fader</NlButton>
          </div>
        )
      })}
    </div>
  )
}
