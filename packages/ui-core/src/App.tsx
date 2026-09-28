import { normalizeError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import { connectionStore, queryKeys, type SyncController } from '@lens/domain'
import type { ProjectSummary, SessionDetail, TaskDetail, WorkspaceSummary } from '@lens/contracts-types'
import { ActionIcon, Alert, AppShell, Badge, Burger, Button, Code, Group, Menu, TextInput, Tooltip, UnstyledButton } from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  Cable,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Code2,
  Braces,
  BookOpen,
  Cpu,
  FolderTree,
  Gauge,
  History,
  Inbox,
  Info,
  LayoutDashboard,
  ListChecks,
  MessageCircle,
  Plug,
  RefreshCw,
  ScrollText,
  Check,
  CirclePlus,
  FolderPlus,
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
import { setPreferences, usePreferences } from './local-preferences.js'
import { navigation, surfaceGroup, useNavigation, type Surface } from '@lens/domain'
import { SessionComposer } from './SessionComposer.js'
import { useSessionAgents } from './session-agents.js'
import { sessionStatusLabel, useTaskSessions } from './session-list.js'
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
import { ErrorBoundary } from './ErrorBoundary.js'
import { ErrorDetail } from './RouteRunner.js'
import { FacetThemeProvider } from './theme.js'

type NavItem = { readonly icon: typeof Activity; readonly id: Surface; readonly label: string }
type NavGroup = { readonly id: string; readonly label: string; readonly items: readonly NavItem[] }

/**
 * The Control Center opens on three sections and a way in to the rest. Seventeen entries under three
 * headings gave a reader arriving to change a model the same weight of choice as one auditing Call
 * history, and the three that answer everyday questions sat among fourteen that do not.
 *
 * Everything else keeps its heading inside Advanced rather than being flattened into one list: the
 * point is to fold the depth away, not to lose the grouping once it is unfolded.
 */
const PRIMARY_ITEMS: readonly NavItem[] = [
  { icon: SlidersHorizontal, id: 'settings-general', label: 'General' },
  { icon: Cpu, id: 'settings-models', label: 'Models' },
  { icon: Plug, id: 'settings-mcp', label: 'MCP' }
]

const ADVANCED_GROUPS: readonly NavGroup[] = [
  {
    id: 'runtime',
    label: 'Runtime',
    items: [
      { icon: LayoutDashboard, id: 'runtime-dashboard', label: 'Dashboard' },
      { icon: ListChecks, id: 'runtime-tasks', label: 'Tasks' },
      { icon: Users, id: 'runtime-agents', label: 'Agents' },
      { icon: Activity, id: 'runtime-calls', label: 'Calls' },
      { icon: History, id: 'runtime-history', label: 'History' },
      { icon: Braces, id: 'runtime-context', label: 'Context' },
      { icon: Inbox, id: 'runtime-results', label: 'Results' },
      { icon: Gauge, id: 'runtime-runtime', label: 'Runtime' }
    ]
  },
  {
    id: 'settings',
    label: 'Settings',
    items: [
      { icon: UserRound, id: 'settings-roles', label: 'Runtime Roles' },
      { icon: ShieldCheck, id: 'settings-policy', label: 'Policy' },
      { icon: Wrench, id: 'settings-tools', label: 'Tools' },
      { icon: Code2, id: 'settings-lsp', label: 'LSP' }
    ]
  },
  {
    id: 'diagnostics',
    label: 'Diagnostics',
    items: [
      { icon: BookOpen, id: 'diagnostics-api', label: 'APIs' },
      { icon: ScrollText, id: 'diagnostics-logs', label: 'Logs' }
    ]
  }
]

/** Every Surface behind Advanced, so a view inside it can reveal its own section. */
const ADVANCED_SURFACES: ReadonlySet<Surface> = new Set(
  ADVANCED_GROUPS.flatMap((group) => group.items.map((item) => item.id))
)

/**
 * Where the Control Center opens when the reader was not already inside it. This was the Runtime
 * Dashboard, which now lives behind Advanced -- opening there would have unfolded Advanced every time
 * and left the four-entry nav unreachable in practice.
 */
const CONTROL_CENTER_HOME: Surface = 'settings-general'

function isControlCenterView(surface: Surface): boolean {
  return surfaceGroup(surface) !== 'workbench'
}

export function App({
  client,
  sync
}: {
  readonly client: LensApiClient
  readonly sync: SyncController
}) {
  // Outside the theme provider on purpose: if the theme layer is what failed, the boundary
  // still has to be able to render.
  return (
    <ErrorBoundary>
      <FacetThemeProvider>
        <AppContent client={client} sync={sync} />
      </FacetThemeProvider>
    </ErrorBoundary>
  )
}

function AppContent({
  client,
  sync
}: {
  readonly client: LensApiClient
  readonly sync: SyncController
}) {
  const queryClient = useQueryClient()
  const preferences = usePreferences()
  const sidebarResize = useResizableSize({ direction: 'horizontal', initialSize: 288, minSize: 240, maxSize: 384, storageKey: 'app-sidebar' })
  const view = useNavigation((state) => state.surface)
  const selectedProjectId = useNavigation((state) => state.projectId)
  const selectedWorkspaceId = useNavigation((state) => state.workspaceId)
  const selectedTaskId = useNavigation((state) => state.taskId)
  const selectedSessionId = useNavigation((state) => state.sessionId)
  const selectedAgentId = useNavigation((state) => state.agentId)
  const sessionTab = useNavigation((state) => state.tab)
  const search = useNavigation((state) => state.search)
  const projectOpen = useNavigation((state) => state.projectModalOpen)
  const sidebarOpen = useNavigation((state) => state.sidebarOpen)
  const setSidebarOpen = useNavigation((state) => state.setSidebarOpen)
  const setSearch = useNavigation((state) => state.setSearch)
  // Search is a toggle rather than a permanent field: the rail header holds a name and three
  // actions, so the input only occupies a row while it is in use.
  const [searchOpen, setSearchOpen] = useState(search.length > 0)
  const [archiveMode, setArchiveMode] = useState<'active' | 'archived' | 'all'>('active')
  const setSessionTab = useNavigation((state) => state.setTab)
  const setSelectedAgentId = useNavigation((state) => state.selectAgent)

  const projectsQuery = useProjectList(client)
  const projects = projectsQuery.data?.data.items ?? []
  const selectedProject = projects.find((project) => project.project_id === selectedProjectId) ?? null
  const activeProjectId = selectedProject?.project_id ?? null
  const projectName = selectedProject?.name ?? null
  const workspacesQuery = useProjectWorkspaces(client, activeProjectId)
  const workspaces = workspacesQuery.data?.data.items ?? []

  const navigate = (surface: Surface): void => navigation().go(surface)

  /**
   * Everything a Project switch implies outside the navigation store: point the client
   * at the new scope, drop the previous scope's cache, persist the preference and
   * resubscribe SSE. The store reports whether the Project actually changed, so this no
   * longer has to re-derive it from a possibly stale closure — which is what the two
   * previous near-duplicate switch functions disagreed about.
   */
  const applyProjectSwitch = (projectId: string): void => {
    const previousScope = client.scopeKey
    client.setProjectId(projectId)
    void queryClient.cancelQueries({ queryKey: ['lens', previousScope] }).finally(() => {
      queryClient.removeQueries({ queryKey: ['lens', previousScope] })
    })
    setPreferences({ activeProjectId: projectId })
    sync.reconnect()
  }

  const activateProject = (projectId: string, resetNavigation: boolean): void => {
    if (projectId === selectedProjectId && client.projectId === projectId) return
    const changed = navigation().selectProject(projectId, { resetSurface: resetNavigation })
    if (changed || client.projectId !== projectId) applyProjectSwitch(projectId)
  }

  const rememberWorkspace = (projectId: string, workspaceId: string): void => {
    setPreferences({
      activeWorkspaceByProject: { ...preferences.activeWorkspaceByProject, [projectId]: workspaceId }
    })
  }

  const activateWorkspace = (workspaceId: string): void => {
    if (activeProjectId === null) return
    navigation().selectWorkspace(activeProjectId, workspaceId)
    rememberWorkspace(activeProjectId, workspaceId)
  }

  const selectWorkspace = (projectId: string, workspaceId: string): void => {
    if (navigation().selectWorkspace(projectId, workspaceId)) applyProjectSwitch(projectId)
    rememberWorkspace(projectId, workspaceId)
  }

  const openProject = (workspaceToOpen: string | null = selectedWorkspaceId): void => {
    if (workspaceToOpen !== null) activateWorkspace(workspaceToOpen)
    navigation().setProjectModalOpen(true)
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
    if (navigation().openTask(projectId, taskId, sessionId)) applyProjectSwitch(projectId)
  }

  useEffect(() => {
    sync.start()
    return () => sync.stop()
  }, [sync])

  useEffect(() => {
    if (projects.length === 0) return
    // A scope the server does not know 404s every Project-scoped request, including the SSE
    // subscription, so the connection retries forever and the workbench never renders. That
    // happens whenever a stored or previously adopted Project no longer exists: a rebuilt
    // database, a deleted Project, or an id read from a response field the server did not send.
    // Recover by dropping the scope so the selection below can adopt a Project that does exist,
    // rather than leaving the client wedged against a phantom.
    if (client.projectId !== null && !projects.some((project) => project.project_id === client.projectId)) {
      client.setProjectId(null)
      sync.reconnect()
      return
    }
    const desired = projects.find((project) => project.project_id === selectedProjectId)
      ?? projects.find((project) => project.project_id === preferences.activeProjectId)
      ?? projects[0]
    if (desired === undefined) return
    if (selectedProjectId !== desired.project_id || client.projectId !== desired.project_id) {
      activateProject(desired.project_id, false)
    }
  }, [client, preferences.activeProjectId, projects, selectedProjectId, sync])

  useEffect(() => {
    if (activeProjectId === null || workspaces.length === 0) {
      if (selectedWorkspaceId !== null) navigation().hydrate({ workspaceId: null })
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
              justify="center"
              leftSection={<CirclePlus size={16} />}
              onClick={() => navigation().startNewTask()}
              radius="md"
              type="button"
              variant={view === 'new' ? 'filled' : 'default'}
            >
              New Task
            </Button>
          </div>

          <div className="rail-heading">
            <p className="rail-heading__label">Projects</p>
            <div className="rail-heading__actions">
              <Tooltip label={searchOpen ? 'Hide search' : 'Search projects'}>
                <ActionIcon
                  aria-label={searchOpen ? 'Hide project search' : 'Search projects'}
                  aria-pressed={searchOpen}
                  onClick={() => {
                    setSearchOpen((current) => !current)
                    if (searchOpen) setSearch('')
                  }}
                  size="sm"
                  variant="subtle"
                >
                  <Search size={15} />
                </ActionIcon>
              </Tooltip>
              <Menu position="bottom-end" withinPortal>
                <Menu.Target>
                  <Tooltip label="Project list options">
                    <ActionIcon aria-label="Project list options" size="sm" variant="subtle">
                      <SlidersHorizontal size={15} />
                    </ActionIcon>
                  </Tooltip>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Label>Show</Menu.Label>
                  {/* `PRJ-01` serves all three, so each option is a real Server-side filter. */}
                  {(['active', 'all', 'archived'] as const).map((mode) => (
                    <Menu.Item
                      key={mode}
                      leftSection={archiveMode === mode ? <Check size={13} /> : <span className="rail-heading__tick" />}
                      onClick={() => setArchiveMode(mode)}
                    >
                      {mode === 'active' ? 'Active projects' : mode === 'all' ? 'Active and archived' : 'Archived only'}
                    </Menu.Item>
                  ))}
                </Menu.Dropdown>
              </Menu>
              <Tooltip label="Choose a folder in the server's native file manager and create a Project from it">
                <ActionIcon
                  aria-label="New Project"
                  disabled={phase !== 'synced'}
                  loading={createProjectFromFolder.isPending}
                  onClick={() => createProjectFromFolder.mutate()}
                  size="sm"
                  variant="subtle"
                >
                  <FolderPlus size={15} />
                </ActionIcon>
              </Tooltip>
            </div>
          </div>
          {searchOpen && (
            <TextInput
              aria-label="Search project"
              autoFocus
              className="session-rail__search-input"
              leftSection={<Search size={14} />}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Escape') return
                event.preventDefault()
                setSearch('')
                setSearchOpen(false)
              }}
              placeholder="Search project"
              type="search"
              value={search}
            />
          )}
          {createProjectFromFolder.error !== null && (
            <ErrorDetail error={normalizeError(createProjectFromFolder.error)} />
          )}
          <TaskTree
            archiveMode={archiveMode}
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
          onOpenControlCenter={() => navigate(isControlCenterView(view) ? view : CONTROL_CENTER_HOME)}
        />
        <ResizeHandle className="sidebar__resize-handle" direction="horizontal" label="Resize navigation" {...sidebarResize} />
      </AppShell.Navbar>

      <AppShell.Main className="session-main">
        <ConnectionBanner client={client} sync={sync} />
        {/* No `key` here on purpose. It used to be a composite of project/view/task/session,
            which remounted the whole main pane on every navigation and discarded scroll
            position, chat position and in-progress local state. Views that must reset on
            identity change carry their own `key` instead — see ChatView below. */}
        <div className="session-main__view">
          {isControlCenterView(view) && (
            <ControlCenterShell
              activeView={view}
              onBack={() => navigate(selectedTaskId === null ? 'new' : 'task')}
              onNavigate={navigate}
            >
              {view === 'runtime-tasks' && <OperationsTasks client={client} defaultTaskId={selectedTaskId ?? ''} />}
              {view === 'runtime-agents' && <OperationsAgents client={client} defaultTaskId={selectedTaskId ?? ''} />}
              {view === 'runtime-dashboard' && <OperationsDashboard client={client} onOpenTasks={(projectId, taskId) => openTask(projectId, taskId)} />}
              {view === 'runtime-calls' && (
                <OperationsCalls
                  client={client}
                  onWorkspaceSelected={activateWorkspace}
                  workspaceId={selectedWorkspaceId}
                  workspaces={workspaces}
                />
              )}
              {view === 'runtime-history' && <OperationsHistory client={client} />}
              {view === 'runtime-context' && <OperationsContext client={client} />}
              {view === 'runtime-results' && <OperationsResults client={client} />}
              {view === 'runtime-runtime' && <OperationsRuntime client={client} />}
              {view === 'diagnostics-api' && <OperationsApi client={client} />}
              {view === 'settings-general' && <SettingsPage><SettingsGeneral /></SettingsPage>}
              {view === 'settings-models' && <SettingsPage><SettingsModels client={client} /></SettingsPage>}
              {view === 'settings-roles' && <SettingsPage><SettingsAgents client={client} /></SettingsPage>}
              {view === 'settings-policy' && <SettingsPage><SettingsPolicy client={client} /></SettingsPage>}
              {view === 'settings-tools' && <SettingsPage><SettingsTools client={client} /></SettingsPage>}
              {view === 'settings-mcp' && <SettingsPage><SettingsIntegrations client={client} section="mcp" /></SettingsPage>}
              {view === 'settings-lsp' && <SettingsPage><SettingsIntegrations client={client} section="lsp" /></SettingsPage>}
              {view === 'diagnostics-logs' && <SettingsPage><LogsTabs /></SettingsPage>}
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
              workspaces={workspaces}
              onSelectAgent={setSelectedAgentId}
              onSwitchTask={(projectId, taskId) => openTask(projectId, taskId)}
              onSelectSession={(sessionId) => {
                if (selectedProjectId !== null) openTask(selectedProjectId, selectedTaskId, sessionId)
              }}
              onChangeTab={setSessionTab}
              onOpenProject={openProject}
            />
          )}
        </div>
      </AppShell.Main>

      {projectOpen && (
        <ProjectModal
          client={client}
          onClose={() => navigation().setProjectModalOpen(false)}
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
  workspaces,
  onSelectAgent,
  onSwitchTask,
  onSelectSession,
  onChangeTab,
  onOpenProject
}: {
  readonly client: LensApiClient
  readonly projectName: string | null
  readonly taskId: string
  readonly sessionId: string | null
  readonly selectedAgentId: string | null
  readonly sessionTab: SessionTab
  readonly workspaces: readonly WorkspaceSummary[]
  readonly onSelectAgent: (agentId: string | null) => void
  readonly onSwitchTask: (projectId: string, taskId: string) => void
  readonly onSelectSession: (sessionId: string) => void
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
  // Only the no-Session view lists a Task's Sessions. Once one is open the rail already shows the
  // set, so this stays unfetched rather than paying for a page nothing renders.
  const taskSessionsQuery = useTaskSessions(client, sessionId === null ? taskId : null)
  const preferences = usePreferences()

  if (phase !== 'synced') return <div className="session-landing"><p>Waiting for a synchronized connection.</p></div>
  if (sessionId === null) {
    if (taskQuery.isPending) return <div className="session-landing"><p>Loading task...</p></div>
    if (taskQuery.error || taskQuery.data === undefined) return <div className="session-landing"><p>Could not load this task.</p></div>
    const task = taskQuery.data.data.task
    const sessions = taskSessionsQuery.data?.data.items ?? []
    // A Task's files are the files of the Workspace that Task runs in -- not whichever Workspace the
    // Project row happens to have active, which is what this opened before and is a different folder
    // whenever the Task was started somewhere other than the default. `TaskSummary.workspace_ids`
    // arrives with the Task, so resolving it costs no request. A Task with no Agent yet has no
    // Workspace of its own; that case falls through to the Project's active one.
    const taskWorkspace = workspaces.find((workspace) => task.workspace_ids.includes(workspace.workspace_id))
    return (
      <section className="task-empty-view">
        <div className="session-breadcrumb" aria-label="Current location">
          <span>{projectName ?? 'Project'}</span><ChevronRight size={13} /><strong>{task.title}</strong>
        </div>
        <div className="task-empty-view__icon"><ListChecks size={20} /></div>
        <h1>{task.title}</h1>
        <p>
          {sessions.length === 0
            ? 'This Task has no Session yet.'
            : sessions.length === 1
              ? 'This Task holds one Session.'
              : `This Task holds ${sessions.length} Sessions.`}
        </p>
        <div className="task-empty-view__sessions">
          {taskSessionsQuery.isPending && <p className="task-empty-view__note">Loading Sessions...</p>}
          {taskSessionsQuery.error !== null && <ErrorDetail error={normalizeError(taskSessionsQuery.error)} />}
          {!taskSessionsQuery.isPending && taskSessionsQuery.error === null && sessions.length === 0 && (
            <p className="task-empty-view__note">Use + on this Task in the navigation rail to start one.</p>
          )}
          {sessions.map((session, index) => (
            <UnstyledButton
              className="task-empty-view__session"
              key={session.session_id}
              onClick={() => onSelectSession(session.session_id)}
            >
              <MessageCircle size={14} />
              <span className="task-empty-view__session-copy">
                <strong>{session.title.trim().length > 0 ? session.title : `Session ${index + 1}`}</strong>
                <small>{sessionStatusLabel(session.status)}</small>
              </span>
              {/* The dot and the chevron share one trailing cell. Given a column each, a Session with
                  no active Run rendered three children into four columns and left the chevron beside
                  the title instead of at the edge. */}
              <span className="task-empty-view__session-end">
                {session.active_run_count > 0 && <span className="task-empty-view__session-live" aria-label="Active run" />}
                <ChevronRight size={14} />
              </span>
            </UnstyledButton>
          ))}
        </div>
        <Tooltip
          label={taskWorkspace === undefined
            ? 'Browse this Project\u2019s active Workspace'
            : `Browse ${taskWorkspace.name}: ${taskWorkspace.paths.join(', ')}`}
          multiline
        >
          <Button
            leftSection={<FolderTree size={14} />}
            onClick={() => onOpenProject(taskWorkspace?.workspace_id)}
            variant="subtle"
          >
            Project files
          </Button>
        </Tooltip>
      </section>
    )
  }
  if (sessionQuery.isPending || agentsQuery.isPending) return <div className="session-landing"><p>Loading Session...</p></div>
  if (sessionQuery.error || sessionQuery.data === undefined) return <div className="session-landing"><p>Could not load this Session.</p></div>

  const detail = sessionQuery.data.data
  const detailsVisible = preferences.sessionDetailsVisible
  const taskTitle = taskQuery.data?.data.task.title ?? 'Task'
  const agents = agentsQuery.data?.data.items ?? [detail.root_agent]
  const rootAgent = detail.root_agent
  const requestedAgent = selectedAgentId === null ? null : agents.find((agent) => agent.agent_id === selectedAgentId) ?? null
  const activeAgent = requestedAgent ?? rootAgent
  const activeAgentId = activeAgent?.agent_id ?? null
  const agentWorkspace = activeAgent.workspace_id === null
    ? workspaces.find((workspace) => workspace.is_default) ?? null
    : workspaces.find((workspace) => workspace.workspace_id === activeAgent.workspace_id) ?? null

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
              {/* Identifiers and counts answer "which object am I looking at", which is a question
                  for diagnosis rather than for every glance at the conversation. */}
              {detailsVisible && (
                <p className="session-overview__subtitle" id="session-details">
                  {activeAgent.name} · {activeAgent.is_subagent ? 'Subagent' : 'Root Agent'}
                  <code title={detail.session.session_id}>{compact(detail.session.session_id, 22)}</code>
                </p>
              )}
            </div>
            <Badge color={detail.session.status === 'failed' ? 'red' : detail.session.status === 'running' ? 'green' : 'gray'} variant="light">
              {detail.session.status}
            </Badge>
            <Tooltip label={detailsVisible ? 'Hide session details' : 'Show session details'}>
              <ActionIcon
                aria-controls="session-details"
                aria-expanded={detailsVisible}
                aria-label={detailsVisible ? 'Hide session details' : 'Show session details'}
                className="session-overview__details-toggle"
                onClick={() => setPreferences({ sessionDetailsVisible: !detailsVisible })}
                size="sm"
                variant="subtle"
              >
                <Info size={15} />
              </ActionIcon>
            </Tooltip>
          </div>
        </div>
        {detailsVisible && (
          <div className="session-overview__facts">
            <span>{agents.length} Agent{agents.length === 1 ? '' : 's'}</span>
            <span>{detail.session.active_run_count} active Run{detail.session.active_run_count === 1 ? '' : 's'}</span>
            <span title={agentWorkspace?.paths.join('\n')}>Workspace: {agentWorkspace?.name ?? 'Unavailable'}</span>
          </div>
        )}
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
  readonly activeView: Surface
  readonly children: ReactNode
  readonly onBack: () => void
  readonly onNavigate: (surface: Surface) => void
}) {
  const preferences = usePreferences()
  // A view inside Advanced always shows its section, whatever the stored choice says. Otherwise a deep
  // link to Logs, or a Back that returns to where the reader was, renders a page whose own nav entry
  // is folded away and no entry looks current.
  const advancedOpen = preferences.advancedNavOpen || ADVANCED_SURFACES.has(activeView)
  return (
    <div className="control-center">
      <header className="control-center-header">
        <Button leftSection={<ChevronRight size={14} className="control-center-header__back" />} onClick={onBack} variant="subtle">Back to session</Button>
        <span>Control center</span>
      </header>
      <ResizableSplit className="control-center-body" initialSize={208} maxSize={288} minSize={168} storageKey="control-center-nav">
        <nav className="control-center-nav" aria-label="Control center sections">
          <div className="control-center-nav__group">
            {PRIMARY_ITEMS.map((item) => (
              <ControlCenterNavItem activeView={activeView} item={item} key={item.id} onNavigate={onNavigate} />
            ))}
          </div>
          <UnstyledButton
            aria-expanded={advancedOpen}
            className="control-center-nav__item control-center-nav__advanced"
            onClick={() => setPreferences({ advancedNavOpen: !preferences.advancedNavOpen })}
            type="button"
          >
            {advancedOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            <span>Advanced</span>
          </UnstyledButton>
          {advancedOpen && ADVANCED_GROUPS.map((group) => (
            <div className="control-center-nav__group" key={group.id} role="group" aria-label={group.label}>
              <div className="control-center-nav__group-label">{group.label}</div>
              {group.items.map((item) => (
                <ControlCenterNavItem activeView={activeView} item={item} key={item.id} onNavigate={onNavigate} />
              ))}
            </div>
          ))}
        </nav>
        <div className="control-center-content">{children}</div>
      </ResizableSplit>
    </div>
  )
}

function ControlCenterNavItem({
  activeView,
  item,
  onNavigate
}: {
  readonly activeView: Surface
  readonly item: NavItem
  readonly onNavigate: (surface: Surface) => void
}) {
  const Icon = item.icon
  return (
    <UnstyledButton
      aria-current={activeView === item.id ? 'page' : undefined}
      className={activeView === item.id ? 'control-center-nav__item is-active' : 'control-center-nav__item'}
      onClick={() => onNavigate(item.id)}
      type="button"
    >
      <Icon size={15} /><span>{item.label}</span>
    </UnstyledButton>
  )
}

function SettingsPage({ children }: { readonly children: ReactNode }) {
  return <div className="control-center-settings">{children}</div>
}

function ConnectionBanner({ client, sync }: { readonly client: LensApiClient; readonly sync: SyncController }) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const detail = useStore(connectionStore, (state) => state.detail)
  const retry = useStore(connectionStore, (state) => state.nextRetryAt)
  const lastError = useStore(connectionStore, (state) => state.lastError)
  if (phase === 'synced') return null
  if (phase === 'pair-gate') {
    // Both reasons for this gate -- not yet approved, and no credential -- are answered by the same command:
    // Core's pair entry approves the client and issues its credential in one step. So there is one screen, and
    // the wording only leans on whichever came back.
    const code = typeof lastError?.code === 'string' ? lastError.code : ''
    return <CredentialGate approvalPending={code === 'CLIENT_UNVERIFIED'} client={client} sync={sync} />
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

/**
 * Collects the Pair credential Core requires from `facet-core-api` 5 onward.
 *
 * The token is issued outside the browser -- somebody runs Core's pair command and reads it off the terminal --
 * so the command is shown with this browser's own client id already filled in. Guessing the id, or asking the user
 * to find it, is the step that makes this kind of gate feel impassable.
 *
 * Stored per client id and kept across reloads, so this is asked once rather than every time the page loads.
 */
function CredentialGate({ approvalPending, client, sync }: {
  readonly approvalPending: boolean
  readonly client: LensApiClient
  readonly sync: SyncController
}) {
  const [token, setToken] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const save = () => {
    try {
      client.setCredential(token)
      setProblem(null)
      setToken('')
      // Reconnect rather than wait: the gate is held open by a failed request, and the user has just supplied the
      // thing that was missing.
      sync.reconnect()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That credential was not accepted.')
    }
  }
  return (
    <Alert
      color="yellow"
      icon={<ShieldCheck size={20} />}
      title={approvalPending ? 'This browser needs approving' : 'Pair credential required'}
    >
      <p>
        {approvalPending
          ? 'Core has recorded this browser but will not accept it yet. Approving it also issues the credential it must send.'
          : 'Core asks every client for a credential on each request.'}
        {' '}Run this in Core&apos;s folder and paste what it prints:
      </p>
      {/* The form the installed package documents. Not `lens-core pair`: Core's only executable is `lens-core`
          itself and it takes no subcommands, so the pair entry is invoked by path. */}
      <Code block>{`node node_modules/@lensagent/core/dist/entry/pair.js --client ${client.identity.clientId}`}</Code>
      <Group align="flex-end" gap="xs" mt="sm" wrap="wrap">
        <TextInput
          aria-label="Pair credential"
          error={problem}
          onChange={(event) => setToken(event.currentTarget.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') save() }}
          placeholder="Paste the credential"
          style={{ flex: '1 1 20rem' }}
          value={token}
        />
        <Button disabled={token.trim() === ''} onClick={save}>Save and connect</Button>
        <Button leftSection={<RefreshCw size={15} />} onClick={() => sync.reconnect()} variant="light">Retry</Button>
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
