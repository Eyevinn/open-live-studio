import { useEffect, useRef, useState } from 'react'
import { NlButton, NlStatus, type NlState } from '@/components/new-look'
import type { GatewayHealth, GatewayInputFlowState } from '@/lib/api'
import { cn } from '@/lib/cn'
import { heartbeatAge, healthLabel } from '@/lib/gateway'
import { useGatewaysStore } from '@/store/gateways.store'
import { useProductionsStore } from '@/store/productions.store'
import { useSourcesStore } from '@/store/sources.store'
import { FLOW_STATE_LABEL, uplinkSummary } from '../GatewaysPanel'
import { timeSince } from '../SourcesPanel'
import { Fact, Hint, NlSidePanel, SIDE_PANEL_SLOT, TABLE_FRAME, tabGridClass } from './NlSidePanel'

/**
 * The Gateways tab of the new-look Inputs and outputs page (OL-117c,
 * studio#348). Read-only, as in Classic: each venue gateway with its state,
 * when it was last seen, its host, Strom version and devices; its inputs
 * (flow state, uplink, whether Open Live has the source, and the production
 * that uses it) open in the side panel so the list stays visible.
 */

export const GATEWAYS_DESCRIPTION = 'Venue gateway boxes that send cameras to Open Live.'

const POLL_INTERVAL_MS = 5000

export const HEALTH_STATE: Record<GatewayHealth, NlState> = {
  healthy: 'on',
  down: 'warning',
  unknown: 'off',
}

const FLOW_STATE: Record<GatewayInputFlowState, NlState> = {
  playing: 'on',
  paused: 'off',
  idle: 'off',
}

type Registration = 'active' | 'inactive' | 'not-registered'

const REGISTRATION_LABEL: Record<Registration, string> = {
  active: 'Active',
  inactive: 'Inactive',
  'not-registered': 'Not registered',
}

export function NlGatewaysTab() {
  const { gateways, isLoading, lastFetchedAt, fetchAll } = useGatewaysStore()
  const productions = useProductionsStore((s) => s.productions)
  const fetchProductions = useProductionsStore((s) => s.fetchAll)
  const sources = useSourcesStore((s) => s.sources)
  const fetchSources = useSourcesStore((s) => s.fetchAll)

  useEffect(() => {
    void fetchAll()
    const id = setInterval(() => void fetchAll(), POLL_INTERVAL_MS)
    return () => clearInterval(id)
  }, [fetchAll])

  // The inputs' "Open Live" and "Production" columns come from these lists.
  useEffect(() => {
    void fetchProductions()
    void fetchSources()
  }, [fetchProductions, fetchSources])

  const [openId, setOpenId] = useState<string | null>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)

  // source id -> production name (the first production the source is in), as in Classic.
  const productionBySource = new Map<string, string>()
  for (const p of productions) {
    for (const s of p.sources) {
      if (!productionBySource.has(s.sourceId)) productionBySource.set(s.sourceId, p.name)
    }
  }
  const registrationBySource = new Map<string, 'active' | 'inactive'>()
  for (const s of sources) registrationBySource.set(s.id, s.status)

  function close() {
    setOpenId(null)
    returnFocusRef.current?.focus()
    returnFocusRef.current = null
  }

  const sorted = [...gateways].sort((a, b) => a.name.localeCompare(b.name))
  const openGateway = openId ? gateways.find((g) => g.id === openId) ?? null : null

  return (
    <div className={tabGridClass(!!openGateway)}>
      <div className="flex flex-col gap-3 min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          <p className="m-0 mr-auto text-[13px] text-[var(--nl-text-muted)]">{GATEWAYS_DESCRIPTION}</p>
          <span className="nl-mono text-[11px] text-[var(--nl-text-muted)]">
            {gateways.length} {gateways.length === 1 ? 'gateway' : 'gateways'} · refreshed {timeSince(lastFetchedAt)}{isLoading ? ' · refreshing…' : ''}
          </span>
        </div>

        <div className={TABLE_FRAME}>
          <table className="w-full table-fixed border-collapse text-[13px]">
            <caption className="sr-only">Gateways</caption>
            <colgroup>
              <col className="w-[22%]" />
              <col className="w-[14%]" />
              <col className="w-[12%]" />
              <col />
              <col className="w-[16%]" />
              <col className="w-[110px]" />
            </colgroup>
            <thead>
              <tr className="text-left text-[11px] font-medium text-[var(--nl-text-muted)]">
                <th scope="col" className="py-2 px-2 font-medium">Name</th>
                <th scope="col" className="py-2 px-2 font-medium">State</th>
                <th scope="col" className="py-2 px-2 font-medium">Last seen</th>
                <th scope="col" className="py-2 px-2 font-medium">Host</th>
                <th scope="col" className="py-2 px-2 font-medium">Devices</th>
                <th scope="col" className="py-2 px-2 font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {gateways.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-4 px-2 text-[var(--nl-text-muted)]">
                    {isLoading ? 'Loading gateways…' : 'No gateways registered. Register a venue gateway box on Open Live to see it here.'}
                  </td>
                </tr>
              )}
              {sorted.map((g) => {
                const inputs = g.inputs ?? []
                const selected = openId === g.id
                const devices = [
                  g.deviceCount != null ? `${g.deviceCount} devices` : null,
                  g.streamingCount != null ? `${g.streamingCount} streaming` : null,
                ].filter(Boolean).join(' · ')
                const host = [g.host, g.stromVersion ? `Strom ${g.stromVersion}` : null].filter(Boolean).join(' · ')
                return (
                  <tr
                    key={g.id}
                    data-testid={`gateway-row-${g.id}`}
                    className={cn('border-t border-[var(--nl-line)] align-top', selected && 'bg-[var(--nl-accent-tint)] shadow-[inset_3px_0_0_var(--nl-accent)]')}
                  >
                    <td className="py-2 px-2 min-w-0"><span className="block font-semibold truncate" title={g.name}>{g.name}</span></td>
                    <td className="py-2 px-2" data-testid="gateway-state"><NlStatus state={HEALTH_STATE[g.health]} label={healthLabel(g.health)} /></td>
                    <td className="py-2 px-2 text-[var(--nl-text-muted)]">{heartbeatAge(g.lastSeenAt)}</td>
                    <td className="py-2 px-2 min-w-0">
                      {host ? <span className="block nl-mono text-[11px] truncate" title={host}>{host}</span> : <span className="text-[var(--nl-text-muted)]">Not reported</span>}
                    </td>
                    <td className="py-2 px-2 min-w-0" data-testid="gateway-devices">
                      {devices ? <span className="block nl-mono text-[11px] truncate" title={devices}>{devices}</span> : <span className="text-[var(--nl-text-muted)]">Not reported</span>}
                    </td>
                    <td className="py-1.5 px-2">
                      <div className="flex justify-end">
                        <NlButton
                          size="sm"
                          selected={selected}
                          aria-label={`Inputs of ${g.name}`}
                          onClick={(e) => { returnFocusRef.current = e.currentTarget; setOpenId(g.id) }}
                        >
                          {`Inputs (${inputs.length})`}
                        </NlButton>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {openGateway && (
        <div className={SIDE_PANEL_SLOT}>
          <NlSidePanel
            title={openGateway.name}
            subtitle={`${healthLabel(openGateway.health)} · last seen ${heartbeatAge(openGateway.lastSeenAt)}`}
            onClose={close}
            focusClose
            testId="nl-gateway-panel"
          >
            <div className="grid grid-cols-2 gap-3">
              <Fact label="State"><NlStatus state={HEALTH_STATE[openGateway.health]} label={healthLabel(openGateway.health)} /></Fact>
              <Fact label="Host"><span className="nl-mono text-[12px] break-all">{openGateway.host ?? 'Not reported'}</span></Fact>
              <Fact label="Strom version"><span className="nl-mono text-[12px]">{openGateway.stromVersion ?? 'Not reported'}</span></Fact>
              <Fact label="Devices">
                <span className="nl-mono text-[12px]">
                  {openGateway.deviceCount != null ? openGateway.deviceCount : 'Not reported'}
                  {openGateway.streamingCount != null ? ` · ${openGateway.streamingCount} streaming` : ''}
                </span>
              </Fact>
            </div>
            <section aria-label="Inputs" className="flex flex-col gap-2">
              <h3 className="m-0 text-[13px] font-semibold normal-case tracking-normal">Inputs</h3>
              {(openGateway.inputs ?? []).length === 0 ? (
                <Hint>{openGateway.lastSeenAt ? 'No inputs reported in the last heartbeat.' : 'No heartbeat received yet.'}</Hint>
              ) : (
                <ul className="m-0 p-0 list-none flex flex-col gap-2">
                  {(openGateway.inputs ?? []).map((input) => {
                    const registration: Registration = input.sourceId
                      ? (registrationBySource.get(input.sourceId) ?? 'inactive')
                      : 'not-registered'
                    const production = input.sourceId ? productionBySource.get(input.sourceId) ?? null : null
                    return (
                      <li
                        key={input.inputId}
                        data-testid={`gateway-input-${input.inputId}`}
                        className="flex flex-col gap-1 rounded-[var(--nl-radius-control)] bg-[var(--nl-button)] px-3 py-2 min-w-0"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-semibold truncate mr-auto">{input.name}</span>
                          <NlStatus state={FLOW_STATE[input.flowState]} label={FLOW_STATE_LABEL[input.flowState]} />
                        </div>
                        <span className="nl-mono text-[11px] text-[var(--nl-text-muted)] break-all">{input.inputId}</span>
                        <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[12px]">
                          <dt className="text-[var(--nl-text-muted)]">Uplink</dt>
                          <dd className="m-0 nl-mono">{uplinkSummary(input)}</dd>
                          <dt className="text-[var(--nl-text-muted)]">Open Live</dt>
                          <dd className="m-0">{REGISTRATION_LABEL[registration]}</dd>
                          <dt className="text-[var(--nl-text-muted)]">Production</dt>
                          <dd className="m-0">{production ?? 'None'}</dd>
                        </dl>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
            <div className="flex justify-end pt-1">
              <NlButton onClick={close}>Close</NlButton>
            </div>
          </NlSidePanel>
        </div>
      )}
    </div>
  )
}
