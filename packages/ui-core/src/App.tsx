import { ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import { connectionStore, queryKeys, type SyncController } from '@lens/domain'
import type { TaskDetail } from '@lens/contracts-types'
import { useQuery } from '@tanstack/react-query'
import {
  Activity,
  Cable,
  CircleAlert,
  FolderTree,
  Menu,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Unplug,
  X
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useStore } from 'zustand'
import { ChatView } from './ChatView.js'
import { resolveAppearance, getPreferences, subscribePreferences, usePreferences } from './local-preferences.js'
import { SessionComposer } from './SessionComposer.js'
import { findRootAgent, useTaskAgents } from './session-agents.js'
import { SessionSidePanel } from './SessionSidePanel.js'
import { SettingsModal, type SettingsTab } from './SettingsModal.js'
import { useTaskList } from './task-list.js'
import { WorkspaceModal } from './WorkspaceModal.js'

export function App({
  client,
  sync,
  resetIdentity
}: {
  readonly client: LensApiClient
  readonly sync: SyncController
  readonly resetIdentity: () => void
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab>('general')
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [workspaceOpen, setWorkspaceOpen] = useState(false)

  const openSettingsTab = (tabToOpen: SettingsTab): void => {
    setSettingsInitialTab(tabToOpen)
    setSettingsOpen(true)
  }

  useEffect(() => {
    sync.start()
    return () => sync.stop()
  }, [sync])

  useEffect(() => {
    const apply = (): void => {
      document.documentElement.setAttribute('data-appearance', resolveAppearance(getPreferences().appearance))
    }
    apply()
    const unsubscribePreferences = subscribePreferences(apply)
    const media = window.matchMedia('(prefers-color-scheme: light)')
    media.addEventListener('change', apply)
    return () => {
      unsubscribePreferences()
      media.removeEventListener('change', apply)
    }
  }, [])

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
            <span>Preview</span>
          </div>
          <button className="icon-button sidebar-close" type="button" aria-label="Close navigation" title="Close navigation" onClick={() => setSidebarOpen(false)}>
            <X size={17} />
          </button>
        </header>

        <SidebarWorkspaceInfo onOpenWorkspace={() => setWorkspaceOpen(true)} />

        <div className="session-rail">
          <button
            type="button"
            className="new-session-button"
            onClick={() => {
              setSelectedTaskId(null)
              setSidebarOpen(false)
            }}
          >
            <MessageSquarePlus size={16} /> New Task
          </button>

          <div className="session-rail__label">
            <span>Tasks</span>
            <Search size={14} />
          </div>
          <input
            className="session-search"
            type="search"
            placeholder="Search tasks"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <SessionList
            client={client}
            search={search}
            selectedTaskId={selectedTaskId}
            onSelect={(taskId) => {
              setSelectedTaskId(taskId)
              setSidebarOpen(false)
            }}
          />
        </div>

        <SidebarFooter client={client} onOpenSettings={() => setSettingsOpen(true)} />
      </aside>

      <main className="session-main">
        <ConnectionBanner resetIdentity={resetIdentity} sync={sync} />
        {selectedTaskId === null
          ? (
            <SessionComposer
              client={client}
              onSessionSelected={(taskId) => setSelectedTaskId(taskId)}
              onOpenSettingsTab={openSettingsTab}
              onOpenWorkspace={() => setWorkspaceOpen(true)}
            />
          )
          : (
            <SessionOverview
              client={client}
              taskId={selectedTaskId}
              onSwitchSession={(taskId) => setSelectedTaskId(taskId)}
              onOpenSettingsTab={openSettingsTab}
            />
          )}
      </main>

      {settingsOpen && (
        <SettingsModal
          client={client}
          initialTab={settingsInitialTab}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {workspaceOpen && (
        <WorkspaceModal client={client} onClose={() => setWorkspaceOpen(false)} />
      )}
    </div>
  )
}

function SessionList({
  client,
  search,
  selectedTaskId,
  onSelect
}: {
  readonly client: LensApiClient
  readonly search: string
  readonly selectedTaskId: string | null
  readonly onSelect: (taskId: string) => void
}) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const query = useTaskList(client)

  const items = query.data?.data.items ?? []
  const needle = search.trim().toLowerCase()
  const visible = needle.length === 0 ? items : items.filter((task) => task.title.toLowerCase().includes(needle))

  if (phase !== 'synced') {
    return <div className="session-list__empty">Waiting for a synchronized connection.</div>
  }
  if (query.isPending) {
    return <div className="session-list__empty">Loading tasks…</div>
  }
  if (query.error) {
    return <div className="session-list__empty">Could not load tasks.</div>
  }
  if (visible.length === 0) {
    return <div className="session-list__empty">{items.length === 0 ? 'No tasks yet' : 'No tasks match your search'}</div>
  }
  return (
    <ul className="session-list">
      {visible.map((task) => (
        <li key={task.task_id}>
          <button
            type="button"
            className={task.task_id === selectedTaskId ? 'session-list__item is-active' : 'session-list__item'}
            onClick={() => onSelect(task.task_id)}
          >
            <span className="session-list__title">{task.title}</span>
            <code>{compact(task.task_id, 18)}</code>
          </button>
        </li>
      ))}
    </ul>
  )
}

function SessionOverview({
  client,
  taskId,
  onSwitchSession,
  onOpenSettingsTab
}: {
  readonly client: LensApiClient
  readonly taskId: string
  readonly onSwitchSession: (taskId: string) => void
  readonly onOpenSettingsTab: (tab: SettingsTab) => void
}) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null)
  const taskQuery = useQuery({
    queryKey: queryKeys.route(client.identity.clientId, 'TASK-03', { task_id: taskId }, {}),
    queryFn: async ({ signal }) => {
      const route = ROUTE_BY_ID.get('TASK-03')
      if (route === undefined) throw new Error('Missing TASK-03 Route Catalog entry.')
      return client.request<TaskDetail>({ route, path: { task_id: taskId }, signal })
    },
    enabled: phase === 'synced',
    meta: { readRoute: `/api/v1/tasks/${taskId}` }
  })
  const agentsQuery = useTaskAgents(client, taskId)

  useEffect(() => {
    setSelectedAgentId(null)
  }, [taskId])

  if (phase !== 'synced') return <div className="session-landing"><p>Waiting for a synchronized connection.</p></div>
  if (taskQuery.isPending || agentsQuery.isPending) return <div className="session-landing"><p>Loading task…</p></div>
  if (taskQuery.error || taskQuery.data === undefined) return <div className="session-landing"><p>Could not load this task.</p></div>

  const detail = taskQuery.data.data
  const agents = agentsQuery.data?.data.items ?? []
  const rootAgent = findRootAgent(agents)
  const activeAgentId = selectedAgentId ?? rootAgent?.agent_id ?? null

  return (
    <section className="session-overview">
      <header>
        <div>
          <h2>{detail.task.title}</h2>
          <code>{detail.task.task_id}</code>
        </div>
      </header>
      <div className="session-overview__body">
        <div className="session-overview__main">
          {activeAgentId === null
            ? <p className="session-overview__notice">This task does not have a Root Agent yet.</p>
            : (
              <ChatView
                key={activeAgentId}
                client={client}
                agentId={activeAgentId}
                agents={agents}
                onSwitchAgent={setSelectedAgentId}
                onSwitchSession={onSwitchSession}
                onOpenSettingsTab={onOpenSettingsTab}
              />
            )}
        </div>
        <SessionSidePanel client={client} taskId={taskId} activeAgentId={activeAgentId} />
      </div>
    </section>
  )
}

function SidebarFooter({
  client,
  onOpenSettings
}: {
  readonly client: LensApiClient
  readonly onOpenSettings: () => void
}) {
  const phase = useStore(connectionStore, (state) => state.phase)
  return (
    <div className="sidebar-status">
      <div><Cable size={15} /><span>{phaseLabel(phase)}</span></div>
      <code title={client.identity.clientId}>{compact(client.identity.clientId, 24)}</code>
      <button type="button" className="sidebar-status__settings" onClick={onOpenSettings}>
        <Settings2 size={17} /> Settings
      </button>
    </div>
  )
}

/**
 * Current-workspace indicator (2026-08-22), pinned in the sidebar rather than only
 * inside `SessionComposer.tsx` — the workspace is a global concept independent of
 * which Task is currently open (there is exactly one fixed `workspaceRoot` per
 * running `lens-core` instance, see `WorkspaceModal.tsx`'s doc comment), so it
 * makes sense to always be visible, not just on the new-Task landing screen.
 * Reads the same `workspaceScopePath` preference the "Confirm" action in
 * `WorkspaceModal.tsx` writes; clicking this opens that same modal.
 */
function SidebarWorkspaceInfo({ onOpenWorkspace }: { readonly onOpenWorkspace: () => void }) {
  const { workspaceScopePath } = usePreferences()
  const label = workspaceScopePath.length === 0 ? 'Workspace root' : workspaceScopePath
  return (
    <button
      type="button"
      className="sidebar-workspace"
      onClick={onOpenWorkspace}
      title={workspaceScopePath.length === 0 ? 'Browse the workspace' : `Workspace folder: ${workspaceScopePath}`}
    >
      <FolderTree size={15} />
      <span>{label}</span>
    </button>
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
        <button className="button" type="button" onClick={resetIdentity}><Unplug size={15} /> New identity</button>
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
      <button className="button" type="button" onClick={() => sync.reconnect()}><RefreshCw size={15} /> Reconnect</button>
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
