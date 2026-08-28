import { normalizeError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import { connectionStore, queryKeys, type SyncController } from '@lens/domain'
import type { ProjectSummary, SessionDetail, TaskDetail, WorkspaceSummary } from '@lens/contracts-types'
import { ActionIcon, Alert, AppShell, Badge, Burger, Button, Code, Group, TextInput, Tooltip, UnstyledButton } from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  Cable,
  ChevronRight,
  CircleAlert,
  Code2,
  Braces,
  BookOpen,
  Cpu,
  FolderOpen,
  FolderTree,
  Gauge,
  History,
  Inbox,
  LayoutDashboard,
  ListChecks,
  MessageSquarePlus,
  Plug,
  RefreshCw,
  ScrollText,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
  Users,
  Wrench,
  X
} from 'lucide-react'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { useStore } from 'zustand'
import { ChatView } from './ChatView.js'
import { OperationsApi } from './OperationsApi.js'
import { OperationsAgents } from './OperationsAgents.js'
import { OperationsCalls } from './OperationsCalls.js'
import { OperationsContext } from './OperationsContext.js'
import { OperationsDashboard } from './OperationsDashboard.js'
import { OperationsHistory } from './OperationsHistory.js'
import { OperationsResults } from './OperationsResults.js'
import { OperationsRuntime } from './OperationsRuntime.js'
import { OperationsTasks } from './OperationsTasks.js'
import { usePreferences } from './local-preferences.js'
import { setPreferences } from './local-preferences.js'
import { SessionComposer } from './SessionComposer.js'
import { useSessionAgents } from './session-agents.js'
import { SessionTabBar, SessionTabContent, type SessionTab } from './SessionSidePanel.js'
import { SettingsAgents } from './SettingsAgents.js'
import { SettingsGeneral } from './SettingsGeneral.js'
import { SettingsIntegrations } from './SettingsIntegrations.js'
import { SettingsModels } from './SettingsModels.js'
import { SettingsPolicy } from './SettingsPolicy.js'
import { SettingsTools } from './SettingsTools.js'
import { LogsTabs } from './LogsTabs.js'
import { ResizableSplit, ResizeHandle, useResizableSize } from './ResizableSplit.js'
import { TaskTree } from './TaskTree.js'
import { dedupeName, deriveFolderName } from './folder-naming.js'
import { ProjectModal } from './ProjectModal.js'
import { useProjectList, useProjectWorkspaces } from './project-list.js'
import { ErrorDetail } from './RouteRunner.js'
import { FacetThemeProvider } from './theme.js'

type AppView =
  | 'new' | 'dashboard' | 'task' | 'tasks' | 'calls' | 'history' | 'context'
  | 'agents' | 'results' | 'runtime' | 'api'
  | 'general' | 'models' | 'roles' | 'policy' | 'tools' | 'mcp' | 'lsp' | 'logs'

type NavItem = { readonly icon: typeof Activity; readonly id: AppView; readonly label: string }
type NavGroup = { readonly id: string; readonly label: string; readonly items: readonly NavItem[] }

const NAV_GROUPS: readonly NavGroup[] = [
  {
    id: 'runtime',
    label: 'Runtime',
    items: [
      { icon: LayoutDashboard, id: 'dashboard', label: 'Dashboard' },
      { icon: ListChecks, id: 'tasks', label: 'Tasks' },
      { icon: Users, id: 'agents', label: 'Agents' },
      { icon: Activity, id: 'calls', label: 'Calls' },
      { icon: History, id: 'history', label: 'History' },
      { icon: Braces, id: 'context', label: 'Context' },
      { icon: Inbox, id: 'results', label: 'Results' },
      { icon: Gauge, id: 'runtime', label: 'Runtime' }
    ]
  },
  {
    id: 'settings',
    label: 'Settings',
    items: [
      { icon: SlidersHorizontal, id: 'general', label: 'General' },
      { icon: Cpu, id: 'models', label: 'Models' },
      { icon: UserRound, id: 'roles', label: 'Runtime Roles' },
      { icon: ShieldCheck, id: 'policy', label: 'Policy' },
      { icon: Wrench, id: 'tools', label: 'Tools' },
      { icon: Plug, id: 'mcp', label: 'MCP' },
      { icon: Code2, id: 'lsp', label: 'LSP' }
    ]
  },
  {
    id: 'diagnostics',
    label: 'Diagnostics',
    items: [
      { icon: BookOpen, id: 'api', label: 'APIs' },
      { icon: ScrollText, id: 'logs', label: 'Logs' }
    ]
  }
]

function isControlCenterView(view: AppView): boolean {
  return view !== 'new' && view !== 'task'
}

export function App({
  client,
  sync
}: {
  readonly client: LensApiClient
  readonly sync: SyncController
}) {
  return (
    <FacetThemeProvider>
      <AppContent client={client} sync={sync} />
    </FacetThemeProvider>
  )
}

function AppContent({
  client,
  sync
}: {
  readonly client: LensApiClient
  readonly sync: SyncController
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const queryClient = useQueryClient()
  const preferences = usePreferences()
  const sidebarResize = useResizableSize({ direction: 'horizontal', initialSize: 288, minSize: 240, maxSize: 384, storageKey: 'app-sidebar' })
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(preferences.activeProjectId)
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null)
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null)
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null)
  const [sessionTab, setSessionTab] = useState<SessionTab>('chat')
  const [view, setView] = useState<AppView>('new')
  const [search, setSearch] = useState('')
  const [projectOpen, setProjectOpen] = useState(false)

  const projectsQuery = useProjectList(client)
  const projects = projectsQuery.data?.data.items ?? []
  const selectedProject = projects.find((project) => project.project_id === selectedProjectId) ?? null
  const activeProjectId = selectedProject?.project_id ?? null
  const projectName = selectedProject?.name ?? null
  const workspacesQuery = useProjectWorkspaces(client, activeProjectId)
  const workspaces = workspacesQuery.data?.data.items ?? []

  const navigate = (nextView: AppView): void => {
    setView(nextView)
    setSidebarOpen(false)
  }

  const activateProject = (projectId: string, resetNavigation: boolean): void => {
    if (projectId === selectedProjectId && client.projectId === projectId) return
    const previousScope = client.scopeKey
    client.setProjectId(projectId)
    void queryClient.cancelQueries({ queryKey: ['lens', previousScope] }).finally(() => {
      queryClient.removeQueries({ queryKey: ['lens', previousScope] })
    })
    setPreferences({ activeProjectId: projectId })
    setSelectedProjectId(projectId)
    setSelectedWorkspaceId(null)
    setSelectedTaskId(null)
    setSelectedSessionId(null)
    setSelectedAgentId(null)
    setSessionTab('chat')
    if (resetNavigation) navigate('new')
    sync.reconnect()
  }

  const activateWorkspace = (workspaceId: string): void => {
    if (activeProjectId === null) return
    setSelectedWorkspaceId(workspaceId)
    setPreferences({
      activeWorkspaceByProject: {
        ...preferences.activeWorkspaceByProject,
        [activeProjectId]: workspaceId
      }
    })
  }

  // Clicking a Workspace in the sidebar's Project tree (TaskTree). Folds
  // `activateProject`'s reset logic and the workspace selection into one
  // state update using the just-clicked `projectId` directly — calling
  // `activateProject` then `activateWorkspace` separately would read
  // `activeProjectId` from this render's (stale, pre-update) closure when
  // switching to a different Project, storing the choice under the wrong
  // Project's preference key. Only resets navigation/Task selection when
  // actually switching Projects; picking a different Workspace within the
  // already-active Project just changes the Workspace, nothing else.
  const selectWorkspace = (projectId: string, workspaceId: string): void => {
    const switchingProject = projectId !== selectedProjectId || client.projectId !== projectId
    if (switchingProject) {
      const previousScope = client.scopeKey
      client.setProjectId(projectId)
      void queryClient.cancelQueries({ queryKey: ['lens', previousScope] }).finally(() => {
        queryClient.removeQueries({ queryKey: ['lens', previousScope] })
      })
      setPreferences({ activeProjectId: projectId })
      setSelectedProjectId(projectId)
      setSelectedTaskId(null)
      setSelectedSessionId(null)
      setSelectedAgentId(null)
      setSessionTab('chat')
      navigate('new')
      sync.reconnect()
    }
    setSelectedWorkspaceId(workspaceId)
    setPreferences({
      activeWorkspaceByProject: {
        ...preferences.activeWorkspaceByProject,
        [projectId]: workspaceId
      }
    })
  }

  const openProject = (workspaceToOpen: string | null = selectedWorkspaceId): void => {
    if (workspaceToOpen !== null) activateWorkspace(workspaceToOpen)
    setProjectOpen(true)
    setSidebarOpen(false)
  }

  const phase = useStore(connectionStore, (state) => state.phase)

  // "New Project" fast path: shows the Executor host's native "choose a
  // folder" dialog (blocks for up to ~10 minutes — see PRJ-11 /
  // ChooseWorkspaceFolder), then creates a Project named after the chosen
  // folder with a single Workspace pointing at it. Cancelling the dialog is
  // a silent no-op (`chosen === null`), matching the native dialog's own
  // Cancel button — not an error. This is a shortcut alongside the existing,
  // full-control "New Project" modal (name + multiple folders +
  // create-missing), not a replacement for it.
  const createProjectFromFolder = useMutation({
    mutationFn: async (): Promise<ProjectSummary | null> => {
      const chosen = await client.request<{ readonly cancelled: boolean; readonly chosen_path: string; readonly platform: string }>({
        route: requireRoute('PRJ-11'),
        body: {},
        timeoutMs: 600000
      })
      if (chosen.data.cancelled) return null
      const created = await client.request<ProjectSummary>({
        route: requireRoute('PRJ-02'),
        body: {
          name: dedupeName(deriveFolderName(chosen.data.chosen_path), projects.map((project) => project.name)),
          workspace_paths: [chosen.data.chosen_path],
          create_if_missing: false
        }
      })
      return created.data
    },
    onSuccess: (project) => {
      if (project === null) return
      void queryClient.invalidateQueries()
      activateProject(project.project_id, true)
    }
  })

  const openTask = (projectId: string, taskId: string, sessionId: string | null = null): void => {
    activateProject(projectId, false)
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
    if (projects.length === 0) return
    const desired = projects.find((project) => project.project_id === selectedProjectId)
      ?? projects.find((project) => project.project_id === preferences.activeProjectId)
      ?? projects[0]
    if (desired === undefined) return
    if (selectedProjectId !== desired.project_id || client.projectId !== desired.project_id) {
      activateProject(desired.project_id, false)
    }
  }, [client, preferences.activeProjectId, projects, selectedProjectId])

  useEffect(() => {
    if (activeProjectId === null || workspaces.length === 0) {
      setSelectedWorkspaceId(null)
      return
    }
    if (selectedWorkspaceId !== null
      && workspaces.some((workspace) => workspace.workspace_id === selectedWorkspaceId)) return
    const preferred = preferences.activeWorkspaceByProject[activeProjectId]
    const next = workspaces.find((workspace) => workspace.workspace_id === preferred)
      ?? workspaces.find((workspace) => workspace.is_default)
      ?? workspaces[0]
    if (next !== undefined) activateWorkspace(next.workspace_id)
  }, [activeProjectId, preferences.activeWorkspaceByProject, selectedWorkspaceId, workspaces])

  const mainViewKey = `${selectedProjectId ?? ''}:${view}:${selectedTaskId ?? ''}:${selectedSessionId ?? ''}`

  return (
    <AppShell
      className="app-shell"
      layout="alt"
      mode="static"
      navbar={{ width: sidebarResize.size, breakpoint: '52rem', collapsed: { mobile: !sidebarOpen } }}
      padding={0}
      style={{
        '--facet-sidebar-width': `${sidebarResize.size}px`,
        '--facet-sidebar-min-width': `${sidebarResize.minSize}px`,
        '--facet-main-min-width': '28rem'
      } as CSSProperties}
    >
      <Tooltip label="Open navigation">
        <Burger className="facet-mobile-menu" aria-label="Open navigation" onClick={() => setSidebarOpen(true)} opened={sidebarOpen} />
      </Tooltip>
      {sidebarOpen && <UnstyledButton className="sidebar-scrim" type="button" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}
      <AppShell.Navbar className={sidebarOpen ? 'sidebar is-open' : 'sidebar'}>
        <header className="brand">
          <div className="brand__mark">LF</div>
          <div>
            <strong>Lens Facet</strong>
            <span>Preview</span>
          </div>
          <Tooltip label="Close navigation">
            <ActionIcon className="facet-sidebar-close" aria-label="Close navigation" onClick={() => setSidebarOpen(false)}>
              <X size={17} />
            </ActionIcon>
          </Tooltip>
        </header>

        <div className="session-rail">
          <div className="sidebar-nav sidebar-nav--primary">
            <Button
              fullWidth
              justify="flex-start"
              leftSection={<MessageSquarePlus size={16} />}
              onClick={() => {
                setSelectedTaskId(null)
                setSelectedSessionId(null)
                setSelectedAgentId(null)
                navigate('new')
              }}
              type="button"
              variant={view === 'new' ? 'filled' : 'default'}
            >
              New Task
            </Button>
          </div>

          <div className="session-rail__search-row">
            <div className="session-rail__new-project">
              <Tooltip label="Choose a folder in the server's native file manager and create a Project from it">
                <Button
                  disabled={phase !== 'synced'}
                  leftSection={<FolderOpen size={16} />}
                  loading={createProjectFromFolder.isPending}
                  onClick={() => createProjectFromFolder.mutate()}
                  type="button"
                  variant="default"
                >
                  New Project
                </Button>
              </Tooltip>
            </div>
            <TextInput
              aria-label="Search project"
              className="session-rail__search-input"
              leftSection={<Search size={14} />}
              type="search"
              placeholder="Search project"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          {createProjectFromFolder.error !== null && (
            <ErrorDetail error={normalizeError(createProjectFromFolder.error)} />
          )}
          <TaskTree
            client={client}
            search={search}
            selectedSessionId={selectedSessionId}
            selectedProjectId={selectedProjectId}
            selectedTaskId={selectedTaskId}
            selectedWorkspaceId={selectedWorkspaceId}
            onSelect={openTask}
            onSelectProject={(projectId) => activateProject(projectId, true)}
            onSelectWorkspace={selectWorkspace}
          />
        </div>

        <SidebarFooter
          client={client}
          isActive={isControlCenterView(view)}
          onOpenControlCenter={() => navigate(isControlCenterView(view) ? view : 'dashboard')}
        />
        <ResizeHandle className="sidebar__resize-handle" direction="horizontal" label="Resize navigation" {...sidebarResize} />
      </AppShell.Navbar>

      <AppShell.Main className="session-main">
        <ConnectionBanner sync={sync} />
        <div className="session-main__view" key={mainViewKey}>
          {isControlCenterView(view) && (
            <ControlCenterShell
              activeView={view}
              onBack={() => navigate(selectedTaskId === null ? 'new' : 'task')}
              onNavigate={navigate}
            >
              {view === 'tasks' && <OperationsTasks client={client} defaultTaskId={selectedTaskId ?? ''} />}
              {view === 'agents' && <OperationsAgents client={client} defaultTaskId={selectedTaskId ?? ''} />}
              {view === 'dashboard' && <OperationsDashboard client={client} onOpenTasks={(projectId, taskId) => openTask(projectId, taskId)} />}
              {view === 'calls' && (
                <OperationsCalls
                  client={client}
                  onWorkspaceSelected={activateWorkspace}
                  workspaceId={selectedWorkspaceId}
                  workspaces={workspaces}
                />
              )}
              {view === 'history' && <OperationsHistory client={client} />}
              {view === 'context' && <OperationsContext client={client} />}
              {view === 'results' && <OperationsResults client={client} />}
              {view === 'runtime' && <OperationsRuntime client={client} />}
              {view === 'api' && <OperationsApi client={client} />}
              {view === 'general' && <SettingsPage><SettingsGeneral /></SettingsPage>}
              {view === 'models' && <SettingsPage><SettingsModels client={client} /></SettingsPage>}
              {view === 'roles' && <SettingsPage><SettingsAgents client={client} /></SettingsPage>}
              {view === 'policy' && <SettingsPage><SettingsPolicy client={client} /></SettingsPage>}
              {view === 'tools' && <SettingsPage><SettingsTools client={client} /></SettingsPage>}
              {view === 'mcp' && <SettingsPage><SettingsIntegrations client={client} section="mcp" /></SettingsPage>}
              {view === 'lsp' && <SettingsPage><SettingsIntegrations client={client} section="lsp" /></SettingsPage>}
              {view === 'logs' && <SettingsPage><LogsTabs /></SettingsPage>}
            </ControlCenterShell>
          )}
          {view === 'new' && (
            <SessionComposer
              client={client}
              projectId={activeProjectId}
              workspaceId={selectedWorkspaceId}
              onSessionSelected={openTask}
              onTaskSelected={openTask}
            />
          )}
          {view === 'task' && selectedTaskId !== null && (
            <SessionOverview
              client={client}
              projectName={projectName}
              taskId={selectedTaskId}
              sessionId={selectedSessionId}
              selectedAgentId={selectedAgentId}
              sessionTab={sessionTab}
              activeWorkspaceId={selectedWorkspaceId}
              workspaces={workspaces}
              onSelectAgent={setSelectedAgentId}
              onSwitchTask={(projectId, taskId) => openTask(projectId, taskId)}
              onChangeTab={setSessionTab}
              onOpenProject={openProject}
            />
          )}
        </div>
      </AppShell.Main>

      {projectOpen && (
        <ProjectModal
          client={client}
          onClose={() => setProjectOpen(false)}
          projectId={activeProjectId}
          projectName={projectName}
          workspaceId={selectedWorkspaceId}
          onWorkspaceSelected={activateWorkspace}
        />
      )}
    </AppShell>
  )
}

function SessionOverview({
  client,
  projectName,
  taskId,
  sessionId,
  selectedAgentId,
  sessionTab,
  activeWorkspaceId,
  workspaces,
  onSelectAgent,
  onSwitchTask,
  onChangeTab,
  onOpenProject
}: {
  readonly client: LensApiClient
  readonly projectName: string | null
  readonly taskId: string
  readonly sessionId: string | null
  readonly selectedAgentId: string | null
  readonly sessionTab: SessionTab
  readonly activeWorkspaceId: string | null
  readonly workspaces: readonly WorkspaceSummary[]
  readonly onSelectAgent: (agentId: string | null) => void
  readonly onSwitchTask: (projectId: string, taskId: string) => void
  readonly onChangeTab: (tab: SessionTab) => void
  readonly onOpenProject: (workspaceId?: string | null) => void
}) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const taskQuery = useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'TASK-03', { task_id: taskId }, {}),
    queryFn: async ({ signal }) => {
      const route = ROUTE_BY_ID.get('TASK-03')
      if (route === undefined) throw new Error('Missing TASK-03 Route Catalog entry.')
      return client.request<TaskDetail>({ route, path: { task_id: taskId }, signal })
    },
    enabled: phase === 'synced',
    meta: { readRoute: `/api/v1/tasks/${taskId}` }
  })
  const sessionQuery = useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'SES-03', { session_id: sessionId ?? '' }, {}),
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
          <span>{projectName ?? 'Project'}</span><ChevronRight size={13} /><strong>{taskQuery.data.data.task.title}</strong>
        </div>
        <div className="task-empty-view__icon"><ListChecks size={20} /></div>
        <h1>{taskQuery.data.data.task.title}</h1>
        <p>No Session is selected.</p>
        <Button leftSection={<FolderTree size={14} />} onClick={() => onOpenProject()} variant="subtle">Project files</Button>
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
  const agentWorkspace = activeAgent.workspace_id === null
    ? workspaces.find((workspace) => workspace.is_default) ?? null
    : workspaces.find((workspace) => workspace.workspace_id === activeAgent.workspace_id) ?? null
  const opensActiveWorkspace = agentWorkspace?.workspace_id === activeWorkspaceId

  return (
    <section className="session-overview">
      <header className="session-overview__header">
        <div>
          <div className="session-breadcrumb" aria-label="Current location">
            <span>{projectName ?? 'Project'}</span>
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
            <Badge color={detail.session.status === 'failed' ? 'red' : detail.session.status === 'running' ? 'green' : 'gray'} variant="light">
              {detail.session.status}
            </Badge>
          </div>
        </div>
        <div className="session-overview__actions">
          <div className="session-overview__facts">
            <span>{agents.length} Agent{agents.length === 1 ? '' : 's'}</span>
            <span>{detail.session.active_run_count} active Run{detail.session.active_run_count === 1 ? '' : 's'}</span>
            <span title={agentWorkspace?.paths.join('\n')}>Workspace: {agentWorkspace?.name ?? 'Unavailable'}</span>
          </div>
          <Button
            leftSection={<FolderTree size={14} />}
            onClick={() => onOpenProject(agentWorkspace?.workspace_id ?? null)}
            title={opensActiveWorkspace ? 'Open Workspace files' : 'Use this Workspace for new work and open its files'}
            variant="subtle"
          >
            {opensActiveWorkspace ? 'Files' : 'Use & open files'}
          </Button>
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
  isActive,
  onOpenControlCenter
}: {
  readonly client: LensApiClient
  readonly isActive: boolean
  readonly onOpenControlCenter: () => void
}) {
  const phase = useStore(connectionStore, (state) => state.phase)
  return (
    <div className="sidebar-status">
      <div><Cable size={15} /><span>{phaseLabel(phase)}</span></div>
      <Code title={client.identity.clientId}>{compact(client.identity.clientId, 24)}</Code>
      <Button
        fullWidth
        justify="flex-start"
        leftSection={<LayoutDashboard size={16} />}
        onClick={onOpenControlCenter}
        variant={isActive ? 'filled' : 'subtle'}
      >
        Control center
      </Button>
    </div>
  )
}

/**
 * Control Center is a full page inside the main pane, not a sidebar overlay: a
 * "Back to session" header, then a resizable two-pane layout — section nav on the
 * left, the selected page's content on the right. This replaced an earlier design
 * where the section list opened as a popover on top of the sidebar's Task tree.
 */
function ControlCenterShell({
  activeView,
  children,
  onBack,
  onNavigate
}: {
  readonly activeView: AppView
  readonly children: ReactNode
  readonly onBack: () => void
  readonly onNavigate: (view: AppView) => void
}) {
  return (
    <div className="control-center">
      <header className="control-center-header">
        <Button leftSection={<ChevronRight size={14} className="control-center-header__back" />} onClick={onBack} variant="subtle">Back to session</Button>
        <span>Control center</span>
      </header>
      <ResizableSplit className="control-center-body" initialSize={208} maxSize={288} minSize={168} storageKey="control-center-nav">
        <nav className="control-center-nav" aria-label="Control center sections">
          {NAV_GROUPS.map((group) => (
            <div className="control-center-nav__group" key={group.id} role="group" aria-label={group.label}>
              <div className="control-center-nav__group-label">{group.label}</div>
              {group.items.map((item) => {
                const Icon = item.icon
                return (
                  <UnstyledButton
                    aria-current={activeView === item.id ? 'page' : undefined}
                    className={activeView === item.id ? 'control-center-nav__item is-active' : 'control-center-nav__item'}
                    key={item.id}
                    onClick={() => onNavigate(item.id)}
                    type="button"
                  >
                    <Icon size={15} /><span>{item.label}</span>
                  </UnstyledButton>
                )
              })}
            </div>
          ))}
        </nav>
        <div className="control-center-content">{children}</div>
      </ResizableSplit>
    </div>
  )
}

function SettingsPage({ children }: { readonly children: ReactNode }) {
  return <div className="control-center-settings">{children}</div>
}

function ConnectionBanner({ sync }: { readonly sync: SyncController }) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const detail = useStore(connectionStore, (state) => state.detail)
  const retry = useStore(connectionStore, (state) => state.nextRetryAt)
  if (phase === 'synced') return null
  if (phase === 'pair-gate') {
    return (
      <Alert color="yellow" icon={<ShieldCheck size={20} />} title="Device approval required">
        <Group align="flex-end" justify="space-between" wrap="wrap">
          <p>Set this browser&apos;s <Code>isVerified</Code> value in <Code>config/pair.json</Code>. Approval is detected automatically.</p>
          <Group gap="xs">
            <Button leftSection={<RefreshCw size={15} />} onClick={() => sync.reconnect()} variant="light">Retry</Button>
          </Group>
        </Group>
      </Alert>
    )
  }
  return (
    <Alert
      color={phase === 'error' ? 'red' : 'blue'}
      icon={phase === 'error' ? <CircleAlert size={20} /> : <Activity size={20} />}
      title={phaseLabel(phase)}
    >
      <Group align="flex-end" justify="space-between" wrap="wrap">
        <p>{detail}{retry === null ? '' : ` Next retry ${new Date(retry).toLocaleTimeString()}.`}</p>
        <Button leftSection={<RefreshCw size={15} />} onClick={() => sync.reconnect()} size="xs" variant="light">Reconnect</Button>
      </Group>
    </Alert>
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

function requireRoute(id: string) {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return route
}
