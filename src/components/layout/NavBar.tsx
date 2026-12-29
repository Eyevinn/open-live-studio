import { NavLink } from 'react-router'
import { cn } from '@/lib/cn'
import { ConnectionStatus } from '@/components/ui/ConnectionStatus'
import { Tooltip } from '@/components/ui/Tooltip'
import { useLook } from '@/store/look.store'

function OpenLiveLogo() {
  // Orange in Classic (unchanged), purple in the new look (#310).
  const isNewLook = useLook() === 'new'
  const bg = isNewLook ? 'bg-[var(--nl-mark)]' : 'bg-orange-500'
  const text = isNewLook ? 'text-[var(--nl-mark)]' : 'text-orange-500'
  return (
    <div className="flex items-center gap-2" aria-label="Open Live">
      <div className={`w-3 h-3 ${bg} shrink-0`} />
      <div className="flex flex-col" style={{ lineHeight: 1.1 }}>
        <span className={`text-[10px] font-bold tracking-[0.2em] ${text}`}>OPEN</span>
        <span className={`text-[10px] font-bold tracking-[0.2em] ${text}`}>LIVE</span>
      </div>
    </div>
  )
}

function IOIcon() {
  // Bidirectional arrows — left-pointing on top, right-pointing on bottom
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
      <path d="M4 8h16M4 8l3-3M4 8l3 3" stroke="var(--color-accent)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M20 16H4M20 16l-3-3M20 16l-3 3" stroke="var(--color-accent)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function ProductionsIcon() {
  // Clapperboard
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
      <rect x="3" y="8" width="18" height="13" rx="1.5" stroke="var(--color-accent)" strokeWidth="1.5" />
      <path d="M3 12h18" stroke="var(--color-accent)" strokeWidth="1.5" />
      <path d="M7 8L5 12" stroke="var(--color-accent)" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M11 8L9 12" stroke="var(--color-accent)" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M15 8l-2 4" stroke="var(--color-accent)" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M19 8l-2 4" stroke="var(--color-accent)" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

const NAV_ITEMS = [
  { to: '/setup',       label: 'I/O',         description: 'Configure sources, outputs and other production I/O', Icon: IOIcon },
  { to: '/productions', label: 'Productions', description: 'Browse and manage your productions',                    Icon: ProductionsIcon },
]

export function NavBar() {
  // The new look calls the I/O page "Inputs and outputs" (OL-117a, studio#346)
  // and Productions "Control room" (OL-115, studio#318).
  const isNewLook = useLook() === 'new'
  const items = isNewLook
    ? NAV_ITEMS.map((item) => (
      item.to === '/setup' ? { ...item, label: 'Inputs and outputs', description: 'Sources, outputs and the rest shared by all productions' }
      // "Control room", as on the Open Live site (OL-115, studio#318).
      : item.to === '/productions' ? { ...item, label: 'Control room', description: 'What is running, and every production' }
      : item))
    : NAV_ITEMS
  return (
    <nav className="flex flex-col items-stretch w-[60px] shrink-0 bg-[--color-surface-2] border-r border-[--color-border]">
      {/* Logo — h-14 matches PageHeader height so the border-b lines up */}
      <NavLink to="/productions" className="h-14 flex items-center justify-center border-b border-[--color-border] cursor-pointer hover:bg-zinc-900 transition-colors">
        <OpenLiveLogo />
      </NavLink>

      {/* Nav items */}
      <div className="flex-1 flex flex-col gap-1 p-1.5 pt-3">
        {items.map(({ to, label, description, Icon }) => (
          <NavLink
            key={to}
            to={to}
            aria-label={label}
            className={({ isActive }) =>
              cn(
                'flex items-center justify-center py-3 rounded transition-all',
                isActive
                  ? 'bg-[--color-accent] text-[--color-text-dark]'
                  : 'text-[--color-text-muted] hover:text-[--color-text-primary] hover:bg-[rgba(89,203,232,0.1)]',
              )
            }
          >
            <Tooltip title={label} content={description}>
              <Icon />
            </Tooltip>
          </NavLink>
        ))}
      </div>

      {/* Bottom: connection status */}
      <div className="p-1.5 pb-5">
        <ConnectionStatus />
      </div>
    </nav>
  )
}
