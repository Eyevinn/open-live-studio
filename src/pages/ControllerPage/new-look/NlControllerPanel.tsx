import { useEffect, useId, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { NlButton, NlPanel, NlStatus } from '@/components/new-look'
import { cn } from '@/lib/cn'
import { pipShowsBlackBehind } from '@/lib/pip'
import { layoutControllerButtons } from '@/lib/controller-grid'
import { PAIRED_ROW_MIN_PX } from '@/lib/paired-controller-height'
import { formatChord, previewSelectActionId, type ActionId, type BusSlot, type Keymap } from '@/lib/keymap'
import { MutedMicIcon } from '@/components/ui/MutedMicIcon'
import { GuestDroppedBadge } from '@/components/ui/GuestDroppedBadge'
import { RecordingIndicator } from '@/components/ui/RecordingIndicator'
import { useProductionStore, type TransitionType } from '@/store/production.store'
import { useProductionsStore } from '@/store/productions.store'
import { useGraphicsStore } from '@/store/graphics.store'
import { useGuestsStore } from '@/store/guests.store'
import { AudioStreamWarningBadge, GuestHealthStrip, NoBgBadge } from '../TransitionPanel'
import { useMixerInputs } from '../useMixerInputs'
import { useMultiviewGrid } from '../useMultiviewGrid'
import {
  CUSTOM_DURATION_MAX_MS,
  CUSTOM_DURATION_MIN_MS,
  DURATION_PRESETS_MS,
  TRANSITION_GROUPS,
  TRANSITION_NAMES,
  formatDuration,
  parseCustomDuration,
  transitionLabel,
  type ControllerSettings,
} from './controller-settings'
import { FTB_HOLD_MS, useShiftHeld, type FtbHold } from './useFtbHold'
import { HideButton } from './panel-parts'
import { NEW_LOOK_PANEL_HELP } from '../panelHelp'

/**
 * New-look controller (OL-109a, #334), shown with `?look=new`.
 *
 * One set of source buttons, PiPs included: a click puts a source next
 * (green), Take or the transition button puts it on air (red). Shift+click, or
 * a click in the optional PGM row, cuts straight to air with the same command
 * as Shift and the source's number. Fade to black is a half-second hold. The
 * same store and the same commands as Classic, so Companion and other clients
 * show here as they do there. The buttons, and the PGM row, take the
 * multiviewer's rows, columns and tile order when the production reports them
 * (OL-109b, #335).
 */

/** A source button: a mixer input, or a PiP. Numbered sources first, then PiPs, as the number keys. */
export type BusTarget = { kind: 'input'; mixerInput: string } | { kind: 'pip'; pip: number }

/** The first key bound to `action`, for display ("Space", "Shift + 1"), or undefined. */
export function keyFor(keymap: Keymap, action: ActionId): string | undefined {
  const chord = Object.keys(keymap).find((c) => keymap[c] === action)
  return chord === undefined ? undefined : formatChord(chord)
}

interface SourceButtonModel {
  id: string
  target: BusTarget
  name: string
  onAir: boolean
  next: boolean
  keyLabel?: string
  title?: string
  marks: ReactNode
}

interface NlControllerPanelProps {
  settings: ControllerSettings
  keymap: Keymap
  onSelect: (target: BusTarget) => void
  onCutToAir: (target: BusTarget) => void
  onTake: () => void
  onTransition: () => void
  ftb: FtbHold
  black: boolean
  onDskToggle: (layer: number, visible: boolean) => void
  onOpenSettings: () => void
  onOpenShortcuts: () => void
  onOpenHelp: () => void
  onPopOut?: () => void
  onHide: () => void
  mutedMixerInputs?: Set<string>
  droppedMixerInputs?: Set<string>
  droppedPipIdxs?: Set<number>
}

export function NlControllerPanel(props: NlControllerPanelProps) {
  const { settings, keymap, onSelect, onCutToAir, onTake, onTransition, ftb, black, onDskToggle, mutedMixerInputs, droppedMixerInputs, droppedPipIdxs } = props
  const pgmInput = useProductionStore((s) => s.pgmInput)
  const pvwInput = useProductionStore((s) => s.pvwInput)
  const pgmPip = useProductionStore((s) => s.pgmPip)
  const pvwPip = useProductionStore((s) => s.pvwPip)
  const pips = useProductionStore((s) => s.pips)
  const guestHealth = useGuestsStore((s) => s.health)
  const { slots, recordedInputs, tileWarning } = useMixerInputs()
  const shiftHeld = useShiftHeld()
  const multiviewGrid = useMultiviewGrid()

  const buttons: SourceButtonModel[] = [
    ...slots.map((slot, i): SourceButtonModel => {
      const onAir = pgmPip === null && pgmInput === slot.mixerInput
      const next = pvwPip === null && pvwInput === slot.mixerInput
      const lit = onAir || next
      const warning = tileWarning(slot.mixerInput)
      const failure = guestHealth[slot.mixerInput]
      return {
        id: slot.mixerInput,
        target: { kind: 'input', mixerInput: slot.mixerInput },
        name: slot.name,
        onAir,
        next,
        keyLabel: i < 9 ? keyFor(keymap, previewSelectActionId((i + 1) as BusSlot)) : undefined,
        title: warning.title,
        marks: (
          <>
            {mutedMixerInputs?.has(slot.mixerInput) && <MutedMicIcon emphasized={lit} className="absolute top-1 right-1" size={9} />}
            {droppedMixerInputs?.has(slot.mixerInput) && <GuestDroppedBadge emphasized={lit} className="absolute top-1 left-1" size={9} />}
            {warning.badgeLabel && <AudioStreamWarningBadge emphasized={lit} label={warning.badgeLabel} />}
            {recordedInputs.has(slot.mixerInput) && <RecordingIndicator emphasized={lit} />}
            {failure && <GuestHealthStrip failure={failure} />}
          </>
        ),
      }
    }),
    ...pips.map((pip, pipIdx): SourceButtonModel => {
      const onAir = pgmPip === pipIdx
      const next = pvwPip === pipIdx
      const lit = onAir || next
      const noBg = pipShowsBlackBehind(pip)
      const n = slots.length + pipIdx
      return {
        id: `pip-${pipIdx}`,
        target: { kind: 'pip', pip: pipIdx },
        name: `PiP ${pipIdx + 1}`,
        onAir,
        next,
        keyLabel: n < 9 ? keyFor(keymap, previewSelectActionId((n + 1) as BusSlot)) : undefined,
        title: noBg ? 'No background — program shows black behind this PiP' : undefined,
        marks: (
          <>
            {noBg && <NoBgBadge emphasized={lit} />}
            {droppedPipIdxs?.has(pipIdx) && <GuestDroppedBadge emphasized={lit} className="absolute top-1 left-1" size={9} />}
          </>
        ),
      }
    }),
  ]

  // One placement for both rows, so a source sits in the same place in each:
  // the multiviewer's rows, columns and tile order when the production reports
  // them (OL-109b, #335), otherwise OL-109a's own placement.
  const grid = layoutControllerButtons(buttons.map((b) => b.target), multiviewGrid)
  const cells = grid.cells.map((i) => (i === null ? null : buttons[i] ?? null))
  // Same columns in both rows. The rows have a real minimum (OL-122, #364), so
  // when the panel is low the buttons scroll instead of spilling out of
  // 0-height rows onto Take and the transition button. With the PGM row on, a
  // PGM button and a source button have the same rows (OL-127, #374): the two
  // rows share the free height equally and never go under 32 px. With it off,
  // a source button never gets less than its own 44 px.
  //
  // Both rows use this one template object, and their areas get the same
  // share of the height and the same label width, so a PGM button and the
  // source button below it always have the same size and place (OL-134, #399).
  const paired = settings.showPgmRow
  const gridStyle: CSSProperties = {
    gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))`,
    gridTemplateRows: `repeat(${grid.rows}, ${paired ? PAIRED_ROW_SIZE : SOURCE_ROW_SIZE})`,
  }
  // Tighter with the PGM row on, so two rows of each fit in a laptop window (OL-134, #399).
  const gridGap = paired ? 'gap-1' : 'gap-1.5'

  const sourceGrid = (
    <div
      role="group"
      aria-label={paired ? undefined : 'Sources'}
      aria-labelledby={paired ? 'nl-source-row-label' : undefined}
      data-testid="nl-source-buttons"
      data-rows={grid.rows}
      data-cols={grid.cols}
      data-placement={grid.fromMultiview ? 'multiview' : 'own'}
      className={cn('grid flex-1', paired && 'min-w-0', gridGap)}
      style={gridStyle}
    >
      {cells.map((b, cell) => (b === null
        ? <EmptyCell key={`empty-${cell}`} />
        : (
          <SourceButton
            key={b.id}
            model={b}
            cutTarget={shiftHeld && !b.onAir}
            paired={paired}
            onClick={(e) => (e.shiftKey ? onCutToAir(b.target) : onSelect(b.target))}
          />
        )
      ))}
    </div>
  )

  return (
    <NlPanel
      title="Controller"
      help={NEW_LOOK_PANEL_HELP.controller}
      className="flex-1 @container"
      data-testid="nl-controller"
      actions={
        <>
          <NlButton size="sm" variant="ghost" onClick={props.onOpenHelp} title="Shortcuts cheat sheet (press ?)" aria-label="Shortcuts cheat sheet">?</NlButton>
          <NlButton size="sm" variant="ghost" onClick={props.onOpenShortcuts} title="Change the keyboard shortcuts">Keys</NlButton>
          <NlButton size="sm" variant="ghost" onClick={props.onOpenSettings} title="PGM row, favourite transitions, Fade to black hold, and video and audio delay per source">Settings</NlButton>
          {props.onPopOut && <NlButton size="sm" variant="ghost" onClick={props.onPopOut} title="Open the controller in its own window">Pop out</NlButton>}
          <HideButton panelName="Controller" onHide={props.onHide} />
        </>
      }
    >
      <div className="flex flex-col flex-1 min-h-0 gap-2">
        {/*
          The PGM row and the source buttons. With the PGM row off, one area
          that scrolls when the panel is too low. With it on (OL-134, #399),
          each has its own area that scrolls, with an equal share of the
          height, so the PGM row can never push the source buttons out of
          sight; the bottom row keeps room for both (usePairedBottomRowMin).
        */}
        <div
          data-testid="nl-controller-sources"
          className={cn('flex flex-col flex-1 min-h-0', paired ? 'gap-1.5' : 'gap-2 overflow-y-auto')}
        >
          {buttons.length === 0 ? (
            <p className="m-0 text-xs text-[var(--nl-text-muted)]">No sources in this production.</p>
          ) : (
            <>
              {paired && (
                <div data-testid="nl-pgm-area" className={PAIRED_AREA_CLASS}>
                  <div className="flex flex-1 gap-1.5">
                    <RowLabel id="nl-pgm-row-label" short="PGM">PGM: a click cuts to air</RowLabel>
                    <div role="group" aria-labelledby="nl-pgm-row-label" data-testid="nl-pgm-row" data-rows={grid.rows} data-cols={grid.cols} className={cn('grid flex-1 min-w-0', gridGap)} style={gridStyle}>
                      {cells.map((b, cell) => (b === null
                        ? <EmptyCell key={`empty-${cell}`} />
                        : <PgmButton key={b.id} model={b} onCut={() => onCutToAir(b.target)} />
                      ))}
                    </div>
                  </div>
                </div>
              )}
              {paired ? (
                <div data-testid="nl-source-area" className={PAIRED_AREA_CLASS}>
                  <div className="flex flex-1 gap-1.5">
                    <RowLabel id="nl-source-row-label" short="Next">Sources: a click chooses next, Shift+click cuts to air</RowLabel>
                    {sourceGrid}
                  </div>
                </div>
              ) : (
                <div data-testid="nl-source-area" className="flex flex-col gap-1 flex-1">
                  {sourceGrid}
                </div>
              )}
            </>
          )}
        </div>

        {/* Take, the transition button, the chooser, Fade to black and DSK: never covered, never scrolled away. */}
        <div data-testid="nl-controller-actions" className="flex flex-col gap-2 shrink-0">
          <div className="flex flex-wrap @[600px]:flex-nowrap items-stretch gap-2">
            <ActionButton
              onClick={onTake}
              className="bg-[var(--nl-text)] hover:bg-white text-[var(--nl-page)]"
              label="Take"
              hint={`Cut${hintKey(keyFor(keymap, 'transition.cut'))}`}
            />
            <ActionButton
              onClick={onTransition}
              className="bg-[var(--nl-accent-fill)] hover:bg-[var(--nl-accent-fill-hover)] text-[var(--nl-text-on-fill)]"
              label={<TransitionButtonLabel />}
              hint={keyFor(keymap, 'transition.auto') ?? ''}
              testId="nl-transition-button"
            />
            <TransitionChooser favourites={settings.favourites} />
            <FtbButton ftb={ftb} black={black} holdEnabled={settings.ftbHold} keyLabel={keyFor(keymap, 'transition.ftb')} />
          </div>

          <NlDskRow onToggle={onDskToggle} keyLabel={keyFor(keymap, 'dsk.toggleLayer0')} />
        </div>
      </div>
    </NlPanel>
  )
}

/** A source row with the PGM row off: never lower than a source button (`min-h-11`), and shares out any spare height. */
const SOURCE_ROW_SIZE = 'minmax(2.75rem, 1fr)'
/** A row with the PGM row on, the same in both: never lower than 32 px (`min-h-8`), and shares out any spare height. */
const PAIRED_ROW_SIZE = `minmax(${PAIRED_ROW_MIN_PX}px, 1fr)`
/**
 * The PGM area and the source area with the PGM row on (OL-134, #399): each
 * scrolls on its own, and both grow from 0 by the same share (`flex-1` is
 * `1 1 0%`), so they are always equally high.
 */
const PAIRED_AREA_CLASS = 'flex flex-col flex-1 min-h-0 overflow-y-auto'

const hintKey = (key: string | undefined) => (key ? ` · ${key}` : '')

/**
 * A row's label with the PGM row on: a short word in a narrow column at the
 * left of the row (OL-134, #399), so it takes no height. The full text names
 * the row's group for assistive technology and shows as a tooltip. Both
 * labels have the same width, so both grids have the same columns.
 */
function RowLabel({ id, short, children }: { id: string; short: string; children: string }) {
  return (
    <span id={id} title={children} className="shrink-0 w-9 pt-1 text-[11px] font-medium leading-tight text-[var(--nl-text-muted)]">
      <span aria-hidden="true">{short}</span>
      <span className="sr-only">{children}</span>
    </span>
  )
}

/** A multiviewer tile with no button (an input with no source): keeps the cell empty. */
function EmptyCell() {
  return <span aria-hidden="true" data-empty-cell="" />
}

function stateText(onAir: boolean, next: boolean): string | undefined {
  if (onAir && next) return 'On air · Next'
  if (onAir) return 'On air'
  if (next) return 'Next'
  return undefined
}

/** `paired`: the PGM row is on, so the button may get as low as a PGM button (32 px) instead of 44 px. */
function SourceButton({ model, cutTarget, paired, onClick }: { model: SourceButtonModel; cutTarget: boolean; paired: boolean; onClick: (e: MouseEvent<HTMLButtonElement>) => void }) {
  const { name, onAir, next, keyLabel, title, marks } = model
  const state = stateText(onAir, next)
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={onAir}
      title={title}
      data-state={onAir && next ? 'onAir next' : onAir ? 'onAir' : next ? 'next' : 'idle'}
      data-cut-target={cutTarget || undefined}
      className={cn(
        'relative flex flex-col items-center justify-center gap-0.5 min-w-0 px-1.5 rounded-[var(--nl-radius-control)] border-0',
        paired ? 'min-h-8 py-0' : 'min-h-11 py-1',
        'font-[family-name:var(--nl-font-sans)] normal-case tracking-normal text-[13px] font-semibold transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nl-accent)]',
        onAir
          ? 'bg-[var(--nl-on-air)] text-[var(--nl-text-on-fill)] cursor-default'
          : next
            ? 'bg-[var(--nl-next-fill)] hover:bg-[var(--nl-next-fill-hover)] text-[var(--nl-text-on-fill)] cursor-pointer'
            : 'bg-[var(--nl-button)] hover:bg-[var(--nl-button-hover)] text-[var(--nl-text)] cursor-pointer',
        // On air and in preview at once (another client can do that): red, with a green frame.
        onAir && next && 'shadow-[inset_0_0_0_3px_var(--nl-next)]',
        // While Shift is held, a click on this button cuts it to air.
        cutTarget && 'shadow-[inset_0_0_0_2px_var(--nl-on-air)]',
      )}
    >
      <span className="max-w-full truncate leading-tight" title={name}>{name}</span>
      {(state || keyLabel) && ' '}
      {(state || keyLabel) && (
        <span className="flex items-center gap-1.5 text-[11px] font-medium leading-none opacity-90">
          {keyLabel && <span className="nl-mono" title={`Key ${keyLabel}`}>{keyLabel}</span>}
          {keyLabel && state && ' '}
          {state && <span>{state}</span>}
        </span>
      )}
      {marks}
    </button>
  )
}

function PgmButton({ model, onCut }: { model: SourceButtonModel; onCut: () => void }) {
  const { name, onAir } = model
  return (
    <button
      type="button"
      onClick={onAir ? undefined : onCut}
      disabled={onAir}
      title={onAir ? `${name} is on air` : `Cut ${name} to air`}
      data-state={onAir ? 'onAir' : 'idle'}
      className={cn(
        // Fills its cell, so it is as high and wide as the source button below it (OL-127, #374).
        'relative flex items-center justify-center gap-1.5 min-w-0 min-h-8 px-1.5 rounded-[var(--nl-radius-control)] border-0',
        'font-[family-name:var(--nl-font-sans)] normal-case tracking-normal text-xs font-semibold transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nl-accent)]',
        onAir
          ? 'bg-[var(--nl-on-air)] text-[var(--nl-text-on-fill)] cursor-default'
          : 'bg-transparent text-[var(--nl-text)] shadow-[inset_0_0_0_1px_var(--nl-on-air)] hover:bg-[var(--nl-button)] cursor-pointer',
      )}
    >
      <span className="truncate">{name}</span>
      {onAir && ' '}
      {onAir && <span className="text-[11px] font-medium shrink-0">On air</span>}
    </button>
  )
}

function ActionButton({ onClick, className, label, hint, testId }: { onClick: () => void; className: string; label: ReactNode; hint: string; testId?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className={cn(
        'flex flex-col items-center justify-center gap-0.5 flex-1 min-w-[6.5rem] min-h-12 px-2 rounded-[var(--nl-radius-control)] border-0 cursor-pointer transition-colors',
        'font-[family-name:var(--nl-font-sans)] normal-case tracking-normal text-[15px] font-semibold',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nl-accent)]',
        className,
      )}
    >
      <span className="leading-tight">{label}</span>
      {hint && <span className="text-[11px] font-medium leading-none opacity-80">{hint}</span>}
    </button>
  )
}

/** "Fade 1 s": always the type and duration that the button uses. */
function TransitionButtonLabel() {
  const type = useProductionStore((s) => s.transitionType)
  const ms = useProductionStore((s) => s.transitionDurationMs)
  return <>{transitionLabel(type, ms)}</>
}

function FtbButton({ ftb, black, holdEnabled, keyLabel }: { ftb: FtbHold; black: boolean; holdEnabled: boolean; keyLabel?: string }) {
  const hint = black ? 'Click to bring back' : holdEnabled ? `Hold${hintKey(keyLabel)}` : `Click${hintKey(keyLabel)}`
  return (
    <button
      type="button"
      aria-pressed={black}
      data-testid="nl-ftb"
      data-holding={ftb.holding || undefined}
      onPointerDown={(e) => { if (e.button === 0) ftb.press() }}
      onPointerUp={ftb.release}
      onPointerLeave={ftb.release}
      onPointerCancel={ftb.release}
      // A click without a pointer (keyboard, assistive technology) only acts where no hold is needed.
      onClick={(e) => { if (e.detail === 0 && (black || !holdEnabled)) ftb.press() }}
      onContextMenu={(e) => e.preventDefault()}
      title={black ? 'The program is black. Click to bring the picture back.' : holdEnabled ? `Hold for ${FTB_HOLD_MS / 1000} s to fade the program to black` : 'Fade the program to black'}
      className={cn(
        'relative overflow-hidden flex flex-col items-center justify-center gap-0.5 flex-1 min-w-[6.5rem] min-h-12 px-1.5 py-1 rounded-[var(--nl-radius-control)] border-0 cursor-pointer select-none touch-none',
        'font-[family-name:var(--nl-font-sans)] normal-case tracking-normal text-[15px] font-semibold',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nl-accent)]',
        // Apart from the other buttons, so it is not hit by mistake.
        '@[600px]:ml-4',
        black
          ? 'bg-white text-[var(--nl-on-air)] shadow-[inset_0_0_0_4px_var(--nl-on-air)]'
          : 'bg-transparent text-[var(--nl-text)] shadow-[inset_0_0_0_1px_var(--nl-text-muted)] hover:bg-[var(--nl-button)]',
      )}
    >
      {!black && (
        <span
          aria-hidden="true"
          className="absolute inset-0 origin-left bg-[var(--nl-on-air)]"
          style={{ transform: `scaleX(${ftb.holding ? 1 : 0})`, transition: ftb.holding ? `transform ${FTB_HOLD_MS}ms linear` : 'none' }}
        />
      )}
      {/* Both lines may wrap rather than be cut off when the button is narrow (OL-122, #364). */}
      <span data-testid="nl-ftb-label" className="relative max-w-full text-center leading-tight text-balance">{black ? 'Black on air' : 'Fade to black'}</span>
      <span data-testid="nl-ftb-hint" className="relative max-w-full text-center text-[11px] font-medium leading-tight text-balance opacity-80">{hint}</span>
    </button>
  )
}

/** Three favourite types, More with every type, and the durations. */
function TransitionChooser({ favourites }: { favourites: readonly TransitionType[] }) {
  const transitionType = useProductionStore((s) => s.transitionType)
  const setTransitionType = useProductionStore((s) => s.setTransitionType)
  return (
    // Below Take, the transition button and Fade to black in a narrow panel; between them in a wide one.
    <div className="flex flex-col gap-1.5 basis-full @[600px]:basis-auto @[600px]:flex-[2] min-w-0 order-last @[600px]:order-none">
      <div role="group" aria-label="Transition type" className="flex gap-1.5">
        {favourites.map((t) => (
          <NlButton key={t} size="sm" className="flex-1 min-w-0 px-1.5" selected={transitionType === t} onClick={() => setTransitionType(t)}>
            <span className="truncate">{TRANSITION_NAMES[t]}</span>
          </NlButton>
        ))}
        <MoreTransitions current={transitionType} isFavourite={favourites.includes(transitionType)} onChoose={setTransitionType} />
      </div>
      <DurationChooser />
    </div>
  )
}

function MoreTransitions({ current, isFavourite, onChoose }: { current: TransitionType; isFavourite: boolean; onChoose: (t: TransitionType) => void }) {
  const [pos, setPos] = useState<CSSProperties | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const popoverId = useId()
  const open = pos !== null

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && rootRef.current?.contains(e.target)) return
      setPos(null)
    }
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setPos(null) }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const toggle = () => {
    if (open) { setPos(null); return }
    // Fixed, above the button: the panel clips anything that leaves it.
    const r = rootRef.current?.getBoundingClientRect()
    const width = 320
    const left = Math.max(8, Math.min((r?.right ?? width) - width, window.innerWidth - width - 8))
    const bottom = window.innerHeight - (r?.top ?? window.innerHeight) + 4
    setPos({ position: 'fixed', left, bottom, width, maxHeight: Math.max(160, (r?.top ?? 400) - 16) })
  }

  return (
    <div ref={rootRef} className="flex-1 min-w-0 flex">
      <NlButton
        size="sm"
        className="flex-1 min-w-0 px-1.5"
        selected={!isFavourite}
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        title={isFavourite ? 'Every transition type' : `${TRANSITION_NAMES[current]}, chosen under More`}
        onClick={toggle}
      >
        <span className="truncate">{isFavourite ? 'More' : `More: ${TRANSITION_NAMES[current]}`}</span>
      </NlButton>
      {open && (
        <div
          id={popoverId}
          role="group"
          aria-label="All transitions"
          className="overflow-y-auto p-3 flex flex-col gap-3 rounded-[var(--nl-radius-panel)] bg-[var(--nl-popover)] shadow-[0_8px_24px_#000a] text-[var(--nl-text)]"
          style={{ ...pos, zIndex: 40 }}
        >
          {TRANSITION_GROUPS.map((group) => (
            <div key={group.label} className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold">
                {group.label}
                {group.gpu && <span className="ml-1.5 text-[11px] font-medium text-[var(--nl-text-muted)]">needs a GPU</span>}
              </span>
              <div className="flex flex-wrap gap-1">
                {group.types.map((t) => (
                  <NlButton key={t} size="sm" selected={current === t} onClick={() => { onChoose(t); setPos(null) }}>
                    {TRANSITION_NAMES[t]}
                  </NlButton>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function DurationChooser() {
  const ms = useProductionStore((s) => s.transitionDurationMs)
  const setDuration = useProductionStore((s) => s.setTransitionDuration)
  const isCustom = !DURATION_PRESETS_MS.includes(ms)
  const [text, setText] = useState(() => (isCustom ? String(ms) : ''))
  const [focused, setFocused] = useState(false)
  const [invalid, setInvalid] = useState(false)

  // Follow a duration chosen elsewhere, but never overwrite what is being typed.
  useEffect(() => {
    if (!focused) setText(isCustom ? String(ms) : '')
  }, [ms, isCustom, focused])

  const commit = () => {
    setFocused(false)
    if (text.trim() === '') { setInvalid(false); return }
    const parsed = parseCustomDuration(text)
    setInvalid(parsed === null)
    if (parsed !== null) setDuration(parsed)
  }

  return (
    <div role="group" aria-label="Duration" className="flex gap-1.5">
      {DURATION_PRESETS_MS.map((preset) => (
        <NlButton key={preset} size="sm" className="flex-1 min-w-0 px-1.5" selected={ms === preset} onClick={() => { setDuration(preset); setInvalid(false) }}>
          {formatDuration(preset)}
        </NlButton>
      ))}
      <label
        className={cn(
          'flex-1 min-w-0 flex items-center gap-1 h-7 px-1.5 rounded-[var(--nl-radius-control)] bg-[var(--nl-field)] text-xs',
          isCustom && 'bg-[var(--nl-accent-tint)] shadow-[inset_0_-3px_0_var(--nl-accent)]',
          invalid && 'shadow-[inset_0_0_0_1px_var(--nl-warning)]',
        )}
        title={`Your own duration, ${CUSTOM_DURATION_MIN_MS} to ${CUSTOM_DURATION_MAX_MS.toLocaleString('en')} ms`}
      >
        <input
          type="text"
          inputMode="numeric"
          value={text}
          placeholder="Own"
          aria-label={`Own duration in ms, ${CUSTOM_DURATION_MIN_MS} to ${CUSTOM_DURATION_MAX_MS.toLocaleString('en')}`}
          aria-invalid={invalid || undefined}
          onFocus={() => setFocused(true)}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
          className="nl-mono w-full min-w-0 bg-transparent border-0 text-right text-[var(--nl-text)] placeholder:text-[var(--nl-text-muted)] focus:outline-none"
        />
        <span className="text-[11px] text-[var(--nl-text-muted)] shrink-0">ms</span>
      </label>
    </div>
  )
}

/** DSK buttons with the graphic's name. Same command as Classic's DSK panel. */
function NlDskRow({ onToggle, keyLabel }: { onToggle: (layer: number, visible: boolean) => void; keyLabel?: string }) {
  const dskState = useProductionStore((s) => s.dskState)
  const activeProductionId = useProductionStore((s) => s.activeProductionId)
  const assignments = useProductionsStore((s) => s.productions.find((p) => p.id === activeProductionId)?.graphicAssignments) ?? []
  const graphics = useGraphicsStore((s) => s.graphics)

  const layers = assignments.flatMap((a) => {
    const m = /dsk_in_(\d+)$/.exec(a.dskInput)
    if (!m) return []
    const layer = parseInt(m[1] ?? '0', 10)
    return [{ key: a.dskInput, layer, name: graphics.find((g) => g.id === a.graphicId)?.name ?? `DSK ${layer + 1}` }]
  })
  if (layers.length === 0) return null

  return (
    <div role="group" aria-label="DSK" className="flex items-center gap-1.5 shrink-0">
      <span className="text-[11px] font-medium text-[var(--nl-text-muted)] shrink-0" title="Downstream keyer: graphics over the program">DSK</span>
      {layers.map(({ key, layer, name }) => {
        const on = dskState[layer] ?? false
        return (
          <NlButton
            key={key}
            size="sm"
            className="flex-1 min-w-0"
            selected={on}
            title={`DSK ${layer + 1}: ${name}${layer === 0 && keyLabel ? ` (key ${keyLabel})` : ''}`}
            onClick={() => onToggle(layer, !on)}
          >
            <span className="truncate">{name}</span>
            <NlStatus state={on ? 'on' : 'off'} />
          </NlButton>
        )
      })}
    </div>
  )
}
