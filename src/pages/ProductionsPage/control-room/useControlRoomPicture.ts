import { useCallback, useEffect, useRef, useState } from 'react'
import { WhepClient } from '@/lib/webrtc'
import { getApiToken } from '@/lib/sat'
import { BASE as API_BASE } from '@/lib/base'
import {
  ControlRoomPicture, type PictureClient, type PictureClientCallbacks, type PictureState,
} from '@/lib/control-room'

/**
 * One WHEP session through open-live's proxy (`POST /api/v1/whep-proxy`), as
 * the PGM panel uses (PgmPreview). `disconnect()` waits for a connect still in
 * flight to settle before it closes, so a closed session can never come back
 * as a second one (spec §4.3: never two sessions, not even briefly).
 */
class ProxiedWhepClient implements PictureClient {
  private inner: WhepClient | null = null
  private connecting: Promise<boolean> | null = null
  private closed = false

  constructor(private readonly endpoint: string, private readonly callbacks: PictureClientCallbacks) {}

  connect(): Promise<boolean> {
    this.connecting = (async () => {
      const token = await getApiToken().catch(() => undefined)
      if (this.closed) return false
      this.inner = new WhepClient(this.endpoint, this.callbacks, {
        iceServersUrl: `${API_BASE}/api/v1/ice-servers`,
        proxyUrl: `${API_BASE}/api/v1/whep-proxy`,
        authToken: token,
      })
      return this.inner.connect()
    })()
    return this.connecting
  }

  async disconnect(): Promise<void> {
    this.closed = true
    if (this.connecting) await this.connecting.catch(() => false)
    await this.inner?.disconnect()
    this.inner = null
  }
}

const IDLE: PictureState = { productionId: null, status: 'idle', stream: null }

/** True while the tab is in front. */
function useDocumentVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden')
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  return visible
}

/**
 * The control room's one live picture (OL-115, spec §4). The page owns it, not
 * the cards: `target` is the playing card's production and PGM endpoint, and
 * `pictureRef` goes on that card's picture so the stream plays only while the
 * tab is in front and at least half of the picture is in view. Opens no
 * controller WebSocket and sends no KEEP_ALIVE (spec §4.1).
 */
export function useControlRoomPicture(target: { productionId: string; endpoint: string } | null) {
  const [state, setState] = useState<PictureState>(IDLE)
  const controllerRef = useRef<ControlRoomPicture | null>(null)
  if (!controllerRef.current) {
    controllerRef.current = new ControlRoomPicture((endpoint, callbacks) => new ProxiedWhepClient(endpoint, callbacks), setState)
  }
  const controller = controllerRef.current

  // Leaving the page closes the stream at once with DELETE.
  useEffect(() => {
    controller.resume()
    return () => controller.dispose()
  }, [controller])

  const productionId = target?.productionId ?? null
  const endpoint = target?.endpoint ?? null
  useEffect(() => { controller.setTarget(productionId, endpoint) }, [controller, productionId, endpoint])

  const [element, setElement] = useState<Element | null>(null)
  const pictureRef = useCallback((el: Element | null) => setElement(el), [])
  const [inView, setInView] = useState(true)
  useEffect(() => {
    if (!element || typeof IntersectionObserver === 'undefined') { setInView(true); return }
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1]
      if (entry) setInView(entry.isIntersecting && entry.intersectionRatio >= 0.5)
    }, { threshold: [0, 0.5, 1] })
    observer.observe(element)
    return () => observer.disconnect()
  }, [element])

  const visible = useDocumentVisible()
  const watchable = visible && inView && !!element
  useEffect(() => { controller.setWatchable(watchable) }, [controller, watchable])

  const retry = useCallback(() => controller.retry(), [controller])
  return { picture: state, watchable, pictureRef, retry }
}
