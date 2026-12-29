import { useCallback, useEffect, useRef, useState } from 'react'

/** How long Fade to black must be held (OL-109a, #334). */
export const FTB_HOLD_MS = 500

interface UseFtbHoldOptions {
  /** The program is black now. */
  black: boolean
  /** When false, one press fades to black. */
  holdEnabled: boolean
  onFade: () => void
  onRestore: () => void
}

export interface FtbHold {
  /** The button is being held and fills up. */
  holding: boolean
  /** Pointer down on the button, or the F key down. */
  press: () => void
  /** Pointer up or away, or the F key up. Before the half second, nothing happens. */
  release: () => void
}

/**
 * Fade to black as a hold (OL-109a, #334). While the program is not black,
 * the press must last {@link FTB_HOLD_MS}; letting go earlier does nothing.
 * While it is black, one press brings the picture back. With the hold setting
 * off, one press fades to black.
 */
export function useFtbHold({ black, holdEnabled, onFade, onRestore }: UseFtbHoldOptions): FtbHold {
  const [holding, setHolding] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = useRef({ black, holdEnabled, onFade, onRestore })
  latest.current = { black, holdEnabled, onFade, onRestore }

  const clear = () => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
  }

  const press = useCallback(() => {
    if (timer.current !== null) return
    const { black: isBlack, holdEnabled: hold } = latest.current
    if (isBlack) {
      latest.current.onRestore()
      return
    }
    if (!hold) {
      latest.current.onFade()
      return
    }
    setHolding(true)
    timer.current = setTimeout(() => {
      timer.current = null
      setHolding(false)
      latest.current.onFade()
    }, FTB_HOLD_MS)
  }, [])

  const release = useCallback(() => {
    clear()
    setHolding(false)
  }, [])

  useEffect(() => clear, [])

  return { holding, press, release }
}

/** True while a Shift key is held (OL-109a, #334): the source buttons then show which a click cuts to air. */
export function useShiftHeld(): boolean {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => setHeld(e.shiftKey)
    const onBlur = () => setHeld(false)
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKey)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKey)
      window.removeEventListener('blur', onBlur)
    }
  }, [])
  return held
}
