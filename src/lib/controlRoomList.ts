import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router'

/**
 * "Control room" in the new-look menu always opens the list of productions
 * (OL-124a, #368), also from Production options or New production, which are
 * local state on the same /productions route. The menu link carries this
 * router state so the page can tell that request apart from any other
 * navigation, and the unsaved-changes guard can ask first.
 */
export interface ControlRoomListState {
  toControlRoomList: true
}

export const TO_CONTROL_ROOM_LIST: ControlRoomListState = { toControlRoomList: true }

export function isToControlRoomList(state: unknown): state is ControlRoomListState {
  return typeof state === 'object' && state !== null && (state as Partial<ControlRoomListState>).toControlRoomList === true
}

/**
 * Calls `onList` each time a navigation with `TO_CONTROL_ROOM_LIST` lands
 * (a new `location.key`), including the first render after arriving from
 * another page. It also fires when browser Back/Forward returns to a history
 * entry that carries this state; that is harmless, as it only shows the list.
 */
export function useOnControlRoomList(onList: () => void) {
  const location = useLocation()
  const latest = useRef(onList)
  useEffect(() => { latest.current = onList })
  const wanted = isToControlRoomList(location.state)
  useEffect(() => {
    if (wanted) latest.current()
  }, [location.key, wanted])
}
