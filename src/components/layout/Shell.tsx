import { Outlet } from 'react-router'
import { NavBar } from './NavBar'
import { GlobalIdleBanner } from './GlobalIdleBanner'
import { useOscAuth } from '@/hooks/useOscAuth'
import { useConnectionCheck } from '@/hooks/useConnectionCheck'
import { useSessionKeepAlive } from '@/hooks/useSessionKeepAlive'
import { ToastContainer } from '@/components/ui/ToastContainer'

export function Shell() {
  useOscAuth()
  useConnectionCheck()
  // Hold a controller keep-alive for the selected production while any Studio
  // view is open — Productions list and I/O setup included — not only while the
  // mixer view is mounted, so routine operator navigation never re-arms the
  // backend idle auto-deactivate (#139).
  useSessionKeepAlive()

  return (
    <div className="flex h-full w-full min-h-0 min-w-0 bg-[--color-surface-1]">
      <NavBar />

      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        {/* Idle-timeout warning surfaced across every Studio view — the mixer's
            own IdleWarningBanner suppresses this one to avoid duplication (#140). */}
        <GlobalIdleBanner />
        {/* Studio's messages take their own room above the page instead of floating
            over it, so they never cover a control (OL-133, #398). The only
            ToastContainer in this window: pages inside Shell do not render one. */}
        <ToastContainer />
        <main className="flex-1 min-h-0 overflow-hidden flex flex-col">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
