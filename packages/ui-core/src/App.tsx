import { ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import { connectionStore, queryKeys, type SyncController } from '@lens/domain'
import type { SessionDetail, TaskDetail } from '@lens/contracts-types'
import { useQuery } from '@tanstack/react-query'
import {
  Activity,
  Cable,
  ChevronRight,
  CircleAlert,
  Braces,
  BookOpen,
  FolderTree,
  Gauge,
  History,
  Inbox,
  LayoutDashboard,
  ListChecks,
  Menu,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Unplug,
  X
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useStore } from 'zustand'
import { ChatView } from './ChatView.js'
import { OperationsApi } from './OperationsApi.js'
import { OperationsCalls } from './OperationsCalls.js'
import { OperationsContext } from './OperationsContext.js'
import { OperationsDashboard } from './OperationsDashboard.js'
import { OperationsHistory } from './OperationsHistory.js'
import { OperationsResults } from './OperationsResults.js'
import { OperationsRuntime } from './OperationsRuntime.js'
import { OperationsTasks } from './OperationsTasks.js'
import { resolveAppearance, getPreferences, subscribePreferences, usePreferences } from './local-preferences.js'
import { SessionComposer } from './SessionComposer.js'
import { useSessionAgents } from './session-agents.js'
import { SessionTabBar, SessionTabContent, type SessionTab } from './SessionSidePanel.js'
import { SettingsModal, type SettingsTab } from './SettingsModal.js'
import { TaskTree } from './TaskTree.js'
import { WorkspaceModal } from './WorkspaceModal.js'
import { useWorkspaceList } from './workspace-list.js'

type AppView =
  | 'new' | 'dashboard' | 'task' | 'tasks' | 'calls' | 'history' | 'context'
  | 'results' | 'runtime' | 'api'

const NAV_ITEMS: ReadonlyArray<{ readonly icon: typeof Activity; readonly id: AppView; readonly label: string }> = [
  { icon: LayoutDashboard, id: 'dashboard', label: 'Dashboard' },
  { icon: ListChecks, id: 'tasks', label: 'Tasks' },
  { icon: Activity, id: 'calls', label: 'Calls' },
  { icon: History, id: 'history', label: 'History' },
  { icon: Braces, id: 'context', label: 'Context' },
  { icon: Inbox, id: 'results', label: 'Results' },
  { icon: Gauge, id: 'runtime', label: 'Runtime' },
  { icon: BookOpen, id: 'api', label: 'APIs' }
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
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab>('general')
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null)
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null)
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null)
  const [sessionTab, setSessionTab] = useState<SessionTab>('chat')
  const [view, setView] = useState<AppView>('new')
  const [search, setSearch] = useState('')
  const [workspaceOpen, setWorkspaceOpen] = useState(false)
  const [controlCenterOpen, setControlCenterOpen] = useState(false)

  const workspacesQuery = useWorkspaceList(client)
  const workspaces = workspacesQuery.data?.data.items ?? []
  const selectedWorkspace = workspaces.find((workspace) => workspace.workspace_id === selectedWorkspaceId) ?? workspaces[0] ?? null
  const defaultWorkspaceId = selectedWorkspace?.workspace_id ?? null
  const workspaceName = selectedWorkspace?.name ?? null

  const openSettingsTab = (tabToOpen: SettingsTab): void => {
    setSettingsInitialTab(tabToOpen)
    setSettingsOpen(true)
  }

  const navigate = (nextView: AppView): void => {
    setView(nextView)
    setControlCenterOpen(false)
    setSidebarOpen(false)
  }

  const openTask = (workspaceId: string, taskId: string, sessionId: string | null = null): void => {
    setSelectedWorkspaceId(workspaceId)
    setSelectedTaskId(taskId)
    setSelectedSessionId(sessionId)
    setSelectedAgentId(null)
    setSessionTab('chat')
    navigate('task')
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

        <div className="session-rail">
          <div className="sidebar-nav sidebar-nav--primary">
            <button
              className={view === 'new' ? 'new-session-button is-active' : 'new-session-button'}
              onClick={() => {
                setSelectedTaskId(null)
                setSelectedSessionId(null)
                setSelectedAgentId(null)
                navigate('new')
              }}
              type="button"
            >
              <MessageSquarePlus size={16} /> New Task
            </button>
          </div>

          <SidebarWorkspaceInfo onOpenWorkspace={() => {
            setWorkspaceOpen(true)
            setSidebarOpen(false)
          }} />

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
          <TaskTree
            client={client}
            search={search}
            selectedSessionId={selectedSessionId}
            selectedWorkspaceId={selectedWorkspaceId}
            selectedTaskId={selectedTaskId}
            onSelect={openTask}
          />
        </div>

        <SidebarFooter
          client={client}
          controlCenterOpen={controlCenterOpen}
          onOpenControlCenter={() => setControlCenterOpen((current) => !current)}
          onOpenSettings={() => setSettingsOpen(true)}
        />
        {controlCenterOpen && <ControlCenterMenu activeView={view} onNavigate={navigate} />}
      </aside>

      <main className="session-main">
        <ConnectionBanner resetIdentity={resetIdentity} sync={sync} />
        {view !== 'new' && view !== 'task' && <ControlCenterHeader onBack={() => navigate(selectedTaskId === null ? 'new' : 'task')} />}
        {view === 'new' && (
          <SessionComposer
            client={client}
            workspaceId={defaultWorkspaceId}
            workspaceName={workspaceName}
            onSessionSelected={openTask}
            onTaskSelected={openTask}
            onOpenSettingsTab={openSettingsTab}
            onOpenWorkspace={() => setWorkspaceOpen(true)}
          />
        )}
        {view === 'task' && selectedTaskId !== null && (
          <SessionOverview
            client={client}
            workspaceName={workspaceName}
            taskId={selectedTaskId}
            sessionId={selectedSessionId}
            selectedAgentId={selectedAgentId}
            sessionTab={sessionTab}
            onSelectAgent={setSelectedAgentId}
            onSwitchTask={(workspaceId, taskId) => openTask(workspaceId, taskId)}
            onChangeTab={setSessionTab}
            onOpenSettingsTab={openSettingsTab}
            onOpenWorkspace={() => setWorkspaceOpen(true)}
          />
        )}
        {view === 'tasks' && <OperationsTasks client={client} defaultTaskId={selectedTaskId ?? ''} />}
        {view === 'dashboard' && <OperationsDashboard client={client} onOpenTasks={(workspaceId, taskId) => openTask(workspaceId, taskId)} />}
        {view === 'calls' && <OperationsCalls client={client} />}
        {view === 'history' && <OperationsHistory client={client} />}
        {view === 'context' && <OperationsContext client={client} />}
        {view === 'results' && <OperationsResults client={client} />}
        {view === 'runtime' && <OperationsRuntime client={client} />}
        {view === 'api' && <OperationsApi client={client} />}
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

function SessionOverview({
  client,
  workspaceName,
  taskId,
  sessionId,
  selectedAgentId,
  sessionTab,
  onSelectAgent,
  onSwitchTask,
  onChangeTab,
  onOpenSettingsTab,
  onOpenWorkspace
}: {
  readonly client: LensApiClient
  readonly workspaceName: string | null
  readonly taskId: string
  readonly sessionId: string | null
  readonly selectedAgentId: string | null
  readonly sessionTab: SessionTab
  readonly onSelectAgent: (agentId: string | null) => void
  readonly onSwitchTask: (workspaceId: string, taskId: string) => void
  readonly onChangeTab: (tab: SessionTab) => void
  readonly onOpenSettingsTab: (tab: SettingsTab) => void
  readonly onOpenWorkspace: () => void
}) {
  const phase = useStore(connectionStore, (state) => state.phase)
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
  const sessionQuery = useQuery({
    queryKey: queryKeys.route(client.identity.clientId, 'SES-03', { session_id: sessionId ?? '' }, {}),
    queryFn: async ({ signal }) => {
      if (sessionId === null) throw new Error('No Session is selected.')
      const route = ROUTE_BY_ID.get('SES-03')
      if (route === undefined) throw new Error('Missing SES-03 Route Catalog entry.')
      return client.request<SessionDetail>({ route, path: { session_id: sessionId }, signal })
    },
    enabled: phase === 'synced' && sessionId !== null,
    meta: sessionId === null ? {} : { readRoute: `/api/v1/sessions/${sessionId}` }
  })
  const agentsQuery = useSessionAgents(client, sessionId)

  if (phase !== 'synced') return <div className="session-landing"><p>Waiting for a synchronized connection.</p></div>
  if (sessionId === null) {
    if (taskQuery.isPending) return <div className="session-landing"><p>Loading task...</p></div>
    if (taskQuery.error || taskQuery.data === undefined) return <div className="session-landing"><p>Could not load this task.</p></div>
    return (
      <section className="task-empty-view">
        <div className="session-breadcrumb" aria-label="Current location">
          <span>{workspaceName ?? 'Workspace'}</span><ChevronRight size={13} /><strong>{taskQuery.data.data.task.title}</strong>
        </div>
        <div className="task-empty-view__icon"><ListChecks size={20} /></div>
        <h1>{taskQuery.data.data.task.title}</h1>
        <p>Choose a Session from the navigation tree or use New Task to start a fresh conversation.</p>
        <button className="button button--quiet" onClick={onOpenWorkspace} type="button"><FolderTree size={14} /> Browse workspace files</button>
      </section>
    )
  }
  if (sessionQuery.isPending || agentsQuery.isPending) return <div className="session-landing"><p>Loading Session...</p></div>
  if (sessionQuery.error || sessionQuery.data === undefined) return <div className="session-landing"><p>Could not load this Session.</p></div>

  const detail = sessionQuery.data.data
  const taskTitle = taskQuery.data?.data.task.title ?? 'Task'
  const agents = agentsQuery.data?.data.items ?? [detail.root_agent]
  const rootAgent = detail.root_agent
  const requestedAgent = selectedAgentId === null ? null : agents.find((agent) => agent.agent_id === selectedAgentId) ?? null
  const activeAgent = requestedAgent ?? rootAgent
  const activeAgentId = activeAgent?.agent_id ?? null

  return (
    <section className="session-overview">
      <header className="session-overview__header">
        <div>
          <div className="session-breadcrumb" aria-label="Current location">
            <span>{workspaceName ?? 'Workspace'}</span>
            <ChevronRight size={13} />
            <span>{taskTitle}</span>
            <ChevronRight size={13} />
            <strong>{detail.session.title}</strong>
          </div>
          <div className="session-overview__title-row">
            <div>
              <h1>{detail.session.title}</h1>
              <p className="session-overview__subtitle">
                {activeAgent.name} · {activeAgent.is_subagent ? 'Subagent' : 'Root Agent'}
                <code title={detail.session.session_id}>{compact(detail.session.session_id, 22)}</code>
              </p>
            </div>
            <span className={`task-state task-state--${detail.session.status}`}>{detail.session.status}</span>
          </div>
        </div>
        <div className="session-overview__actions">
          <div className="session-overview__facts">
            <span>{agents.length} Agent{agents.length === 1 ? '' : 's'}</span>
            <span>{detail.session.active_run_count} active Run{detail.session.active_run_count === 1 ? '' : 's'}</span>
          </div>
          <button className="button button--quiet" onClick={onOpenWorkspace} type="button" title="Open workspace files">
            <FolderTree size={14} /> Files
          </button>
        </div>
      </header>
      <SessionTabBar activeTab={sessionTab} onChange={onChangeTab} />
      <div
        aria-labelledby={`session-tab-${sessionTab}`}
        className="session-overview__body"
        id="session-tabpanel"
        role="tabpanel"
      >
        <div className="session-overview__main">
          {sessionTab === 'chat' && activeAgentId !== null && (
            <ChatView
              key={activeAgentId}
              client={client}
              agentId={activeAgentId}
              agents={agents}
              onSwitchAgent={onSelectAgent}
              onSwitchSession={onSwitchTask}
              onOpenSettingsTab={onOpenSettingsTab}
              showRuntimeDetails={false}
            />
          )}
          {sessionTab !== 'chat' && <SessionTabContent client={client} tab={sessionTab} sessionId={sessionId} activeAgentId={activeAgentId} />}
        </div>
      </div>
    </section>
  )
}

function SidebarFooter({
  client,
  controlCenterOpen,
  onOpenControlCenter,
  onOpenSettings
}: {
  readonly client: LensApiClient
  readonly controlCenterOpen: boolean
  readonly onOpenControlCenter: () => void
  readonly onOpenSettings: () => void
}) {
  const phase = useStore(connectionStore, (state) => state.phase)
  return (
    <div className="sidebar-status">
      <div><Cable size={15} /><span>{phaseLabel(phase)}</span></div>
      <code title={client.identity.clientId}>{compact(client.identity.clientId, 24)}</code>
      <button
        aria-expanded={controlCenterOpen}
        type="button"
        className="sidebar-status__settings"
        onClick={onOpenControlCenter}
      >
        <LayoutDashboard size={16} /> Control center
      </button>
      <button type="button" className="sidebar-status__settings" onClick={onOpenSettings}>
        <Settings2 size={16} /> Settings
      </button>
    </div>
  )
}

function ControlCenterMenu({
  activeView,
  onNavigate
}: {
  readonly activeView: AppView
  readonly onNavigate: (view: AppView) => void
}) {
  return (
    <div className="control-center-menu" role="menu" aria-label="Control center">
      <div className="control-center-menu__heading">
        <SlidersHorizontal size={14} />
        <span>Control center</span>
      </div>
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon
        return (
          <button
            className={activeView === item.id ? 'control-center-menu__item is-active' : 'control-center-menu__item'}
            key={item.id}
            onClick={() => onNavigate(item.id)}
            role="menuitem"
            type="button"
          >
            <Icon size={14} />
            <span>{item.label}</span>
          </button>
        )
      })}
    </div>
  )
}

function ControlCenterHeader({ onBack }: { readonly onBack: () => void }) {
  return (
    <header className="control-center-header">
      <button className="button button--quiet" onClick={onBack} type="button">
        <ChevronRight size={14} className="control-center-header__back" /> Back to session
      </button>
      <span>Control center</span>
    </header>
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
