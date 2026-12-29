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

/** The productions that use an output (OL-117b, studio#347), each once, in name order. */
export function productionsUsingOutput(outputId: string, productions: readonly Production[]): Production[] {
  return productions
    .filter((p) => p.outputAssignments.some((a) => a.outputId === outputId))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** The productions that use a graphic (OL-117c, studio#348), each once, in name order. */
export function productionsUsingGraphic(graphicId: string, productions: readonly Production[]): Production[] {
  return productions
    .filter((p) => p.graphicAssignments.some((g) => g.graphicId === graphicId))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** "Evening News", "Evening News and Morning Show", "A, B and C". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/**
 * What the delete question says about the productions that use the source
 * (or the output, OL-117b, or the graphic, OL-117c). Empty when no production uses it.
 */
export function deleteUsedInMessage(productions: readonly Pick<Production, 'name'>[], thing: 'source' | 'output' | 'graphic' = 'source'): string {
  if (productions.length === 0) return ''
  const names = joinNames(productions.map((p) => p.name))
  return productions.length === 1
    ? `It is used in ${names}. That production will lose this ${thing}.`
    : `It is used in ${names}. Those productions will lose this ${thing}.`
}
