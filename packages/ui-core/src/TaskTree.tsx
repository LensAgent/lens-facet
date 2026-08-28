import type { Page, SessionDetail, SessionSummary, TaskSummary, ProjectSummary, WorkspaceSummary } from '@lens/contracts-types'
import { normalizeError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import { connectionStore, queryKeys } from '@lens/domain'
import { ActionIcon, Button, TextInput, Tooltip, UnstyledButton } from '@mantine/core'
import { ChevronDown, ChevronRight, Folder, FolderPlus, FolderTree, MessageCircle, Pencil, Rows3, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query'
import { useStore } from 'zustand'
import { deriveFolderName } from './folder-naming.js'
import { useTaskSessions } from './session-list.js'
import { useProjectList, useProjectTasks, useProjectWorkspaces } from './project-list.js'
import { ErrorDetail } from './RouteRunner.js'

export type TaskTreeSelection = (projectId: string, taskId: string, sessionId: string | null) => void

const SESSIONS_PAGE = { limit: 100, archive: 'active' as const }

/**
 * Resolves which Workspace each Task "belongs to", for grouping the sidebar
 * tree under Workspace rather than flat under Project. A Task has no
 * Workspace of its own (`TaskSummary` carries no `workspace_id`) — only its
 * Root Agent does (`AgentSummary.workspace_id`, embedded in
 * `SessionDetail.root_agent`) — so this takes each Task's first/root Session
 * and reads that Session's Root Agent's Workspace. This is a real, deliberate
 * two-layer fetch (sessions per Task, then session detail per first session)
 * using `useQueries` rather than a hook-per-task loop (which the Rules of
 * Hooks disallow) — acceptable cost for the small per-Project Task counts
 * this app is scoped for. A `null` result (no sessions yet, or the Root
 * Agent's `workspace_id` is itself `null`) is treated by the caller as "use
 * the Project's default Workspace", matching the backend's own default
 * resolution for an unset Agent Workspace.
 */
function useTaskWorkspaceMap(
  client: LensApiClient,
  taskIds: readonly string[]
): { readonly workspaceIdByTask: ReadonlyMap<string, string | null>; readonly isPending: boolean } {
  const phase = useStore(connectionStore, (state) => state.phase)
  const enabled = phase === 'synced'

  const sessionQueries = useQueries({
    queries: taskIds.map((taskId) => ({
      queryKey: queryKeys.route(client.scopeKey, 'SES-01', { task_id: taskId }, SESSIONS_PAGE),
      queryFn: async ({ signal }: { readonly signal: AbortSignal }) => client.request<Page<SessionSummary>>({
        route: requireRoute('SES-01'),
        path: { task_id: taskId },
        query: SESSIONS_PAGE,
        signal
      }),
      enabled,
      meta: { readRoute: `/api/v1/tasks/${taskId}/sessions` }
    }))
  })

  const firstSessionIdByTask = new Map<string, string>()
  taskIds.forEach((taskId, index) => {
    const sessionId = sessionQueries[index]?.data?.data.items[0]?.session_id
    if (sessionId !== undefined) firstSessionIdByTask.set(taskId, sessionId)
  })
  const sessionIds = [...new Set(firstSessionIdByTask.values())]

  const detailQueries = useQueries({
    queries: sessionIds.map((sessionId) => ({
      queryKey: queryKeys.route(client.scopeKey, 'SES-03', { session_id: sessionId }, {}),
      queryFn: async ({ signal }: { readonly signal: AbortSignal }) => client.request<SessionDetail>({
        route: requireRoute('SES-03'),
        path: { session_id: sessionId },
        signal
      }),
      enabled,
      meta: { readRoute: `/api/v1/sessions/${sessionId}` }
    }))
  })
  const workspaceIdBySession = new Map<string, string | null>()
  sessionIds.forEach((sessionId, index) => {
    workspaceIdBySession.set(sessionId, detailQueries[index]?.data?.data.root_agent.workspace_id ?? null)
  })

  const workspaceIdByTask = new Map<string, string | null>()
  taskIds.forEach((taskId) => {
    const sessionId = firstSessionIdByTask.get(taskId)
    workspaceIdByTask.set(taskId, sessionId === undefined ? null : workspaceIdBySession.get(sessionId) ?? null)
  })

  return {
    workspaceIdByTask,
    isPending: sessionQueries.some((q) => q.isPending) || detailQueries.some((q) => q.isPending)
  }
}

/** Project navigation only. Agent/Subagent relationships stay inside a Session tab. */
export function TaskTree({
  client,
  search,
  selectedProjectId,
  selectedTaskId,
  selectedSessionId,
  selectedWorkspaceId,
  onSelect,
  onSelectProject,
  onSelectWorkspace
}: {
  readonly client: LensApiClient
  readonly search: string
  readonly selectedProjectId: string | null
  readonly selectedTaskId: string | null
  readonly selectedSessionId: string | null
  readonly selectedWorkspaceId: string | null
  readonly onSelect: TaskTreeSelection
  readonly onSelectProject: (projectId: string) => void
  readonly onSelectWorkspace: (projectId: string, workspaceId: string) => void
}) {
  const query = useProjectList(client)
  const [expandedProjects, setExpandedProjects] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    if (selectedProjectId === null || expandedProjects.has(selectedProjectId)) return
    setExpandedProjects((current) => new Set(current).add(selectedProjectId))
  }, [expandedProjects, selectedProjectId])

  if (query.isPending) return <div className="task-tree__empty">Loading projects...</div>
  if (query.error !== null) return <div className="task-tree__empty">Could not load projects.</div>
  const projects = query.data?.data.items ?? []
  if (projects.length === 0) return <div className="task-tree__empty">No projects yet</div>

  return (
    <ul className="task-tree" aria-label="Project task session navigation">
      {projects.map((project) => (
        <ProjectTreeNode
          client={client}
          expanded={expandedProjects.has(project.project_id)}
          key={project.project_id}
          search={search}
          selectedSessionId={selectedSessionId}
          selectedTaskId={selectedTaskId}
          selectedProjectId={selectedProjectId}
          selectedWorkspaceId={selectedWorkspaceId}
          project={project}
          onSelect={onSelect}
          onSelectProject={onSelectProject}
          onSelectWorkspace={onSelectWorkspace}
          onToggle={() => setExpandedProjects((current) => toggle(current, project.project_id))}
        />
      ))}
    </ul>
  )
}

function ProjectTreeNode({
  client,
  expanded,
  search,
  selectedProjectId,
  selectedTaskId,
  selectedSessionId,
  selectedWorkspaceId,
  project,
  onSelect,
  onSelectProject,
  onSelectWorkspace,
  onToggle
}: {
  readonly client: LensApiClient
  readonly expanded: boolean
  readonly search: string
  readonly selectedProjectId: string | null
  readonly selectedTaskId: string | null
  readonly selectedSessionId: string | null
  readonly selectedWorkspaceId: string | null
  readonly project: ProjectSummary
  readonly onSelect: TaskTreeSelection
  readonly onSelectProject: (projectId: string) => void
  readonly onSelectWorkspace: (projectId: string, workspaceId: string) => void
  readonly onToggle: () => void
}) {
  const query = useProjectTasks(client, project.project_id)
  const workspacesQuery = useProjectWorkspaces(client, project.project_id)
  const workspaces = workspacesQuery.data?.data.items ?? []
  const needle = search.trim().toLowerCase()
  const allTasks = query.data?.data.items ?? []
  const matchingTasks = allTasks.filter((task) => needle.length === 0 || task.title.toLowerCase().includes(needle))
  const selected = project.project_id === selectedProjectId
  // SES-01/SES-03 (unlike PRJ-07's task list) have no `:project_id` in their
  // own path — the server resolves which Project's database to query purely
  // from the client's current `X-Lens-Project-Id`. That means this Task ->
  // Session -> Root Agent chain can only be fetched correctly for whichever
  // Project is currently active; for every other Project visible in this
  // same tree, it would 404 against the wrong database. Skip the fetch
  // entirely for a non-active Project rather than firing requests that can't
  // succeed — its Tasks fall back to the default-Workspace bucket below.
  const taskIds = selected ? allTasks.map((task) => task.task_id) : []
  const { workspaceIdByTask, isPending: workspaceMapPending } = useTaskWorkspaceMap(client, taskIds)
  const defaultWorkspace = workspaces.find((workspace) => workspace.is_default) ?? null
  const tasksByWorkspace = new Map<string, TaskSummary[]>()
  const unbucketedTasks: TaskSummary[] = []
  for (const task of matchingTasks) {
    // No sessions yet, or the Root Agent's workspace_id is itself null —
    // both mean "use the Project's default Workspace", matching the
    // backend's own default resolution for an unset Agent Workspace.
    const bucketId = workspaceIdByTask.get(task.task_id) ?? defaultWorkspace?.workspace_id ?? null
    if (bucketId === null) { unbucketedTasks.push(task); continue }
    const bucket = tasksByWorkspace.get(bucketId) ?? []
    bucket.push(task)
    tasksByWorkspace.set(bucketId, bucket)
  }
  const tasksLoading = query.isPending || workspaceMapPending
  const queryClient = useQueryClient()
  const [renaming, setRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState(project.name)
  const [confirmingArchive, setConfirmingArchive] = useState(false)
  const [confirmingDeleteWorkspaceId, setConfirmingDeleteWorkspaceId] = useState<string | null>(null)

  const rename = useMutation({
    mutationFn: async () => client.request<ProjectSummary>({
      route: requireRoute('PRJ-04'),
      path: { project_id: project.project_id },
      body: { name: renameValue.trim(), expected_revision: project.revision }
    }),
    onSuccess: () => {
      void queryClient.invalidateQueries()
      setRenaming(false)
    }
  })

  // Reuses the same native "choose a folder" dialog as the sidebar's "New
  // Project" button (PRJ-11), but adds the chosen folder as an additional
  // Workspace on this existing Project instead of creating a new Project.
  const addWorkspace = useMutation({
    mutationFn: async (): Promise<WorkspaceSummary | null> => {
      const chosen = await client.request<{ readonly cancelled: boolean; readonly chosen_path: string }>({
        route: requireRoute('PRJ-11'),
        body: {},
        timeoutMs: 600000
      })
      if (chosen.data.cancelled) return null
      const created = await client.request<WorkspaceSummary>({
        route: requireRoute('WSP-02'),
        path: { project_id: project.project_id },
        body: { name: deriveFolderName(chosen.data.chosen_path), paths: [chosen.data.chosen_path], is_default: false, create_if_missing: false }
      })
      return created.data
    },
    onSuccess: (workspace) => {
      if (workspace === null) return
      void queryClient.invalidateQueries()
    }
  })

  // No permanent-delete Route exists for Projects (only Workspaces and
  // Tasks) — Archive is the real backend operation, and requires this
  // Project's Tasks/Runs to already be terminal, same as Task Archive.
  const archive = useMutation({
    mutationFn: async () => client.request<ProjectSummary>({
      route: requireRoute('PRJ-05'),
      path: { project_id: project.project_id },
      body: { expected_revision: project.revision }
    }),
    onSuccess: () => {
      void queryClient.invalidateQueries()
      setConfirmingArchive(false)
    }
  })

  // Unlike Projects, Workspaces have a real permanent-delete Route — but the
  // backend rejects deleting the default Workspace or one still assigned to
  // an Agent, so a failed delete here surfaces that real error rather than
  // silently no-op'ing.
  const deleteWorkspace = useMutation({
    mutationFn: async (workspace: WorkspaceSummary) => client.request({
      route: requireRoute('WSP-05'),
      path: { project_id: project.project_id, workspace_id: workspace.workspace_id },
      query: { expected_revision: workspace.revision }
    }),
    onSuccess: () => {
      void queryClient.invalidateQueries()
      setConfirmingDeleteWorkspaceId(null)
    }
  })

  const startRename = (): void => {
    setRenameValue(project.name)
    setRenaming(true)
  }
  const cancelRename = (): void => {
    setRenaming(false)
    setRenameValue(project.name)
  }
  const submitRename = (): void => {
    if (renameValue.trim().length === 0 || renameValue.trim() === project.name) {
      cancelRename()
      return
    }
    rename.mutate()
  }

  return (
    <li className={selected ? 'task-tree__project is-active' : 'task-tree__project'}>
      <div className="task-tree__project-row">
        <Tooltip label={expanded ? 'Collapse project' : 'Expand project'}>
        <UnstyledButton
          aria-label={expanded ? `Collapse ${project.name}` : `Expand ${project.name}`}
          className="task-tree__disclosure"
          onClick={onToggle}
        >
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </UnstyledButton>
        </Tooltip>
        {renaming ? (
          <TextInput
            aria-label={`Rename ${project.name}`}
            autoFocus
            className="task-tree__project-rename"
            disabled={rename.isPending}
            onBlur={submitRename}
            onChange={(event) => setRenameValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); submitRename() }
              if (event.key === 'Escape') { event.preventDefault(); cancelRename() }
            }}
            size="xs"
            value={renameValue}
          />
        ) : (
          <UnstyledButton
            aria-current={selected ? 'page' : undefined}
            className="task-tree__project-button"
            onClick={() => {
              if (!selected) onSelectProject(project.project_id)
              if (!expanded) onToggle()
            }}
          >
            <Folder size={14} />
            <span className="task-tree__project-copy">
              <strong>{project.name}</strong>
            </span>
          </UnstyledButton>
        )}
        {!renaming && (
          <div className="task-tree__project-actions">
            <Tooltip label="Rename project">
              <ActionIcon aria-label={`Rename ${project.name}`} onClick={startRename} size="sm" variant="subtle">
                <Pencil size={13} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label="Add Workspace folder">
              <ActionIcon
                aria-label={`Add Workspace to ${project.name}`}
                loading={addWorkspace.isPending}
                onClick={() => addWorkspace.mutate()}
                size="sm"
                variant="subtle"
              >
                <FolderPlus size={13} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label="Archive project">
              <ActionIcon aria-label={`Archive ${project.name}`} onClick={() => setConfirmingArchive(true)} size="sm" variant="subtle">
                <Trash2 size={13} />
              </ActionIcon>
            </Tooltip>
          </div>
        )}
      </div>
      {confirmingArchive && (
        <div className="task-tree__project-confirm">
          <span>Archive &quot;{project.name}&quot;? Its Tasks must already be finished. This does not delete history.</span>
          <Button disabled={archive.isPending} onClick={() => setConfirmingArchive(false)} size="compact-xs" variant="subtle">Cancel</Button>
          <Button color="red" loading={archive.isPending} onClick={() => archive.mutate()} size="compact-xs">Archive</Button>
        </div>
      )}
      {rename.error !== null && <ErrorDetail error={normalizeError(rename.error)} />}
      {addWorkspace.error !== null && <ErrorDetail error={normalizeError(addWorkspace.error)} />}
      {archive.error !== null && <ErrorDetail error={normalizeError(archive.error)} />}
      {deleteWorkspace.error !== null && <ErrorDetail error={normalizeError(deleteWorkspace.error)} />}
      {expanded && (
        <div className="task-tree__project-children">
          {workspacesQuery.isPending && <div className="task-tree__loading">Loading Workspaces...</div>}
          {workspacesQuery.error !== null && <div className="task-tree__loading">Workspaces unavailable</div>}
          {query.error !== null && <div className="task-tree__loading">Tasks unavailable</div>}
          {workspaces.length > 0 && (
            <ul className="task-tree__workspace-list" aria-label={`Workspaces in ${project.name}`}>
              {workspaces.map((workspace) => {
                const workspaceSelected = selected && workspace.workspace_id === selectedWorkspaceId
                const workspaceTasks = tasksByWorkspace.get(workspace.workspace_id) ?? []
                return (
                  <li key={workspace.workspace_id}>
                    <div className="task-tree__workspace-row">
                      <UnstyledButton
                        aria-current={workspaceSelected ? 'true' : undefined}
                        className={workspaceSelected ? 'task-tree__workspace is-active' : 'task-tree__workspace'}
                        onClick={() => onSelectWorkspace(project.project_id, workspace.workspace_id)}
                        title={workspace.paths.join('\n')}
                      >
                        <FolderTree size={13} />
                        <span className="task-tree__workspace-copy">
                          <strong>{workspace.name}</strong>
                        </span>
                      </UnstyledButton>
                      {!workspace.is_default && (
                        <Tooltip label="Delete Workspace">
                          <ActionIcon
                            aria-label={`Delete ${workspace.name}`}
                            onClick={() => setConfirmingDeleteWorkspaceId(workspace.workspace_id)}
                            size="sm"
                            variant="subtle"
                          >
                            <Trash2 size={12} />
                          </ActionIcon>
                        </Tooltip>
                      )}
                    </div>
                    {confirmingDeleteWorkspaceId === workspace.workspace_id && (
                      <div className="task-tree__workspace-confirm">
                        <span>Delete &quot;{workspace.name}&quot;? This cannot be undone.</span>
                        <Button
                          disabled={deleteWorkspace.isPending}
                          onClick={() => setConfirmingDeleteWorkspaceId(null)}
                          size="compact-xs"
                          variant="subtle"
                        >
                          Cancel
                        </Button>
                        <Button
                          color="red"
                          loading={deleteWorkspace.isPending}
                          onClick={() => deleteWorkspace.mutate(workspace)}
                          size="compact-xs"
                        >
                          Delete
                        </Button>
                      </div>
                    )}
                    <div className="task-tree__workspace-tasks">
                      {tasksLoading && <div className="task-tree__loading">Loading tasks...</div>}
                      {!tasksLoading && workspaceTasks.length === 0 && (
                        <div className="task-tree__loading">{needle.length === 0 ? 'No tasks yet' : 'No matching tasks'}</div>
                      )}
                      {workspaceTasks.map((task) => (
                        <TaskTreeTask
                          client={client}
                          key={task.task_id}
                          selectedSessionId={selectedSessionId}
                          selectedTaskId={selectedTaskId}
                          selectedProjectId={selectedProjectId}
                          task={task}
                          projectId={project.project_id}
                          onSelect={onSelect}
                          onSelectProject={onSelectProject}
                        />
                      ))}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
          {!tasksLoading && unbucketedTasks.length > 0 && (
            <ul className="task-tree__workspace-list" aria-label={`Tasks without a resolvable Workspace in ${project.name}`}>
              {unbucketedTasks.map((task) => (
                <TaskTreeTask
                  client={client}
                  key={task.task_id}
                  selectedSessionId={selectedSessionId}
                  selectedTaskId={selectedTaskId}
                  selectedProjectId={selectedProjectId}
                  task={task}
                  projectId={project.project_id}
                  onSelect={onSelect}
                  onSelectProject={onSelectProject}
                />
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  )
}

function TaskTreeTask({
  client,
  selectedProjectId,
  selectedTaskId,
  selectedSessionId,
  task,
  projectId,
  onSelect,
  onSelectProject
}: {
  readonly client: LensApiClient
  readonly selectedProjectId: string | null
  readonly selectedTaskId: string | null
  readonly selectedSessionId: string | null
  readonly task: TaskSummary
  readonly projectId: string
  readonly onSelect: TaskTreeSelection
  readonly onSelectProject: (projectId: string) => void
}) {
  const selected = task.task_id === selectedTaskId && projectId === selectedProjectId
  const projectIsActive = projectId === selectedProjectId
  const [expanded, setExpanded] = useState(selected)
  const sessionsQuery = useTaskSessions(client, projectIsActive && (expanded || selected) ? task.task_id : null)
  const sessions = sessionsQuery.data?.data.items ?? []

  useEffect(() => {
    if (selected) setExpanded(true)
  }, [selected])

  return (
    <div className={selected ? 'task-tree__task is-active' : 'task-tree__task'}>
      <div className="task-tree__task-row">
        <Tooltip label={expanded ? 'Collapse task' : 'Expand task'}>
        <UnstyledButton
          aria-label={expanded ? `Collapse ${task.title}` : `Expand ${task.title}`}
          className="task-tree__disclosure"
          onClick={() => {
            if (!projectIsActive) onSelectProject(projectId)
            setExpanded((current) => !current)
          }}
        >
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </UnstyledButton>
        </Tooltip>
        <UnstyledButton className="task-tree__task-button" onClick={() => onSelect(projectId, task.task_id, null)}>
          <Rows3 size={14} className="task-tree__task-icon" />
          <span className="task-tree__task-copy">
            <strong>{task.title}</strong>
            <small>Task</small>
          </span>
        </UnstyledButton>
      </div>
      {expanded && (
        <div className="task-tree__task-children">
          {sessionsQuery.isPending && <div className="task-tree__loading">Loading sessions...</div>}
          {sessionsQuery.error !== null && <div className="task-tree__loading">Sessions unavailable</div>}
          {!sessionsQuery.isPending && sessionsQuery.error === null && sessions.length === 0 && (
            <div className="task-tree__loading">No sessions yet</div>
          )}
          {sessions.map((session, index) => (
            <SessionTreeNode
              index={index}
              key={session.session_id}
              selectedSessionId={selectedSessionId}
              session={session}
              taskId={task.task_id}
              projectId={projectId}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function SessionTreeNode({
  index,
  taskId,
  projectId,
  selectedSessionId,
  session,
  onSelect
}: {
  readonly index: number
  readonly taskId: string
  readonly projectId: string
  readonly selectedSessionId: string | null
  readonly session: SessionSummary
  readonly onSelect: TaskTreeSelection
}) {
  const title = session.title.trim().length > 0 ? session.title : `Session ${index + 1}`
  const status = session.status === 'running' ? 'Running' : session.status === 'waiting' ? 'Waiting' : session.status === 'failed' ? 'Failed' : 'Ready'
  return (
    <div className="task-tree__session">
      <UnstyledButton
        className={selectedSessionId === session.session_id ? 'task-tree__session-button is-active' : 'task-tree__session-button'}
        onClick={() => onSelect(projectId, taskId, session.session_id)}
      >
        <MessageCircle size={13} />
        <span className="task-tree__session-copy">
          <strong>{title}</strong>
          <small>{status}</small>
        </span>
        {session.active_run_count > 0 && <span className="task-tree__session-live" aria-label="Active run" />}
      </UnstyledButton>
    </div>
  )
}

function toggle(current: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(current)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return next
}

function requireRoute(id: string) {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return route
}
