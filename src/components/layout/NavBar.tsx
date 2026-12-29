import { NavLink } from 'react-router'
import { cn } from '@/lib/cn'
import { ConnectionStatus, NlConnectionStatus } from '@/components/ui/ConnectionStatus'
import { Tooltip } from '@/components/ui/Tooltip'
import { useLook } from '@/store/look.store'
import { ByLook } from '@/components/look/ByLook'
import { TO_CONTROL_ROOM_LIST } from '@/lib/controlRoomList'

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

/** Classic menu: icons only, names in tooltips. Unchanged by the new look (#368). */
function ClassicNavBar() {
  return (
    <nav className="flex flex-col items-stretch w-[60px] shrink-0 bg-[--color-surface-2] border-r border-[--color-border]">
      {/* Logo — h-14 matches PageHeader height so the border-b lines up */}
      <NavLink to="/productions" className="h-14 flex items-center justify-center border-b border-[--color-border] cursor-pointer hover:bg-zinc-900 transition-colors">
        <OpenLiveLogo />
      </NavLink>

      {/* Nav items */}
      <div className="flex-1 flex flex-col gap-1 p-1.5 pt-3">
        {NAV_ITEMS.map(({ to, label, description, Icon }) => (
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

function NlControlRoomIcon() {
  // A screen, as in docs/design/new-look/control-room.html.
  return (
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="12" rx="1.5" />
      <path d="M8 20h8M12 16v4" />
    </svg>
  )
}

function NlInputsOutputsIcon() {
  return (
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 8h16M17 5l3 3-3 3M20 16H4M7 13l-3 3 3 3" />
    </svg>
  )
}

/**
 * New-look left menu (OL-124a, #368), after docs/design/new-look/control-room.html:
 * the purple mark, then each page with its icon and name, and the connection
 * status at the bottom. The current page has a tint and an accent bar (not
 * colour alone) and `aria-current="page"`. Control room always opens the list
 * of productions, also from Production options or New production.
 */
function NlNavBar() {
  const items = [
    { to: '/productions', label: 'Control room', Icon: NlControlRoomIcon, state: TO_CONTROL_ROOM_LIST },
    { to: '/setup', label: 'Inputs and outputs', Icon: NlInputsOutputsIcon, state: undefined },
  ]
  return (
    <nav
      aria-label="Main"
      data-look-nav="new"
      // At most 76 px wide (#368), as in the mockup.
      className="flex flex-col items-stretch gap-1.5 w-[76px] max-w-[76px] shrink-0 px-2 py-3.5 bg-[var(--nl-panel)] text-[var(--nl-text-muted)] font-[family-name:var(--nl-font-sans)] normal-case tracking-normal"
    >
      <div className="flex justify-center mb-3.5">
        <OpenLiveLogo />
      </div>

      {items.map(({ to, label, Icon, state }) => (
        <NavLink
          key={to}
          to={to}
          state={state}
          className={({ isActive }) =>
            cn(
              'flex flex-col items-center gap-[5px] px-0.5 py-2.5 rounded-md text-[11px] leading-[1.2] text-center no-underline transition-colors',
              'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--nl-accent)]',
              isActive
                ? 'bg-[var(--nl-accent-tint)] text-[var(--nl-text-on-fill)] shadow-[inset_3px_0_0_var(--nl-accent)]'
                : 'hover:bg-[var(--nl-button)] hover:text-[var(--nl-text)]',
            )
          }
        >
          <Icon />
          {label}
        </NavLink>
      ))}

      <div className="mt-auto">
        <NlConnectionStatus />
      </div>
    </nav>
  )
}

/** The left menu in Shell (/productions, /setup, /studio); /pane pop-outs have none. */
export function NavBar() {
  return <ByLook classic={<ClassicNavBar />} newLook={<NlNavBar />} />
}
