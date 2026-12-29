import type { Production } from '@/store/productions.store'

/**
 * "Used in" on the new-look Inputs and outputs page (OL-117a, studio#346):
 * the productions that use a source, worked out in Studio from the
 * productions list (no backend call). Each production is named once, in
 * name order, however many inputs it gives the source.
 */
export function productionsUsingSource(sourceId: string, productions: readonly Production[]): Production[] {
  return productions
    .filter((p) => p.sources.some((s) => s.sourceId === sourceId))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** "Evening News", "Evening News and Morning Show", "A, B and C". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/**
 * What the delete question says about the productions that use the source.
 * Empty when no production uses it.
 */
export function deleteUsedInMessage(productions: readonly Pick<Production, 'name'>[]): string {
  if (productions.length === 0) return ''
  const names = joinNames(productions.map((p) => p.name))
  return productions.length === 1
    ? `It is used in ${names}. That production will lose this source.`
    : `It is used in ${names}. Those productions will lose this source.`
}
