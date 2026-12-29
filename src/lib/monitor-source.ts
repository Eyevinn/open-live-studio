/**
 * What MON plays (OL-111b, #338). With no channel on PFL or AFL, MON plays
 * Main. Otherwise it plays only the channels on PFL or AFL (the backend's
 * solo rule): one channel by its name, several as "N channels".
 */
export interface MonitorElement {
  elementId: string
  label: string
}

export type MonitorSource =
  | { kind: 'main' }
  | { kind: 'channel'; label: string }
  | { kind: 'channels'; count: number }

export function monitorSource(
  elements: readonly MonitorElement[],
  pfl: Readonly<Record<string, boolean>>,
  afl: Readonly<Record<string, boolean>>,
): MonitorSource {
  const listened = elements.filter((e) => pfl[e.elementId] || afl[e.elementId])
  if (listened.length === 0) return { kind: 'main' }
  if (listened.length === 1) return { kind: 'channel', label: listened[0]!.label }
  return { kind: 'channels', count: listened.length }
}

/** "= Main", the channel's name, or "2 channels". */
export function monitorSourceText(source: MonitorSource): string {
  switch (source.kind) {
    case 'main': return '= Main'
    case 'channel': return source.label
    case 'channels': return `${source.count} channels`
  }
}
