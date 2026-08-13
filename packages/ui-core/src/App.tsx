import { CONTRACT_METADATA } from '@lens/contracts-types'
import { ROUTES, type LensApiClient, type RouteArea } from '@lens/api-client'
import { connectionStore, type SyncController } from '@lens/domain'
import {
  Activity,
  Archive,
  Blocks,
  Bot,
  Braces,
  Cable,
  ChevronRight,
  CircleAlert,
  Database,
  FileBox,
  Gauge,
  History,
  Inbox,
  ListTree,
  Menu,
  MessageSquare,
  Radio,
  RefreshCw,
  Route,
  ScrollText,
  Settings2,
  ShieldCheck,
  Trash2,
  Unplug,
  Workflow,
  X
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useStore } from 'zustand'
import { JsonView } from './JsonView.js'
import { RouteSummary, RouteWorkbench } from './RouteRunner.js'

type PageId =
  | 'dashboard'
  | 'tasks'
  | 'agents'
  | 'messages'
  | 'calls'
  | 'context'
  | 'config'
  | 'capabilities'
  | 'history'
  | 'results'
  | 'artifacts'
  | 'routes'
  | 'events'
  | 'requests'

interface NavItem {
  readonly id: PageId
  readonly label: string
  readonly icon: typeof Activity
  readonly area?: RouteArea
}

const primaryNav: readonly NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: Gauge },
  { id: 'tasks', label: 'Tasks', icon: ListTree, area: 'task' },
  { id: 'agents', label: 'Agents', icon: Bot, area: 'agent' },
  { id: 'messages', label: 'Messages', icon: MessageSquare, area: 'message' },
  { id: 'calls', label: 'Calls', icon: Workflow, area: 'call' },
  { id: 'context', label: 'Context', icon: Braces, area: 'context' },
  { id: 'config', label: 'Config', icon: Settings2, area: 'config' },
  { id: 'capabilities', label: 'Capabilities', icon: Blocks, area: 'capability' },
  { id: 'history', label: 'History', icon: History, area: 'history' },
  { id: 'results', label: 'Results', icon: Inbox, area: 'result' },
  { id: 'artifacts', label: 'Artifacts', icon: FileBox, area: 'artifact' }
]

const diagnosticNav: readonly NavItem[] = [
  { id: 'routes', label: 'Route Catalog', icon: Route },
  { id: 'events', label: 'Event Stream', icon: Radio },
  { id: 'requests', label: 'Request Log', icon: ScrollText }
]

export function App({
  client,
  sync,
  resetIdentity
}: {
  readonly client: LensApiClient
  readonly sync: SyncController
  readonly resetIdentity: () => void
}) {
  const [page, setPage] = useState<PageId>('dashboard')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  useEffect(() => {
    sync.start()
    return () => sync.stop()
  }, [sync])
  const selected = [...primaryNav, ...diagnosticNav].find((item) => item.id === page) ?? primaryNav[0]
  return (
    <div className="app-shell">
      <button className="mobile-menu" type="button" aria-label="Open navigation" title="Open navigation" onClick={() => setSidebarOpen(true)}>
        <Menu size={20} />
      </button>
      {sidebarOpen && <button className="sidebar-scrim" type="button" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}
      <aside className={sidebarOpen ? 'sidebar is-open' : 'sidebar'}>
        <header className="brand">
          <div className="brand__mark">LF</div>
          <div>
            <strong>Lens Facet</strong>
            <span>Backend workbench</span>
          </div>
          <button className="icon-button sidebar-close" type="button" aria-label="Close navigation" title="Close navigation" onClick={() => setSidebarOpen(false)}>
            <X size={17} />
          </button>
        </header>
        <nav className="nav" aria-label="Primary navigation">
          <NavGroup items={primaryNav} page={page} onSelect={(next) => { setPage(next); setSidebarOpen(false) }} />
          <div className="nav__label">Diagnostics</div>
          <NavGroup items={diagnosticNav} page={page} onSelect={(next) => { setPage(next); setSidebarOpen(false) }} />
        </nav>
        <SidebarConnection client={client} />
      </aside>
      <main className="main">
        <Topbar title={selected?.label ?? 'Lens Facet'} sync={sync} />
        <ConnectionBanner resetIdentity={resetIdentity} sync={sync} />
        <div className="page-content">
          {page === 'dashboard' && <Dashboard client={client} />}
          {selected?.area !== undefined && <ResourcePage client={client} area={selected.area} title={selected.label} />}
          {page === 'routes' && <RouteCatalog onOpen={(area) => {
            if (area === 'runtime') {
              setPage('dashboard')
              return
            }
            const item = primaryNav.find((nav) => nav.area === area)
            if (item !== undefined) setPage(item.id)
          }} />}
          {page === 'events' && <EventStream />}
          {page === 'requests' && <RequestLog />}
        </div>
      </main>
    </div>
  )
}

function NavGroup({ items, page, onSelect }: { readonly items: readonly NavItem[]; readonly page: PageId; readonly onSelect: (page: PageId) => void }) {
  return items.map((item) => {
    const Icon = item.icon
    return (
      <button key={item.id} type="button" className={page === item.id ? 'nav__item is-active' : 'nav__item'} onClick={() => onSelect(item.id)}>
        <Icon size={17} />
        <span>{item.label}</span>
        {page === item.id && <ChevronRight className="nav__arrow" size={14} />}
      </button>
    )
  })
}

function Topbar({ title, sync }: { readonly title: string; readonly sync: SyncController }) {
  const phase = useStore(connectionStore, (state) => state.phase)
  return (
    <header className="topbar">
      <div>
        <h1>{title}</h1>
        <span className={`phase phase--${phase}`}><i />{phaseLabel(phase)}</span>
      </div>
      <button className="button" type="button" onClick={() => sync.reconnect()}>
        <RefreshCw size={15} /> Reconnect
      </button>
    </header>
  )
}

function SidebarConnection({ client }: { readonly client: LensApiClient }) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const sequence = useStore(connectionStore, (state) => state.sequence)
  return (
    <div className="sidebar-status">
      <div><Cable size={15} /><span>{phaseLabel(phase)}</span></div>
      <code title={client.identity.clientId}>{compact(client.identity.clientId, 24)}</code>
      <span>{sequence === null ? 'No SSE sequence' : `SSE #${sequence}`}</span>
    </div>
  )
}

function ConnectionBanner({ resetIdentity, sync }: { readonly resetIdentity: () => void; readonly sync: SyncController }) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const detail = useStore(connectionStore, (state) => state.detail)
  const retry = useStore(connectionStore, (state) => state.nextRetryAt)
  if (phase === 'synced') return null
  if (phase === 'pair-gate') {
    return (
      <section className="connection-banner connection-banner--warning">
        <ShieldCheck size={20} />
        <div>
          <strong>Device whitelist approval required</strong>
          <p>The backend recorded this browser as unverified. Manually set its <code>isVerified</code> value in <code>config/pair.json</code>, then reconnect. This WebUI does not read the Pair file.</p>
        </div>
        <button className="button" type="button" onClick={() => sync.reconnect()}><RefreshCw size={15} /> Retry</button>
        <button className="button" type="button" onClick={resetIdentity}><RotateIdentityIcon /> New identity</button>
      </section>
    )
  }
  return (
    <section className="connection-banner">
      {phase === 'error' ? <CircleAlert size={20} /> : <Activity size={20} />}
      <div>
        <strong>{phaseLabel(phase)}</strong>
        <p>{detail}{retry === null ? '' : ` Next retry ${new Date(retry).toLocaleTimeString()}.`}</p>
      </div>
    </section>
  )
}

function RotateIdentityIcon() {
  return <Unplug size={15} />
}

function Dashboard({ client }: { readonly client: LensApiClient }) {
  const snapshot = useStore(connectionStore, (state) => state.snapshot)
  const phase = useStore(connectionStore, (state) => state.phase)
  const sequence = useStore(connectionStore, (state) => state.sequence)
  const stateRevision = useStore(connectionStore, (state) => state.stateRevision)
  const eventCount = useStore(connectionStore, (state) => state.events.length)
  const requestCount = useStore(connectionStore, (state) => state.requestLogs.length)
  const attention = useStore(connectionStore, (state) => state.attention)
  return (
    <div className="dashboard">
      <section className="status-ledger">
        <div><span>Connection</span><strong>{phaseLabel(phase)}</strong><i className={`signal signal--${phase}`} /></div>
        <div><span>State revision</span><strong>{stateRevision ?? '—'}</strong><Database size={18} /></div>
        <div><span>SSE sequence</span><strong>{sequence ?? '—'}</strong><Radio size={18} /></div>
        <div><span>Bounded buffers</span><strong>{eventCount} / {requestCount}</strong><Archive size={18} /></div>
      </section>
      <div className="dashboard-grid">
        <RouteSummary client={client} routeId="CORE-19" title="Runtime diagnostics" />
        <RouteSummary client={client} routeId="CORE-20" title="Runtime operations" />
        <RouteSummary client={client} routeId="CORE-21" title="Runtime storage" />
        <section className="summary-band">
          <header><h2>Attention</h2><CircleAlert size={16} /></header>
          {attention.length === 0 ? <div className="empty-state">No attention-required events in the bounded buffer.</div> : <JsonView value={attention} label="Attention events" />}
        </section>
      </div>
      <section className="snapshot-band">
        <header><h2>Committed Snapshot</h2><span>{snapshot?.generated_at === undefined ? 'Not loaded' : new Date(snapshot.generated_at).toLocaleString()}</span></header>
        <JsonView value={snapshot ?? { status: 'waiting for synchronized Snapshot' }} label="Snapshot JSON" />
      </section>
    </div>
  )
}

function ResourcePage({ client, area, title }: { readonly client: LensApiClient; readonly area: RouteArea; readonly title: string }) {
  return (
    <section className="resource-page">
      <header className="page-intro">
        <div><h2>{title}</h2><p>{areaDescription(area)}</p></div>
        <span>{ROUTES.filter((route) => route.area === area).length} Routes</span>
      </header>
      <RouteWorkbench client={client} area={area} />
    </section>
  )
}

function RouteCatalog({ onOpen }: { readonly onOpen: (area: RouteArea) => void }) {
  const [search, setSearch] = useState('')
  const [method, setMethod] = useState('ALL')
  const visible = useMemo(() => ROUTES.filter((route) => {
    const needle = search.trim().toLowerCase()
    return (method === 'ALL' || route.method === method)
      && (needle.length === 0 || `${route.id} ${route.title} ${route.path} ${route.description}`.toLowerCase().includes(needle))
  }), [method, search])
  return (
    <section className="catalog-page">
      <header className="page-intro">
        <div><h2>Route Catalog</h2><p>All explicit Lens routes are registered here; derived HEAD routes are intentionally excluded.</p></div>
        <span>{ROUTES.length} / {CONTRACT_METADATA.explicit_route_count}</span>
      </header>
      <div className="filter-bar">
        <label><span>Search</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="ID, path or description" /></label>
        <label><span>Method</span><select value={method} onChange={(event) => setMethod(event.target.value)}><option>ALL</option><option>GET</option><option>POST</option><option>PUT</option><option>PATCH</option><option>DELETE</option></select></label>
      </div>
      <div className="route-table-wrap">
        <table className="route-table">
          <thead><tr><th>ID</th><th>Method</th><th>Path</th><th>Area</th><th>Contract</th><th /></tr></thead>
          <tbody>
            {visible.map((route) => (
              <tr key={route.id}>
                <td><code>{route.id}</code></td>
                <td><span className={`method method--${route.method.toLowerCase()}`}>{route.method}</span></td>
                <td><code>{route.path}</code><small>{route.title}</small></td>
                <td>{route.area}</td>
                <td>{route.idempotentMutation ? 'idempotent mutation' : route.response}</td>
                <td><button className="icon-button" type="button" title={`Open ${route.area}`} aria-label={`Open ${route.area}`} onClick={() => onOpen(route.area)}><ChevronRight size={16} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function EventStream() {
  const events = useStore(connectionStore, (state) => state.events)
  const [selected, setSelected] = useState(0)
  const current = events[selected]
  return (
    <section>
      <header className="page-intro">
        <div><h2>Event Stream</h2><p>SSE is a bounded notification buffer, not canonical state or a replay log.</p></div>
        <span>{events.length} / 200</span>
      </header>
      <div className="log-split">
        <div className="log-list">
          {events.length === 0 && <div className="empty-state">No SSE events received.</div>}
          {events.map((event, index) => (
            <button key={`${event.subscription_id}:${event.sequence}`} type="button" className={index === selected ? 'log-row is-active' : 'log-row'} onClick={() => setSelected(index)}>
              <span className={`event-kind event-kind--${event.kind.replace('.', '-')}`}>{event.kind}</span>
              <strong>{event.kind === 'runtime.notice' ? event.code : event.kind === 'attention.required' ? event.code : `revision ${event.state_revision}`}</strong>
              <code>#{event.sequence}</code>
              <time>{new Date(event.occurred_at).toLocaleTimeString()}</time>
            </button>
          ))}
        </div>
        <JsonView value={current} label="Event detail" />
      </div>
    </section>
  )
}

function RequestLog() {
  const logs = useStore(connectionStore, (state) => state.requestLogs)
  const clear = useStore(connectionStore, (state) => state.clearLogs)
  const [selected, setSelected] = useState(0)
  const current = logs[selected]
  return (
    <section>
      <header className="page-intro">
        <div><h2>Request Log</h2><p>Client-side request timing, response JSON and normalized errors. Identity headers and Config content are not recorded.</p></div>
        <div className="header-actions"><span>{logs.length} / 100</span><button className="button" type="button" disabled={logs.length === 0} onClick={clear}><Trash2 size={15} /> Clear</button></div>
      </header>
      <div className="log-split">
        <div className="log-list">
          {logs.length === 0 && <div className="empty-state">No requests recorded.</div>}
          {logs.map((log, index) => (
            <button key={log.id} type="button" className={index === selected ? 'log-row is-active' : 'log-row'} onClick={() => setSelected(index)}>
              <span className={`method method--${log.method.toLowerCase()}`}>{log.method}</span>
              <strong>{log.routeId}</strong>
              <span className={`request-state request-state--${log.state}`}>{log.status ?? log.state}</span>
              <time>{log.durationMs === null ? '—' : `${log.durationMs.toFixed(1)} ms`}</time>
            </button>
          ))}
        </div>
        <div className="request-inspector">
          {current === undefined ? <div className="empty-state">Select a request.</div> : (
            <>
              <div className="request-inspector__meta"><code>{current.method} {current.path}</code><span>{current.startedAt}</span></div>
              <JsonView value={current.request} label="Request" />
              {current.error !== null && <JsonView value={current.error} label="Error" />}
              {current.response !== null && <JsonView value={current.response} label="Response" />}
            </>
          )}
        </div>
      </div>
    </section>
  )
}

function phaseLabel(phase: string): string {
  return ({
    disconnected: 'Disconnected', health: 'Health check', ready: 'Ready check', subscribing: 'Subscribing',
    snapshot: 'Snapshot', synced: 'Synchronized', resyncing: 'Resynchronizing', 'pair-gate': 'PairGate', error: 'Error'
  } as Record<string, string>)[phase] ?? phase
}

function compact(value: string, maximum: number): string {
  if (value.length <= maximum) return value
  return `${value.slice(0, maximum - 7)}…${value.slice(-6)}`
}

function areaDescription(area: RouteArea): string {
  const descriptions: Record<RouteArea, string> = {
    runtime: 'Health, Snapshot, SSE and bounded runtime diagnostics.',
    task: 'Create, inspect, archive, restore and purge Task containers.',
    agent: 'Inspect Agents, control Runs and operate Subagent relationships.',
    message: 'Inspect committed and pending Messages, send or broadcast copied content.',
    history: 'Run, Step, ModelAttempt, Partition, timeline, output and Goal reads.',
    context: 'Inspect and edit Context, overrides, TurnGroups, projections, compaction and forks.',
    config: 'Validate and CAS-replace JSONC configuration using safe structured options.',
    capability: 'Search catalog definitions and operate Agent assignments or loaded sets.',
    call: 'Inspect, create, approve, reject or cancel capability Calls.',
    result: 'Inspect normalized Results, batch relationships and include a Result in Context.',
    artifact: 'Download Artifact bytes through GET or a single byte range.'
  }
  return descriptions[area]
}
