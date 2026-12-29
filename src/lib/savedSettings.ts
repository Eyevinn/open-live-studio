import { PRODUCTION_PROPERTIES } from '@/lib/production-schema'

/**
 * Saved settings (Classic's "Configs", `/api/v1/production-configs`) in the
 * new-look control room (OL-117d, studio#349): the defaults a new one starts
 * from and the short summary on its row ("1080p, 25 fps, 2 AUX, 1 PiP").
 */

export type SettingValue = string | number | boolean

/** Every configuration value at its default, as Classic's New Config starts. */
export function defaultSettingValues(): Record<string, SettingValue> {
  return Object.fromEntries(PRODUCTION_PROPERTIES.map((p) => [p.id, p.default]))
}

function valueOf(values: Readonly<Record<string, SettingValue>>, id: string): SettingValue | undefined {
  return values[id] ?? PRODUCTION_PROPERTIES.find((p) => p.id === id)?.default
}

function resolutionText(value: SettingValue | undefined): string | null {
  const m = /^(\d+)x(\d+)$/.exec(String(value ?? ''))
  if (!m) return value === undefined || value === '' ? null : String(value)
  if (Number(m[1]) >= 3840) return '4K'
  return `${m[2]}p`
}

function frameRateText(value: SettingValue | undefined): string | null {
  if (value === undefined || value === '') return null
  const option = PRODUCTION_PROPERTIES.find((p) => p.id === 'pgm_framerate')?.options?.find((o) => o.value === String(value))
  return option?.label ?? String(value)
}

/** The program picture, frame rate, AUX buses and PiP slots, in words; AUX and PiP only when there are any. */
export function savedSettingsSummary(values: Readonly<Record<string, SettingValue>>): string {
  const parts: string[] = []
  const resolution = resolutionText(valueOf(values, 'pgm_resolution'))
  if (resolution) parts.push(resolution)
  const fps = frameRateText(valueOf(values, 'pgm_framerate'))
  if (fps) parts.push(fps)
  const aux = Number(valueOf(values, 'num_aux_buses'))
  if (aux > 0) parts.push(`${aux} AUX`)
  const pips = Number(valueOf(values, 'num_pips'))
  if (pips > 0) parts.push(`${pips} PiP`)
  return parts.join(', ')
}
