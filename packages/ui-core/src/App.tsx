import type { LensApiClient } from '@lens/api-client'
import { connectionStore, type SyncController } from '@lens/domain'
import { ActionIcon, AppShell, Burger, Button, TextInput, Tooltip, UnstyledButton } from '@mantine/core'
import { useQueryClient } from '@tanstack/react-query'
import { FolderOpen, MessageSquarePlus, Search, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useReducer, useState, type CSSProperties } from 'react'
import { useStore } from 'zustand'
import { ConnectionBanner, SidebarFooter } from './AppChrome.js'
import {
  appNavigationReducer,
  initialAppNavigation,
  isControlCenterView,
  isSettingsView,
  type AppView
} from './app-navigation.js'
import { usePreferences } from './local-preferences.js'
import { setPreferences } from './local-preferences.js'
import { ResizeHandle, useResizableSize } from './ResizableSplit.js'
import { SessionComposer } from './SessionComposer.js'
import { SessionOverview } from './SessionOverview.js'
import { TaskTree } from './TaskTree.js'
import { useProjectList, useProjectWorkspaces } from './project-list.js'
import { FacetThemeProvider } from './theme.js'

type ProjectModalMode = 'files' | 'workspace-create'
interface ProjectModalState {
  readonly mode: ProjectModalMode
  readonly projectId: string
  readonly projectName: string
}

const loadControlCenter = () => import('./ControlCenterContent.js')
const LazyControlCenter = lazy(() => loadControlCenter().then((module) => ({ default: module.ControlCenterContent })))
const loadProjectTools = () => import('./ProjectModal.js')
const LazyProjectCreateModal = lazy(() => loadProjectTools().then((module) => ({ default: module.ProjectCreateModal })))
const LazyProjectModal = lazy(() => loadProjectTools().then((module) => ({ default: module.ProjectModal })))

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
  const [search, setSearch] = useState('')
  const [projectModalState, setProjectModalState] = useState<ProjectModalState | null>(null)
  const [projectCreateOpen, setProjectCreateOpen] = useState(false)
  const queryClient = useQueryClient()
  const preferences = usePreferences()
  const sidebarResize = useResizableSize({ direction: 'horizontal', initialSize: 288, minSize: 240, maxSize: 384, storageKey: 'app-sidebar' })
  const [navigation, dispatch] = useReducer(
    appNavigationReducer,
    preferences.activeProjectId,
    initialAppNavigation
  )
  const {
    selectedProjectId,
    selectedWorkspaceId,
    selectedTaskId,
    selectedSessionId,
    selectedAgentId,
    sessionTab,
    view
  } = navigation

  const projectsQuery = useProjectList(client)
  const projects = projectsQuery.data?.data.items ?? []
  const selectedProject = projects.find((project) => project.project_id === selectedProjectId) ?? null
  const activeProjectId = selectedProject?.project_id ?? null
  const projectName = selectedProject?.name ?? null
  const workspacesQuery = useProjectWorkspaces(client, activeProjectId)
  const workspaces = workspacesQuery.data?.data.items ?? []

  const navigate = (nextView: AppView): void => {
    dispatch({ type: 'navigate', view: nextView })
    setSidebarOpen(false)
    if (isControlCenterView(nextView)) void loadControlCenter()
  }

  const activateProject = (projectId: string, resetNavigation: boolean): void => {
    if (projectId === selectedProjectId && client.projectId === projectId) return
    const previousScope = client.scopeKey
    client.setProjectId(projectId)
    void queryClient.cancelQueries({ queryKey: ['lens', previousScope] }).finally(() => {
      queryClient.removeQueries({ queryKey: ['lens', previousScope] })
    })
    setPreferences({ activeProjectId: projectId })
    dispatch({ type: 'project', projectId, resetNavigation })
    if (resetNavigation) setSidebarOpen(false)
    sync.reconnect()
  }

  const activateWorkspace = (workspaceId: string): void => {
    if (activeProjectId === null) return
    dispatch({ type: 'workspace', workspaceId })
    setPreferences({
      activeWorkspaceByProject: {
        ...preferences.activeWorkspaceByProject,
        [activeProjectId]: workspaceId
      }
    })
  }

  const selectWorkspace = (projectId: string, workspaceId: string): void => {
    const switchingProject = projectId !== selectedProjectId || client.projectId !== projectId
    if (switchingProject) {
      const previousScope = client.scopeKey
      client.setProjectId(projectId)
      void queryClient.cancelQueries({ queryKey: ['lens', previousScope] }).finally(() => {
        queryClient.removeQueries({ queryKey: ['lens', previousScope] })
      })
      setPreferences({ activeProjectId: projectId })
      dispatch({ type: 'project', projectId, resetNavigation: true })
      setSidebarOpen(false)
      sync.reconnect()
    }
    dispatch({ type: 'workspace', workspaceId })
    setPreferences({
      activeWorkspaceByProject: {
        ...preferences.activeWorkspaceByProject,
        [projectId]: workspaceId
      }
    })
  }

  const openProject = (workspaceToOpen: string | null = selectedWorkspaceId): void => {
    if (activeProjectId === null || projectName === null) return
    if (workspaceToOpen !== null) activateWorkspace(workspaceToOpen)
    setProjectModalState({ mode: 'files', projectId: activeProjectId, projectName })
    setSidebarOpen(false)
  }

  const manageProjectWorkspaces = (projectId: string): void => {
    const target = projects.find((project) => project.project_id === projectId)
    if (target === undefined) return
    setProjectModalState({ mode: 'workspace-create', projectId, projectName: target.name })
    activateProject(projectId, false)
    setSidebarOpen(false)
  }

  const openTask = (projectId: string, taskId: string, sessionId: string | null = null): void => {
    activateProject(projectId, false)
    dispatch({ type: 'task', taskId, sessionId })
    setSidebarOpen(false)
  }

  const phase = useStore(connectionStore, (state) => state.phase)

  useEffect(() => {
    sync.start()
    return () => sync.stop()
  }, [sync])

  useEffect(() => {
    const timer = globalThis.setTimeout(() => {
      void loadControlCenter().then((module) => module.prefetchControlCenterViews())
      void loadProjectTools()
    }, 1_000)
    return () => globalThis.clearTimeout(timer)
  }, [])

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
      dispatch({ type: 'workspace', workspaceId: null })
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
                dispatch({ type: 'new-task' })
                setSidebarOpen(false)
              }}
              type="button"
              variant={view === 'new' ? 'filled' : 'default'}
            >
              New Task
            </Button>
          </div>

          <div className="session-rail__search-row">
            <div className="session-rail__new-project">
              <Tooltip label="Create a Project and configure its default Workspace">
                <Button
                  disabled={phase !== 'synced'}
                  leftSection={<FolderOpen size={16} />}
                  onClick={() => setProjectCreateOpen(true)}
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
            onManageWorkspaces={manageProjectWorkspaces}
          />
        </div>

        <SidebarFooter
          client={client}
          isSettingsActive={isSettingsView(view)}
          onOpenDiagnostics={() => navigate('dashboard')}
          onOpenSettings={() => navigate('general')}
        />
        <ResizeHandle className="sidebar__resize-handle" direction="horizontal" label="Resize navigation" {...sidebarResize} />
      </AppShell.Navbar>

      <AppShell.Main className="session-main">
        <ConnectionBanner sync={sync} />
        <div className="session-main__view" key={mainViewKey}>
          {isControlCenterView(view) && (
            <Suspense fallback={<div className="session-landing"><p>Loading...</p></div>}>
              <LazyControlCenter
                activeView={view}
                client={client}
                defaultTaskId={selectedTaskId ?? ''}
                onBack={() => navigate(selectedTaskId === null ? 'new' : 'task')}
                onNavigate={navigate}
                onOpenTask={(projectId, taskId) => openTask(projectId, taskId)}
                onWorkspaceSelected={activateWorkspace}
                workspaceId={selectedWorkspaceId}
                workspaces={workspaces}
              />
            </Suspense>
          )}
          {view === 'new' && (
            <SessionComposer
              client={client}
              projectId={activeProjectId}
              workspaceId={selectedWorkspaceId}
              onSessionSelected={openTask}
              onTaskSelected={openTask}
              onOpenModelSettings={() => navigate('models')}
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
              onSelectAgent={(agentId) => dispatch({ type: 'agent', agentId })}
              onSwitchTask={openTask}
              onChangeTab={(tab) => dispatch({ type: 'tab', tab })}
              onOpenProject={openProject}
              onOpenModelSettings={() => navigate('models')}
            />
          )}
        </div>
      </AppShell.Main>

      <Suspense fallback={null}>
        {projectCreateOpen && (
          <LazyProjectCreateModal
            client={client}
            onClose={() => setProjectCreateOpen(false)}
            onCreated={(project) => activateProject(project.project_id, true)}
          />
        )}
        {projectModalState !== null && (
          <LazyProjectModal
            client={client}
            {...(projectModalState.mode === 'workspace-create' ? { initialTab: 'workspaces' as const } : {})}
            key={`${projectModalState.projectId}:${projectModalState.mode}`}
            onClose={() => setProjectModalState(null)}
            projectId={projectModalState.projectId}
            projectName={projectModalState.projectName}
            startWorkspaceCreate={projectModalState.mode === 'workspace-create'}
            workspaceId={projectModalState.projectId === activeProjectId ? selectedWorkspaceId : null}
            onWorkspaceSelected={activateWorkspace}
          />
        )}
      </Suspense>
    </AppShell>
  )
}
