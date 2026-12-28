import { useState, useRef, useCallback, useEffect, useMemo } from 'react'
import { useProductionStore, type PipConfig, type SourceCrop, type PipTransforms, type ZoneBorder } from '@/store/production.store'
import { useProductionsStore } from '@/store/productions.store'
import { useSourcesStore } from '@/store/sources.store'
import { useGuestsStore } from '@/store/guests.store'
import { guestSlotName } from '@/lib/guest-slots'
import { pipShowsBlackBehind } from '@/lib/pip'
import { compareMixerInput } from '@/lib/mixer-input-order'

/**
 * PiP editor state and commands, shared by Classic's PipPanel and the new-look
 * PiP panel (OL-113, #316), so both looks edit and apply PiPs the same way.
 * Zone and crop rectangles are fractions of the frame, so a zone dragged in a
 * small panel lands in the same place on the program as in a large one.
 */

export const ZONE_COLORS = ['#f97316', '#3b82f6', '#22c55e', '#a855f7', '#ec4899']

export const GRID_DIVISIONS = 9

// Stored pad number parsed from a `video_in_N` mixer-input name. PiP bg / zone
// sources / transforms and inputResolutions are all keyed by this STORED pad
// (the stable external identity the backend expects — it translates to Strom's
// compact pads itself via storedPadToStromPad). Never use the list position:
// guest slots live on video_in_15+, so position ≠ pad (open-live-studio#188).
// Matches LooksPanel.padToIndex.
export function padToIndex(mixerInput: string): number | null {
  const m = /video_in_(\d+)$/.exec(mixerInput ?? '')
  return m?.[1] !== undefined ? parseInt(m[1], 10) : null
}

export function parsePgmResolution(val: unknown): { w: number; h: number } {
  if (typeof val === 'string') {
    const m = val.match(/^(\d+)x(\d+)$/)
    if (m) return { w: parseInt(m[1]!, 10), h: parseInt(m[2]!, 10) }
  }
  return { w: 1920, h: 1080 }
}

export function snapToGrid(v: number): number {
  return Math.round(v * GRID_DIVISIONS) / GRID_DIVISIONS
}

// Handle anchors as fractions within the zone rect (xFrac, yFrac)
export const HANDLE_ANCHORS: Record<string, { xFrac: number; yFrac: number; cursor: string }> = {
  n:  { xFrac: 0.5, yFrac: 0,   cursor: 'n-resize' },
  ne: { xFrac: 1,   yFrac: 0,   cursor: 'ne-resize' },
  e:  { xFrac: 1,   yFrac: 0.5, cursor: 'e-resize' },
  se: { xFrac: 1,   yFrac: 1,   cursor: 'se-resize' },
  s:  { xFrac: 0.5, yFrac: 1,   cursor: 's-resize' },
  sw: { xFrac: 0,   yFrac: 1,   cursor: 'sw-resize' },
  w:  { xFrac: 0,   yFrac: 0.5, cursor: 'w-resize' },
  nw: { xFrac: 0,   yFrac: 0,   cursor: 'nw-resize' },
}
export const HANDLES = Object.keys(HANDLE_ANCHORS)

type DragState = {
  type: 'move' | 'resize'
  zoneIdx: number
  handle: string | null
  startX: number
  startY: number
  startRect: { x: number; y: number; w: number; h: number }
}

export function clamp(v: number, lo: number, hi: number) { return Math.max(lo, Math.min(hi, v)) }

export const EMPTY_CROP: SourceCrop = { left: 0, top: 0, right: 0, bottom: 0 }

export function isCropZero(c: SourceCrop): boolean {
  return c.left < 1e-4 && c.top < 1e-4 && c.right < 1e-4 && c.bottom < 1e-4
}

export type CropRect = { x: number; y: number; w: number; h: number } // in source pixels
type CropDrag =
  | { kind: 'move';   startRect: CropRect; startMx: number; startMy: number }
  | { kind: 'resize'; handle: string; startRect: CropRect; startMx: number; startMy: number; lockedAspect: number | null }

/** Convert SourceCrop fractions → pixel rect (visible window in source pixels). */
export function cropToRect(c: SourceCrop, srcW: number, srcH: number): CropRect {
  const x = Math.round(c.left * srcW)
  const y = Math.round(c.top * srcH)
  const w = Math.round((1 - c.left - c.right) * srcW)
  const h = Math.round((1 - c.top - c.bottom) * srcH)
  return { x, y, w: Math.max(1, w), h: Math.max(1, h) }
}

/** Convert pixel rect → SourceCrop fractions, clamped to valid range. */
export function rectToCrop(r: CropRect, srcW: number, srcH: number): SourceCrop {
  const w = Math.max(1, Math.min(r.w, srcW))
  const h = Math.max(1, Math.min(r.h, srcH))
  const x = Math.max(0, Math.min(r.x, srcW - w))
  const y = Math.max(0, Math.min(r.y, srcH - h))
  return {
    left:   x / srcW,
    top:    y / srcH,
    right:  (srcW - x - w) / srcW,
    bottom: (srcH - y - h) / srcH,
  }
}

export const CROP_HANDLES = ['n','ne','e','se','s','sw','w','nw'] as const
export const CROP_HANDLE_ANCHORS: Record<string, { xFrac: number; yFrac: number; cursor: string }> = {
  n:  { xFrac: 0.5, yFrac: 0,   cursor: 'n-resize' },
  ne: { xFrac: 1,   yFrac: 0,   cursor: 'ne-resize' },
  e:  { xFrac: 1,   yFrac: 0.5, cursor: 'e-resize' },
  se: { xFrac: 1,   yFrac: 1,   cursor: 'se-resize' },
  s:  { xFrac: 0.5, yFrac: 1,   cursor: 's-resize' },
  sw: { xFrac: 0,   yFrac: 1,   cursor: 'sw-resize' },
  w:  { xFrac: 0,   yFrac: 0.5, cursor: 'w-resize' },
  nw: { xFrac: 0,   yFrac: 0,   cursor: 'nw-resize' },
}

interface CropEditorOptions {
  inputIdx: number
  transforms: PipTransforms
  onChange: (transforms: PipTransforms) => void
  srcW?: number
  srcH?: number
  lockAspect?: number
}

/** Crop / zoom state for one source of the active zone. */
export function useCropEditor({ inputIdx, transforms, onChange, srcW = 1920, srcH = 1080, lockAspect }: CropEditorOptions) {
  const crop = transforms[inputIdx] ?? EMPTY_CROP
  const rect = useMemo(() => cropToRect(crop, srcW, srcH), [crop, srcW, srcH])

  const canvasRef = useRef<HTMLDivElement>(null)
  const dragRef   = useRef<CropDrag | null>(null)
  const [snapEnabled, setSnapEnabled] = useState(true)
  const snapRef   = useRef(true)
  useEffect(() => { snapRef.current = snapEnabled }, [snapEnabled])
  const [aspectLocked, setAspectLocked] = useState(false)
  const aspectLockRef = useRef(false)
  useEffect(() => { aspectLockRef.current = aspectLocked }, [aspectLocked])

  // Local string state for the X/Y/W/H inputs while editing
  const [pxEdit, setPxEdit] = useState<Partial<Record<'x'|'y'|'w'|'h', string>>>({})

  const commit = useCallback((r: CropRect) => {
    const next = rectToCrop(r, srcW, srcH)
    if (isCropZero(next)) {
      const t = { ...transforms }; delete t[inputIdx]; onChange(t)
    } else {
      onChange({ ...transforms, [inputIdx]: next })
    }
  }, [transforms, inputIdx, onChange, srcW, srcH])

  // Crop box as percentages of source dimensions (for responsive canvas)
  const boxLP = (rect.x / srcW) * 100
  const boxTP = (rect.y / srcH) * 100
  const boxWP = (rect.w / srcW) * 100
  const boxHP = (rect.h / srcH) * 100

  const startDrag = useCallback((e: React.MouseEvent, kind: 'move' | 'resize', handle = '') => {
    e.stopPropagation(); e.preventDefault()
    dragRef.current = {
      kind: kind === 'resize' ? 'resize' : 'move',
      handle,
      startRect: { ...rect },
      startMx: e.clientX,
      startMy: e.clientY,
      lockedAspect: aspectLockRef.current ? rect.w / rect.h : null,
    } as CropDrag
  }, [rect])

  const snapPx = useCallback((v: number, gridSize: number) =>
    snapRef.current ? Math.round(v / gridSize) * gridSize : v
  , [])

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const drag = dragRef.current
      const canvas = canvasRef.current
      if (!drag || !canvas) return
      // Compute scale from actual rendered size so drag works at any canvas width
      const bounds = canvas.getBoundingClientRect()
      const scaleX = bounds.width / srcW
      const scaleY = bounds.height / srcH
      const dx = (e.clientX - drag.startMx) / scaleX
      const dy = (e.clientY - drag.startMy) / scaleY
      const r = { ...drag.startRect }
      const locked = drag.kind === 'resize' ? drag.lockedAspect : null
      const gx = srcW / GRID_DIVISIONS
      const gy = srcH / GRID_DIVISIONS

      if (drag.kind === 'move') {
        r.x = snapPx(clamp(r.x + dx, 0, srcW - r.w), gx)
        r.y = snapPx(clamp(r.y + dy, 0, srcH - r.h), gy)
      } else {
        const h = drag.handle
        if (h.includes('e')) {
          if (locked) {
            const maxW = Math.min(srcW - r.x, Math.floor((srcH - r.y) * locked))
            r.w = snapPx(clamp(r.w + dx, 10, maxW), gx)
            r.h = Math.round(r.w / locked)
          } else {
            r.w = snapPx(clamp(r.w + dx, 10, srcW - r.x), gx)
          }
        }
        if (h.includes('s')) {
          if (locked) {
            const maxH = Math.min(srcH - r.y, Math.floor((srcW - r.x) / locked))
            r.h = snapPx(clamp(r.h + dy, 10, maxH), gy)
            r.w = Math.round(r.h * locked)
          } else {
            r.h = snapPx(clamp(r.h + dy, 10, srcH - r.y), gy)
          }
        }
        if (h.includes('w')) {
          if (locked) {
            const maxDx = r.x + r.w - 10
            const newX = snapPx(clamp(r.x + dx, 0, maxDx), gx)
            const newW = Math.min(r.x + r.w - newX, Math.floor((srcH - r.y) * locked))
            r.x = r.x + r.w - newW; r.w = newW
            r.h = Math.round(r.w / locked)
          } else {
            const newX = snapPx(clamp(r.x + dx, 0, r.x + r.w - 10), gx)
            r.w = r.x + r.w - newX; r.x = newX
          }
        }
        if (h.includes('n')) {
          if (locked) {
            const maxDy = r.y + r.h - 10
            const newY = snapPx(clamp(r.y + dy, 0, maxDy), gy)
            const newH = Math.min(r.y + r.h - newY, Math.floor((srcW - r.x) / locked))
            r.y = r.y + r.h - newH; r.h = newH
            r.w = Math.round(r.h * locked)
          } else {
            const newY = snapPx(clamp(r.y + dy, 0, r.y + r.h - 10), gy)
            r.h = r.y + r.h - newY; r.y = newY
          }
        }
      }
      commit(r)
    }
    const onUp = () => { dragRef.current = null }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp) }
  }, [commit, snapPx, srcW, srcH])

  const resetCrop = () => {
    const t = { ...transforms }; delete t[inputIdx]; onChange(t)
  }

  // Zoom: width fraction of source (1 = no zoom, lower = zoomed in)
  const zoomFrac = clamp(1 - crop.left - crop.right, 0.05, 1)
  // When locked, max zoom-out is where the height would hit the source boundary
  const maxZoomFrac = aspectLocked ? Math.min(1, (rect.w * srcH) / (rect.h * srcW)) : 1
  const handleZoom = (newZoomFrac: number) => {
    const curW = 1 - crop.left - crop.right
    const curH = 1 - crop.top - crop.bottom
    const scale = newZoomFrac / curW
    const newW = Math.min(newZoomFrac, maxZoomFrac)
    const newH = aspectLocked ? newW * (curH / curW) : clamp(curH * scale, 0.05, 1)
    const cx = crop.left + curW / 2
    const cy = crop.top + curH / 2
    const newL = clamp(cx - newW / 2, 0, 1 - newW)
    const newT = clamp(cy - newH / 2, 0, 1 - newH)
    commit({
      x: Math.round(newL * srcW),
      y: Math.round(newT * srcH),
      w: Math.round(newW * srcW),
      h: Math.round(newH * srcH),
    })
  }

  // X/Y/W/H pixel inputs
  const commitField = (field: 'x'|'y'|'w'|'h', raw: string) => {
    const v = parseInt(raw, 10)
    if (!Number.isFinite(v)) return
    const r = { ...rect, [field]: v }
    if (field === 'w' && aspectLocked) r.h = Math.round(v / (rect.w / rect.h))
    if (field === 'h' && aspectLocked) r.w = Math.round(v * (rect.w / rect.h))
    commit(r)
  }

  const fieldVal = (f: 'x'|'y'|'w'|'h') => pxEdit[f] ?? String(rect[f])

  const startEditField = (f: 'x'|'y'|'w'|'h') => setPxEdit((p) => ({ ...p, [f]: String(rect[f]) }))
  const editField = (f: 'x'|'y'|'w'|'h', raw: string) => setPxEdit((p) => ({ ...p, [f]: raw }))
  const endEditField = (f: 'x'|'y'|'w'|'h', raw: string) => {
    commitField(f, raw)
    setPxEdit((p) => { const n = { ...p }; delete n[f]; return n })
  }

  const setAspectLock = (locking: boolean) => {
    setAspectLocked(locking)
    if (locking) {
      const selAspect = lockAspect ?? ((rect.w / rect.h) || (16 / 9))
      let newW = rect.w
      let newH = Math.round(newW / selAspect)
      if (newH > srcH) { newH = srcH; newW = Math.round(srcH * selAspect) }
      if (newW > srcW) { newW = srcW; newH = Math.round(srcW / selAspect) }
      commit({ x: Math.round((srcW - newW) / 2), y: Math.round((srcH - newH) / 2), w: newW, h: newH })
    }
  }

  return {
    rect,
    box: { left: boxLP, top: boxTP, width: boxWP, height: boxHP },
    canvasRef,
    startDrag,
    snapEnabled,
    setSnapEnabled,
    aspectLocked,
    setAspectLock,
    resetCrop,
    zoomFrac,
    maxZoomFrac,
    handleZoom,
    fieldVal,
    startEditField,
    editField,
    endEditField,
  }
}

/** The PiP editor: the PiP being edited, its draft, zones, sources and auto-apply. */
export function usePipEditor(onApply: (pipIdx: number, config: PipConfig) => void) {
  const { pips, activeProductionId } = useProductionStore()
  const production = useProductionsStore((s) => s.productions.find((p) => p.id === activeProductionId))
  const sources = useSourcesStore((s) => s.sources)
  const guests = useGuestsStore((s) => s.guests)

  const pgmResolution = parsePgmResolution(production?.values?.pgm_resolution)

  const [editingPipIdx, setEditingPipIdx] = useState(0)
  const [draft, setDraft] = useState<PipConfig>({ bg: null, zones: [], transforms: {} })
  const [selectedSourceIdx, setSelectedSourceIdx] = useState<number | null>(null)
  const [activeZoneIdx, setActiveZoneIdx] = useState(0)
  const [editMode, setEditMode] = useState(false)
  const [snapEnabled, setSnapEnabled] = useState(true)
  // Local string state for pixel coordinate inputs so mid-edit values aren't stomped
  const [pxInputs, setPxInputs] = useState<{ x: string; y: string; w: string; h: string } | null>(null)
  const isDirtyRef = useRef(false)
  const applyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Reset all editor state when the active production changes
  const prevProductionIdRef = useRef(activeProductionId)
  useEffect(() => {
    if (prevProductionIdRef.current === activeProductionId) return
    prevProductionIdRef.current = activeProductionId
    if (applyTimerRef.current) clearTimeout(applyTimerRef.current)
    isDirtyRef.current = false
    setEditingPipIdx(0)
    setActiveZoneIdx(0)
    setEditMode(false)
    setDraft({ bg: null, zones: [], transforms: {} })
    setSelectedSourceIdx(null)
  }, [activeProductionId])

  // Sync draft from server pips (only when not dirty)
  useEffect(() => {
    if (isDirtyRef.current) return
    const pip = pips[editingPipIdx]
    setDraft(pip ? structuredClone(pip) : { bg: null, zones: [], transforms: {} })
  }, [pips, editingPipIdx])

  // Reset zone selection only when switching PiP tabs
  const prevPipIdxRef = useRef(editingPipIdx)
  useEffect(() => {
    if (prevPipIdxRef.current !== editingPipIdx) {
      prevPipIdxRef.current = editingPipIdx
      setActiveZoneIdx(0)
    }
  }, [editingPipIdx])

  // Auto-apply: fire onApply 300ms after any draft change
  useEffect(() => {
    if (!isDirtyRef.current) return
    if (applyTimerRef.current) clearTimeout(applyTimerRef.current)
    applyTimerRef.current = setTimeout(() => {
      applyTimerRef.current = null
      isDirtyRef.current = false
      onApply(editingPipIdx, draft)
    }, 300)
    return () => {
      if (applyTimerRef.current) clearTimeout(applyTimerRef.current)
    }
  }, [draft, editingPipIdx, onApply])

  // Input slots: same pattern as TransitionPanel
  const VIRTUAL_SOURCE_NAMES: Record<string, string> = { '__test1__': 'PINWHEEL', '__test2__': 'COLORS' }

  const assignments = production?.sources ?? []
  const guestList = Object.values(guests)
  const inputSlots = [...assignments]
    .sort((a, b) => compareMixerInput(a.mixerInput, b.mixerInput))
    .map((a) => {
      const idx = padToIndex(a.mixerInput)
      // Guest slots (open-live#381, a `returnFeed` assignment): the joined
      // guest's label or "Guest N", never the raw `Whip` sourceId.
      const name = guestSlotName(assignments, a.mixerInput, guestList)
        ?? sources.find((s) => s.id === a.sourceId)?.name
        ?? VIRTUAL_SOURCE_NAMES[a.sourceId]
        ?? a.sourceId
      return idx === null ? null : { idx, name: name.toUpperCase() }
    })
    .filter((slot): slot is { idx: number; name: string } => slot !== null)

  // Lookup by stored pad number, since inputSlots is ordered by name (not pad)
  // and bg / zone sources / crop source are all stored pad numbers.
  const slotByIdx = new Map(inputSlots.map((slot) => [slot.idx, slot]))

  const markDirty = () => { isDirtyRef.current = true }

  // Derive the effective crop/zoom source: follow the active zone's first source unless
  // the user has explicitly picked a source that's still in the active zone.
  const activeZoneSources = draft.zones[activeZoneIdx]?.sources ?? []
  const cropSourceIdx: number | null =
    selectedSourceIdx !== null && activeZoneSources.includes(selectedSourceIdx)
      ? selectedSourceIdx
      : (activeZoneSources[0] ?? null)

  const isUsedAsBg = (idx: number) => draft.bg === idx
  const isInAnyZone = (idx: number) => draft.zones.some((z) => z.sources.includes(idx))
  const isInActiveZone = (idx: number) => (draft.zones[activeZoneIdx]?.sources ?? []).includes(idx)

  const toggleSource = (inputIdx: number) => {
    if (isUsedAsBg(inputIdx)) return
    markDirty()
    setDraft((prev) => {
      const next = structuredClone(prev)
      const zone = next.zones[activeZoneIdx]
      if (!zone) return prev
      const existingIdx = zone.sources.indexOf(inputIdx)
      if (existingIdx >= 0) {
        zone.sources.splice(existingIdx, 1)
      } else {
        // Remove from any other zone first (input can only be in one place)
        for (const z of next.zones) {
          const i = z.sources.indexOf(inputIdx)
          if (i >= 0) z.sources.splice(i, 1)
        }
        // FIFO evict if at capacity
        if (zone.capacity !== null && zone.sources.length >= zone.capacity) {
          zone.sources.shift()
        }
        zone.sources.push(inputIdx)
      }
      return next
    })
  }

  const handleSourceClick = (inputIdx: number) => {
    if (isUsedAsBg(inputIdx)) return
    if (draft.zones.length === 0) {
      // No zones yet — create a full-screen zone and add this source to it
      markDirty()
      setDraft((prev) => ({
        ...prev,
        zones: [{ rect: { x: 0, y: 0, w: 1, h: 1 }, capacity: null, sources: [inputIdx] }],
        transforms: prev.transforms ?? {},
      }))
      setActiveZoneIdx(0)
    } else {
      toggleSource(inputIdx)
    }
  }

  const setBg = (inputIdx: number | null) => {
    markDirty()
    setDraft((prev) => {
      const next = structuredClone(prev)
      if (inputIdx !== null) {
        for (const z of next.zones) {
          const i = z.sources.indexOf(inputIdx)
          if (i >= 0) z.sources.splice(i, 1)
        }
      }
      next.bg = inputIdx
      return next
    })
  }

  const addZone = () => {
    markDirty()
    const newIdx = draft.zones.length
    setDraft((prev) => {
      const next = structuredClone(prev)
      next.zones.push({ rect: { x: 5/9, y: 1/9, w: 4/9, h: 4/9 }, capacity: null, sources: [] })
      return next
    })
    setActiveZoneIdx(newIdx)
  }

  const removeZone = (zoneIdx: number) => {
    markDirty()
    setDraft((prev) => {
      const next = structuredClone(prev)
      next.zones.splice(zoneIdx, 1)
      return next
    })
    setActiveZoneIdx((prev) => Math.max(0, Math.min(prev, draft.zones.length - 2)))
  }

  const setZoneCapacity = (zoneIdx: number, cap: number | null) => {
    markDirty()
    setDraft((prev) => {
      const next = structuredClone(prev)
      const zone = next.zones[zoneIdx]
      if (!zone) return prev
      zone.capacity = cap
      if (cap !== null && zone.sources.length > cap) {
        zone.sources.splice(0, zone.sources.length - cap)
      }
      return next
    })
  }

  const setZoneBorder = (zoneIdx: number, border: ZoneBorder | undefined) => {
    markDirty()
    setDraft((prev) => {
      const next = structuredClone(prev)
      const zone = next.zones[zoneIdx]
      if (!zone) return prev
      zone.border = border
      return next
    })
  }

  // Drag state
  const canvasRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const snapRef = useRef(snapEnabled)
  useEffect(() => { snapRef.current = snapEnabled }, [snapEnabled])

  const startDrag = useCallback((e: React.MouseEvent, zoneIdx: number, handle: string | null) => {
    e.stopPropagation()
    e.preventDefault()
    setActiveZoneIdx(zoneIdx)
    const zone = draft.zones[zoneIdx]
    if (!zone?.rect) return
    dragRef.current = {
      type: handle ? 'resize' : 'move',
      zoneIdx,
      handle,
      startX: e.clientX,
      startY: e.clientY,
      startRect: { ...zone.rect },
    }
  }, [draft.zones])

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const drag = dragRef.current
      const canvas = canvasRef.current
      if (!drag || !canvas) return
      const rect = canvas.getBoundingClientRect()
      const dx = (e.clientX - drag.startX) / rect.width
      const dy = (e.clientY - drag.startY) / rect.height
      const r = drag.startRect
      const snap = snapRef.current ? snapToGrid : (v: number) => v
      setDraft((prev) => {
        const next = structuredClone(prev)
        const zone = next.zones[drag.zoneIdx]
        if (!zone?.rect) return prev
        if (drag.type === 'move') {
          zone.rect.x = snap(clamp(r.x + dx, 0, 1 - zone.rect.w))
          zone.rect.y = snap(clamp(r.y + dy, 0, 1 - zone.rect.h))
        } else {
          const h = drag.handle ?? ''
          if (h.includes('e')) zone.rect.w = snap(clamp(r.w + dx, 0.05, 1 - zone.rect.x))
          if (h.includes('s')) zone.rect.h = snap(clamp(r.h + dy, 0.05, 1 - zone.rect.y))
          if (h.includes('w')) {
            const newX = snap(clamp(r.x + dx, 0, r.x + r.w - 0.05))
            zone.rect.w = r.x + r.w - newX
            zone.rect.x = newX
          }
          if (h.includes('n')) {
            const newY = snap(clamp(r.y + dy, 0, r.y + r.h - 0.05))
            zone.rect.h = r.y + r.h - newY
            zone.rect.y = newY
          }
        }
        return next
      })
      isDirtyRef.current = true
      setPxInputs(null)
    }
    const onUp = () => { dragRef.current = null }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [])

  const flushPending = () => {
    if (isDirtyRef.current) {
      if (applyTimerRef.current) clearTimeout(applyTimerRef.current)
      onApply(editingPipIdx, draft)
      isDirtyRef.current = false
    }
  }

  // ─── Active zone position (in PGM pixels), border and crop source ──────────
  const activeRect = draft.zones[activeZoneIdx]?.rect ?? null
  const { w: pw, h: ph } = pgmResolution
  const toPixels = (n: number, dim: number) => Math.round(n * dim)
  const fromPixels = (px: number, dim: number) => clamp(px / dim, 0, 1)
  const zoneFieldValue = (field: 'x' | 'y' | 'w' | 'h') => {
    if (pxInputs) return pxInputs[field]
    if (!activeRect) return ''
    const dim = (field === 'x' || field === 'w') ? pw : ph
    return String(toPixels(activeRect[field], dim))
  }
  const commitZoneField = (field: 'x' | 'y' | 'w' | 'h', raw: string) => {
    const px = parseInt(raw, 10)
    if (!Number.isFinite(px)) return
    markDirty()
    setDraft((prev) => {
      const next = structuredClone(prev)
      const zone = next.zones[activeZoneIdx]
      if (!zone?.rect) return prev
      const dim = (field === 'x' || field === 'w') ? pw : ph
      zone.rect[field] = fromPixels(px, dim)
      if (field === 'x') zone.rect.x = clamp(zone.rect.x, 0, 1 - zone.rect.w)
      if (field === 'y') zone.rect.y = clamp(zone.rect.y, 0, 1 - zone.rect.h)
      if (field === 'w') zone.rect.w = clamp(zone.rect.w, 1 / pw, 1 - zone.rect.x)
      if (field === 'h') zone.rect.h = clamp(zone.rect.h, 1 / ph, 1 - zone.rect.y)
      return next
    })
  }
  const startZoneFieldEdit = () => {
    if (!activeRect) return
    setPxInputs({
      x: String(toPixels(activeRect.x, pw)),
      y: String(toPixels(activeRect.y, ph)),
      w: String(toPixels(activeRect.w, pw)),
      h: String(toPixels(activeRect.h, ph)),
    })
  }
  const editZoneField = (field: 'x' | 'y' | 'w' | 'h', raw: string) => setPxInputs((prev) => prev ? { ...prev, [field]: raw } : prev)
  const endZoneFieldEdit = (field: 'x' | 'y' | 'w' | 'h', raw: string) => { commitZoneField(field, raw); setPxInputs(null) }

  /** Keyboard move of the active zone (new look): one grid step with snap on, 1% without. */
  const nudgeActiveZone = (dx: number, dy: number) => {
    if (!activeRect) return
    const step = snapEnabled ? 1 / GRID_DIVISIONS : 0.01
    const snap = snapEnabled ? snapToGrid : (v: number) => v
    markDirty()
    setPxInputs(null)
    setDraft((prev) => {
      const next = structuredClone(prev)
      const zone = next.zones[activeZoneIdx]
      if (!zone?.rect) return prev
      zone.rect.x = snap(clamp(zone.rect.x + dx * step, 0, 1 - zone.rect.w))
      zone.rect.y = snap(clamp(zone.rect.y + dy * step, 0, 1 - zone.rect.h))
      return next
    })
  }

  const activeBorder = draft.zones[activeZoneIdx]?.border
  const borderColor = activeBorder?.color ?? '#ffffff'
  const borderWidth = activeBorder?.width ?? 0
  const commitBorderWidth = (raw: string) => {
    const w = Math.max(0, Math.min(64, parseFloat(raw) || 0))
    setZoneBorder(activeZoneIdx, w > 0 ? { color: borderColor, width: w } : undefined)
  }
  const setBorderColor = (hex: string) => {
    const alpha = activeBorder?.color && activeBorder.color.length === 9 ? activeBorder.color.slice(7) : ''
    setZoneBorder(activeZoneIdx, { color: hex + alpha, width: borderWidth })
  }

  // Crop / zoom: the source picked for the active zone, its size, and the aspect to lock to.
  const cropInputIdx = cropSourceIdx ?? activeZoneSources[0] ?? null
  const cropLockAspect = activeZoneSources.length >= 2 ? 16 / 9 : (activeRect ? (activeRect.w * pw) / (activeRect.h * ph) : 16 / 9)
  const cropSrcW = activeZoneSources.length >= 2 || cropInputIdx === null ? 1920 : (production?.inputResolutions?.[cropInputIdx]?.width ?? 1920)
  const cropSrcH = activeZoneSources.length >= 2 || cropInputIdx === null ? 1080 : (production?.inputResolutions?.[cropInputIdx]?.height ?? 1080)
  const cropSourceOptions = activeZoneSources.flatMap((srcIdx) => {
    const slot = slotByIdx.get(srcIdx)
    if (!slot) return []
    const res = production?.inputResolutions?.[srcIdx]
    return [{ idx: srcIdx, label: res ? `${slot.name} (${res.width}×${res.height})` : slot.name }]
  })
  const setCropTransforms = (transforms: PipTransforms) => { markDirty(); setDraft((prev) => ({ ...prev, transforms })) }

  const selectPip = (i: number) => { flushPending(); setEditingPipIdx(i) }
  const toggleEditMode = () => { flushPending(); setEditMode((m) => !m) }

  return {
    pips,
    production,
    pgmResolution,
    editingPipIdx,
    selectPip,
    draft,
    activeZoneIdx,
    setActiveZoneIdx,
    editMode,
    toggleEditMode,
    snapEnabled,
    setSnapEnabled,
    inputSlots,
    slotByIdx,
    activeZoneSources,
    cropSourceIdx,
    setSelectedSourceIdx,
    isUsedAsBg,
    isInAnyZone,
    isInActiveZone,
    handleSourceClick,
    setBg,
    addZone,
    removeZone,
    setZoneCapacity,
    canvasRef,
    startDrag,
    activeRect,
    zoneFieldValue,
    startZoneFieldEdit,
    editZoneField,
    endZoneFieldEdit,
    nudgeActiveZone,
    borderColor,
    borderWidth,
    setBorderColor,
    commitBorderWidth,
    cropInputIdx,
    cropLockAspect,
    cropSrcW,
    cropSrcH,
    cropSourceOptions,
    setCropTransforms,
    showsBlackBehind: pipShowsBlackBehind(draft),
  }
}

export type PipEditor = ReturnType<typeof usePipEditor>
