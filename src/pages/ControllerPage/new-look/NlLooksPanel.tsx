import { useEffect, useId, useState } from 'react'
import { NlButton, NlPanel, NlSelectField, NlStatus } from '@/components/new-look'
import { useProductionStore, type EffectTarget, type VideoEffect } from '@/store/production.store'
import type { OutboundMessage } from '@/hooks/useControllerWs'
import { EFFECT_OPTIONS, defaultEffect, effectParamSpecs, padToIndex, useEffectSlider } from '../LooksPanel'
import { HideButton, PopOutButton } from './panel-parts'
import { NEW_LOOK_PANEL_HELP } from '../panelHelp'

/**
 * New-look Looks panel (OL-113, #316), shown with `?look=new`. Every effect and
 * setting of Classic's LooksPanel, from the same table (`effectParamSpecs`) and
 * the same SET_EFFECT command and throttle. Cards stack in a narrow panel and
 * sit in columns when it is wide.
 */

function NlEffectSlider({ field, label, min, max, step = 0.01, effect, onChange }: {
  field: string; label: string; min: number; max: number; step?: number
  effect: Record<string, unknown>; onChange: (k: string, v: number) => void
}) {
  const id = useId()
  const serverVal = typeof effect[field] === 'number' ? (effect[field] as number) : 0
  const { value, onPointerDown, onPointerUp, change } = useEffectSlider(serverVal, field, onChange)
  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs text-[var(--nl-text-muted)] truncate">{label}</label>
        <span className="nl-mono text-[11px] tabular-nums text-[var(--nl-text)] shrink-0">{value.toFixed(2)}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onChange={(e) => change(Number(e.target.value))}
        className="w-full h-1 cursor-pointer"
      />
    </div>
  )
}

function NlEffectColor({ field, label, effect, onChange }: {
  field: string; label: string
  effect: Record<string, unknown>; onChange: (k: string, v: string) => void
}) {
  const id = useId()
  const serverVal = typeof effect[field] === 'string' ? (effect[field] as string) : '#000000'
  const [value, setValue] = useState(serverVal)
  useEffect(() => { setValue(serverVal) }, [serverVal])
  return (
    <div className="flex items-center gap-2 min-w-0">
      <label htmlFor={id} className="text-xs text-[var(--nl-text-muted)] flex-1 min-w-0 truncate">{label}</label>
      <span className="nl-mono text-[11px] text-[var(--nl-text-muted)] shrink-0">{value}</span>
      <input
        id={id}
        type="color"
        value={value}
        onChange={(e) => { setValue(e.target.value); onChange(field, e.target.value) }}
        className="w-8 h-6 shrink-0 cursor-pointer rounded-[var(--nl-radius-control)] border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-[var(--nl-accent)]"
      />
    </div>
  )
}

function NlEffectCard({ name, effect, onSend }: { name: string; effect: VideoEffect; onSend: (e: VideoEffect) => void }) {
  const isActive = effect.type !== 'none'
  const [open, setOpen] = useState(false)
  const settingsId = useId()
  const specs = effectParamSpecs(effect.type)
  const e = effect as Record<string, unknown>
  const onChange = (k: string, v: number | string) => onSend({ ...effect, [k]: v } as VideoEffect)

  return (
    <div role="group" aria-label={`Look for ${name}`} className="flex flex-col gap-2 min-w-0 rounded-[var(--nl-radius-control)] bg-[var(--nl-button)]/40 p-2">
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-[13px] font-semibold truncate flex-1 min-w-0" title={name}>{name}</span>
        <NlStatus state={isActive ? 'on' : 'off'} label={isActive ? 'Effect on' : 'No effect'} />
      </div>
      <div className="flex items-end gap-1.5 min-w-0">
        <NlSelectField
          label="Effect"
          aria-label={`Effect for ${name}`}
          className="flex-1"
          value={effect.type}
          onChange={(ev) => {
            onSend(defaultEffect(ev.target.value))
            setOpen(ev.target.value !== 'none')
          }}
        >
          {EFFECT_OPTIONS.map(({ value, label }) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </NlSelectField>
        {isActive && specs.length > 0 && (
          <NlButton
            aria-expanded={open}
            aria-controls={settingsId}
            aria-label={`${open ? 'Hide' : 'Show'} settings for ${name}`}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? 'Hide' : 'Settings'}
          </NlButton>
        )}
      </div>
      {isActive && open && (
        <div id={settingsId} className="flex flex-col gap-2">
          {specs.map((p) => p.kind === 'color'
            ? <NlEffectColor key={p.field} field={p.field} label={p.label} effect={e} onChange={onChange} />
            : <NlEffectSlider key={p.field} field={p.field} label={p.label} min={p.min} max={p.max} step={p.step} effect={e} onChange={onChange} />)}
        </div>
      )}
    </div>
  )
}

interface NlLooksPanelProps {
  sources: Array<{ mixerInput: string; name: string }>
  send: (msg: OutboundMessage) => void
  onHide: () => void
  /** Open the panel in its own window (OL-114, #317). */
  onPopOut?: () => void
}

export function NlLooksPanel({ sources, send, onHide, onPopOut }: NlLooksPanelProps) {
  const fxAvailable = useProductionStore((s) => s.fxAvailable)
  const inputEffects = useProductionStore((s) => s.inputEffects)
  const masterEffect = useProductionStore((s) => s.masterEffect)
  const sendEffect = (target: EffectTarget, effect: VideoEffect) => send({ type: 'SET_EFFECT', target, effect })

  return (
    <NlPanel title="Looks" help={NEW_LOOK_PANEL_HELP.looks} className="flex-1 @container" actions={<>{onPopOut && <PopOutButton panelName="Looks" onPopOut={onPopOut} />}<HideButton panelName="Looks" onHide={onHide} /></>}>
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2">
        {!fxAvailable && (
          <p className="m-0 text-xs text-[var(--nl-text-muted)]">Shader effects need a GPU node. They apply on supported nodes only.</p>
        )}
        <div className="grid grid-cols-1 @[480px]:grid-cols-2 @[800px]:grid-cols-3 gap-2">
          {sources.map((src) => {
            const idx = padToIndex(src.mixerInput)
            if (idx === null) return null
            return (
              <NlEffectCard
                key={src.mixerInput}
                name={src.name || `CH${idx + 1}`}
                effect={inputEffects[idx] ?? { type: 'none' }}
                onSend={(e) => sendEffect({ input: idx }, e)}
              />
            )
          })}
          <NlEffectCard name="Program (master)" effect={masterEffect} onSend={(e) => sendEffect('master', e)} />
        </div>
      </div>
    </NlPanel>
  )
}
