import { useEffect, useRef } from 'react'

/**
 * Open an item's edit dialog from a link (`/setup?tab=…&edit=<id>`, studio#266:
 * the restore summary links each item that still needs a secret). Waits until
 * the item is in the loaded list, opens it once, then calls `onOpened` so the
 * page can drop the `edit` parameter.
 */
export function useEditFromLink<T extends { id: string }>(
  editId: string | null | undefined,
  items: readonly T[],
  open: (item: T) => void,
  onOpened?: () => void,
): void {
  const openRef = useRef(open)
  const onOpenedRef = useRef(onOpened)
  openRef.current = open
  onOpenedRef.current = onOpened
  useEffect(() => {
    if (!editId) return
    const item = items.find((i) => i.id === editId)
    if (!item) return
    openRef.current(item)
    onOpenedRef.current?.()
  }, [editId, items])
}
