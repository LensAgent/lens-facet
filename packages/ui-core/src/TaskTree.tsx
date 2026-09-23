import type { ConfigOptions, SessionSummary, TaskSummary, ProjectSummary, WorkspaceSummary } from '@lens/contracts-types'
import { normalizeError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import { ActionIcon, Button, HoverCard, Menu, TextInput, Tooltip, UnstyledButton } from '@mantine/core'
import { ChevronDown, ChevronRight, ChevronUp, Folder, Plus, FolderPlus, GitBranch, MessageCircle, MessageSquare, MoreHorizontal, Pencil, Pin, Settings, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query'
import { connectionStore, queryKeys } from '@lens/domain'
import { useStore } from 'zustand'
import { dedupeName, deriveFolderName } from './folder-naming.js'
import { workspaceAddition } from './workspace-add.js'
import { moveWorkspace, orderWorkspaces } from './workspace-order.js'
import { sessionStatusLabel, useTaskSessions } from './session-list.js'
import { NEW_SESSION_TITLE } from './session-title.js'
import { projectTasksQuery, useProjectDetail, useProjectList, useProjectWorkspaces, type ArchiveMode } from './project-list.js'
import { getPreferences, setPreferences, usePreferences } from './local-preferences.js'
import { resolveModelPreference } from './session-model-preference.js'
import { ErrorDetail } from './RouteRunner.js'

export type TaskTreeSelection = (projectId: string, taskId: string, sessionId: string | null) => void

/** Rows shown before a list collapses behind "Show more". */
const VISIBLE_TASKS = 5
const VISIBLE_PROJECTS = 8
const RECENT_TASKS = 6


export function TaskTree({
  archiveMode,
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
  readonly archiveMode: ArchiveMode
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
  const query = useProjectList(client, archiveMode)
  const phase = useStore(connectionStore, (state) => state.phase)
  const { pinnedProjectIds } = usePreferences()
  const [expandedProjects, setExpandedProjects] = useState<ReadonlySet<string>>(new Set())
  const [showAllProjects, setShowAllProjects] = useState(false)

  // Opening a Project reveals its Tasks, but only when the selection actually moves to it. This
  // effect used to depend on `expandedProjects` and re-add the selected Project whenever that set
  // changed, so collapsing the active Project immediately reopened it: the reader's own action was
  // the trigger that undid it. Remembering which selection was already expanded means a deliberate
  // collapse stays collapsed, while switching Projects still shows the one you moved to.
  const autoExpandedRef = useRef<string | null>(null)
  useEffect(() => {
    if (selectedProjectId === null || autoExpandedRef.current === selectedProjectId) return
    autoExpandedRef.current = selectedProjectId
    setExpandedProjects((current) => new Set(current).add(selectedProjectId))
  }, [selectedProjectId])

  const projects = query.data?.data.items ?? []
  // One `PRJ-07` per Project, which is what the rail already issued when each Project row owned
  // its own query. Lifting them here lets the same cache entries feed both a Project's branch and
  // the cross-Project "Recent" list, so the count of requests is unchanged. The fan-out is bounded
  // by the number of Projects; it is never per Task, which is the shape that caused trouble before.
  const taskQueries = useQueries({
    queries: projects.map((project) => projectTasksQuery(client, project.project_id, phase === 'synced'))
  })
  const tasksByProject = new Map<string, { readonly tasks: readonly TaskSummary[]; readonly pending: boolean }>()
  projects.forEach((project, index) => {
    const result = taskQueries[index]
    tasksByProject.set(project.project_id, { tasks: result?.data?.data.items ?? [], pending: result?.isPending === true })
  })

  if (query.isPending) return <div className="task-tree__empty">Loading projects...</div>
  if (query.error !== null) return <div className="task-tree__empty">Could not load projects.</div>
  if (projects.length === 0) return <div className="task-tree__empty">No projects yet</div>

  const needle = search.trim().toLowerCase()
  const pinnedFirst = [...projects].sort((left, right) => {
    const rank = Number(pinnedProjectIds.includes(right.project_id)) - Number(pinnedProjectIds.includes(left.project_id))
    return rank === 0 ? 0 : rank
  })
  const visibleProjects = showAllProjects ? pinnedFirst : pinnedFirst.slice(0, VISIBLE_PROJECTS)

  // "Recent" spans Projects, which no single Route provides: `GET /api/v1/tasks` is scoped to one
  // Project despite its name. It is merged here from the per-Project pages already in cache.
  const recent = [...tasksByProject.entries()]
    .flatMap(([projectId, entry]) => entry.tasks.map((task) => ({ projectId, task })))
    .filter((entry) => needle.length === 0 || entry.task.title.toLowerCase().includes(needle))
    .sort((left, right) => right.task.updated_at.localeCompare(left.task.updated_at))
    .slice(0, RECENT_TASKS)

  return (
    <div className="rail-tree">
      <div className="rail-section">
        <ul className="task-tree" aria-label="Project task session navigation">
          {visibleProjects.map((project) => (
            <ProjectTreeNode
              client={client}
              expanded={expandedProjects.has(project.project_id)}
              key={project.project_id}
              pinned={pinnedProjectIds.includes(project.project_id)}
              search={search}
              selectedSessionId={selectedSessionId}
              selectedTaskId={selectedTaskId}
              selectedProjectId={selectedProjectId}
              selectedWorkspaceId={selectedWorkspaceId}
              project={project}
              tasks={tasksByProject.get(project.project_id)?.tasks ?? []}
              tasksPending={tasksByProject.get(project.project_id)?.pending === true}
              onSelect={onSelect}
              onSelectProject={onSelectProject}
              onSelectWorkspace={onSelectWorkspace}
              onToggle={() => setExpandedProjects((current) => toggle(current, project.project_id))}
            />
          ))}
        </ul>
        {pinnedFirst.length > VISIBLE_PROJECTS && (
          <UnstyledButton className="task-tree__more" onClick={() => setShowAllProjects((current) => !current)}>
            {showAllProjects ? 'Show fewer' : `Show more (${pinnedFirst.length - VISIBLE_PROJECTS})`}
          </UnstyledButton>
        )}
      </div>

      {recent.length > 0 && (
        <div className="rail-section">
          <p className="rail-section__label">Recent</p>
          <div className="task-tree__recent">
            {recent.map((entry) => (
              <UnstyledButton
                className={entry.task.task_id === selectedTaskId ? 'task-tree__recent-item is-active' : 'task-tree__recent-item'}
                key={entry.task.task_id}
                onClick={() => onSelect(entry.projectId, entry.task.task_id, null)}
              >
                {entry.task.title}
              </UnstyledButton>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function ProjectTreeNode({
  client,
  expanded,
  pinned,
  search,
  selectedProjectId,
  selectedTaskId,
  selectedSessionId,
  selectedWorkspaceId,
  project,
  tasks,
  tasksPending,
  onSelect,
  onSelectProject,
  onSelectWorkspace,
  onToggle
}: {
  readonly client: LensApiClient
  readonly expanded: boolean
  readonly pinned: boolean
  readonly search: string
  readonly selectedProjectId: string | null
  readonly selectedTaskId: string | null
  readonly selectedSessionId: string | null
  readonly selectedWorkspaceId: string | null
  readonly project: ProjectSummary
  readonly tasks: readonly TaskSummary[]
  readonly tasksPending: boolean
  readonly onSelect: TaskTreeSelection
  readonly onSelectProject: (projectId: string) => void
  readonly onSelectWorkspace: (projectId: string, workspaceId: string) => void
  readonly onToggle: () => void
}) {
  const workspacesQuery = useProjectWorkspaces(client, project.project_id)
  const savedOrder = usePreferences().workspaceOrderByProject[project.project_id] ?? []
  const workspaces = orderWorkspaces(workspacesQuery.data?.data.items ?? [], savedOrder)
  const reorderWorkspace = (workspaceId: string, direction: -1 | 1): void => {
    const current = workspaces.map((workspace) => workspace.workspace_id)
    setPreferences({
      workspaceOrderByProject: {
        ...getPreferences().workspaceOrderByProject,
        [project.project_id]: [...moveWorkspace(current, workspaceId, direction)]
      }
    })
  }
  const needle = search.trim().toLowerCase()
  const matchingTasks = tasks.filter((task) => needle.length === 0 || task.title.toLowerCase().includes(needle))
  const selected = project.project_id === selectedProjectId
  const rowState = railRowState(selected, selectedTaskId)
  const defaultWorkspace = workspaces.find((workspace) => workspace.is_default) ?? null
  // Tasks are listed flat under the Project. They used to be bucketed under a Workspace
  // row, which made the rail four levels deep — session-hierarchy-requirements.md keeps it
  // at three (Project, Task, Session) and treats the Workspace as an execution-environment
  // selector. Removing the bucketing also removes the Task -> Session -> Root Agent fetch
  // chain that existed only to derive a grouping key: one query per Task plus one per first
  // Session, none of which could resolve for a non-active Project anyway.
  const tasksLoading = tasksPending
  const queryClient = useQueryClient()
  const [cardOpen, setCardOpen] = useState(false)
  const [showAllTasks, setShowAllTasks] = useState(false)
  // Totals come from `PRJ-03`, which is only fetched while the card is open.
  const detailQuery = useProjectDetail(client, project.project_id, cardOpen)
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
      setRenaming(false)
    },
    // A rejected attempt is retryable once the row holds the current revision again.
    onError: () => {
      submittedRef.current = false
    },
    // Refreshed whichever way it went. A rejected revision used to leave the row holding the stale
    // one, so every retry failed the same way until some other query happened to refetch.
    onSettled: () => {
      void queryClient.invalidateQueries()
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
      const addition = workspaceAddition(chosen.data.chosen_path, workspaces)
      if (addition.kind === 'duplicate') {
        throw new Error(`That folder is already the Workspace "${addition.name}" in this Project.`)
      }
      const created = await client.request<WorkspaceSummary>({
        route: requireRoute('WSP-02'),
        path: { project_id: project.project_id },
        body: { name: addition.name, paths: [chosen.data.chosen_path], is_default: false, create_if_missing: false }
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

  // Enter submits, and committing unmounts the input, which fires `onBlur` -- a second submit
  // carrying the revision the first one just consumed, so the Server correctly rejected it as a
  // conflict. One edit is one submission.
  const submittedRef = useRef(false)
  const startRename = (): void => {
    submittedRef.current = false
    setRenameValue(project.name)
    setRenaming(true)
  }
  const cancelRename = (): void => {
    submittedRef.current = false
    setRenaming(false)
    setRenameValue(project.name)
  }
  const submitRename = (): void => {
    const decision = renameSubmission({
      submitted: submittedRef.current,
      pending: rename.isPending,
      value: renameValue,
      current: project.name
    })
    if (decision === 'ignore') return
    if (decision === 'cancel') {
      cancelRename()
      return
    }
    submittedRef.current = true
    rename.mutate()
  }

  return (
    <li className={selected ? 'task-tree__project is-active' : 'task-tree__project'}>
      <HoverCard
        closeDelay={120}
        offset={10}
        onClose={() => setCardOpen(false)}
        onOpen={() => setCardOpen(true)}
        openDelay={320}
        position="right-start"
        shadow="md"
        withinPortal
      >
        <HoverCard.Target>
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
            aria-current={rowState === 'current' ? 'page' : undefined}
            className={railRowClass('task-tree__project-button', rowState)}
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
            <Menu position="bottom-start" withinPortal>
              <Menu.Target>
                <ActionIcon aria-label={`More actions for ${project.name}`} size="sm" variant="subtle">
                  <MoreHorizontal size={14} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item
                  leftSection={<Pin size={13} />}
                  onClick={() => togglePinned(project.project_id)}
                >
                  {pinned ? 'Unpin project' : 'Pin project'}
                </Menu.Item>
                <Menu.Item leftSection={<FolderPlus size={13} />} onClick={() => addWorkspace.mutate()}>
                  Add Workspace folder
                </Menu.Item>
                <Menu.Divider />
                <Menu.Item color="red" leftSection={<Trash2 size={13} />} onClick={() => setConfirmingArchive(true)}>
                  Archive project
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
            <Tooltip label="Rename project">
              <ActionIcon aria-label={`Rename ${project.name}`} onClick={startRename} size="sm" variant="subtle">
                <Pencil size={14} />
              </ActionIcon>
            </Tooltip>
          </div>
        )}
      </div>
        </HoverCard.Target>
        <HoverCard.Dropdown className="project-card">
          <div className="project-card__head">
            <Folder size={15} />
            <strong>{project.name}</strong>
            <Tooltip label={pinned ? 'Unpin from the top of the rail' : 'Pin to the top of the rail'}>
              <ActionIcon
                aria-label={pinned ? `Unpin ${project.name}` : `Pin ${project.name}`}
                className={pinned ? 'project-card__pin is-active' : 'project-card__pin'}
                onClick={() => togglePinned(project.project_id)}
                size="sm"
                variant="subtle"
              >
                <Pin size={14} />
              </ActionIcon>
            </Tooltip>
          </div>
          <p className="project-card__count">
            <MessageSquare size={14} />
            {detailQuery.data === undefined
              ? `${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}`
              : `${detailQuery.data.data.active_task_count} of ${detailQuery.data.data.task_count} ${detailQuery.data.data.task_count === 1 ? 'task' : 'tasks'} active`}
          </p>
          {/*
            The Workspace stays a selector rather than a rail level: clicking a path makes it the
            execution environment for this Project. The reference layout shows the path here, and
            a Project may own several.
          */}
          <div className="task-tree__workspace-select project-card__workspaces">
            {workspaces.map((workspace, index) => (
              <UnstyledButton
                className={
                  (selected ? selectedWorkspaceId : null) === workspace.workspace_id || (selectedWorkspaceId === null && workspace.is_default)
                    ? 'project-card__workspace is-active'
                    : 'project-card__workspace'
                }
                key={workspace.workspace_id}
                onClick={() => onSelectWorkspace(project.project_id, workspace.workspace_id)}
              >
                <Folder size={13} />
                {/* The folder name is what identifies a Workspace at a glance; the path it sits at
                    is reference detail, so it waits for a hover instead of consuming the row. */}
                <span className="project-card__paths">
                  {workspace.paths.map((path) => (
                    <Tooltip key={path} label={path} multiline position="right" w={340} withinPortal>
                      <code>{deriveFolderName(path)}</code>
                    </Tooltip>
                  ))}
                </span>
                {/* Buttons rather than dragging: the card is a hover surface, so a pointer that
                    strays outside it mid-drag dismisses the card and cancels the gesture. These
                    also work from the keyboard, which a drag handle would not. */}
                <span className="project-card__reorder">
                  <Tooltip label="Move up">
                    <ActionIcon
                      aria-label={`Move ${deriveFolderName(workspace.paths[0] ?? workspace.name)} up`}
                      component="span"
                      disabled={index === 0}
                      onClick={(event) => {
                        event.stopPropagation()
                        reorderWorkspace(workspace.workspace_id, -1)
                      }}
                      size="sm"
                      variant="subtle"
                    >
                      <ChevronUp size={13} />
                    </ActionIcon>
                  </Tooltip>
                  <Tooltip label="Move down">
                    <ActionIcon
                      aria-label={`Move ${deriveFolderName(workspace.paths[0] ?? workspace.name)} down`}
                      component="span"
                      disabled={index === workspaces.length - 1}
                      onClick={(event) => {
                        event.stopPropagation()
                        reorderWorkspace(workspace.workspace_id, 1)
                      }}
                      size="sm"
                      variant="subtle"
                    >
                      <ChevronDown size={13} />
                    </ActionIcon>
                  </Tooltip>
                </span>
                {!workspace.is_default && (
                  <Tooltip label="Remove this Workspace from the Project">
                    <ActionIcon
                      aria-label={`Remove ${workspace.name}`}
                      color="red"
                      component="span"
                      onClick={(event) => {
                        event.stopPropagation()
                        setConfirmingDeleteWorkspaceId(workspace.workspace_id)
                      }}
                      size="sm"
                      variant="subtle"
                    >
                      <Trash2 size={13} />
                    </ActionIcon>
                  </Tooltip>
                )}
              </UnstyledButton>
            ))}
            {workspacesQuery.isPending && <span className="task-tree__loading">Loading Workspaces...</span>}
            {workspacesQuery.error !== null && <span className="task-tree__loading">Workspaces unavailable</span>}
          </div>
          <button className="project-card__action" onClick={startRename} type="button">
            <Settings size={14} />
            Edit project
          </button>
        </HoverCard.Dropdown>
      </HoverCard>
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

          {confirmingDeleteWorkspaceId !== null && (
            <div className="task-tree__project-confirm">
              <span>Remove this Workspace from the Project?</span>
              <Button disabled={deleteWorkspace.isPending} onClick={() => setConfirmingDeleteWorkspaceId(null)} size="compact-xs" variant="subtle">Cancel</Button>
              <Button
                color="red"
                loading={deleteWorkspace.isPending}
                onClick={() => {
                  const target = workspaces.find((workspace) => workspace.workspace_id === confirmingDeleteWorkspaceId)
                  if (target !== undefined) deleteWorkspace.mutate(target)
                }}
                size="compact-xs"
              >
                Remove
              </Button>
            </div>
          )}
          <div className="task-tree__task-list">
            {tasksLoading && <div className="task-tree__loading">Loading tasks...</div>}
            {!tasksLoading && matchingTasks.length === 0 && (
              <div className="task-tree__loading">{needle.length === 0 ? 'No tasks yet' : 'No matching tasks'}</div>
            )}
            {(showAllTasks ? matchingTasks : matchingTasks.slice(0, VISIBLE_TASKS)).map((task) => (
              <TaskTreeTask
                activeWorkspaceId={(selected ? selectedWorkspaceId : null) ?? defaultWorkspace?.workspace_id ?? null}
                client={client}
                defaultWorkspaceId={defaultWorkspace?.workspace_id ?? null}
                key={task.task_id}
                selectedSessionId={selectedSessionId}
                selectedTaskId={selectedTaskId}
                selectedProjectId={selectedProjectId}
                task={task}
                projectId={project.project_id}
                workspaces={workspaces}
                onSelect={onSelect}
                onSelectProject={onSelectProject}
              />
            ))}
            {matchingTasks.length > VISIBLE_TASKS && (
              <UnstyledButton className="task-tree__more" onClick={() => setShowAllTasks((current) => !current)}>
                {showAllTasks ? 'Show fewer' : `Show more (${matchingTasks.length - VISIBLE_TASKS})`}
              </UnstyledButton>
            )}
          </div>
        </div>
      )}
    </li>
  )
}

function TaskTreeTask({
  activeWorkspaceId,
  client,
  defaultWorkspaceId,
  selectedProjectId,
  selectedTaskId,
  selectedSessionId,
  task,
  projectId,
  workspaces,
  onSelect,
  onSelectProject
}: {
  readonly activeWorkspaceId: string | null
  readonly client: LensApiClient
  readonly defaultWorkspaceId: string | null
  readonly selectedProjectId: string | null
  readonly selectedTaskId: string | null
  readonly selectedSessionId: string | null
  readonly task: TaskSummary
  readonly projectId: string
  readonly workspaces: readonly WorkspaceSummary[]
  readonly onSelect: TaskTreeSelection
  readonly onSelectProject: (projectId: string) => void
}) {
  const queryClient = useQueryClient()
  const selected = task.task_id === selectedTaskId && projectId === selectedProjectId
  const rowState = railRowState(selected, selectedSessionId)
  const projectIsActive = projectId === selectedProjectId
  const [expanded, setExpanded] = useState(selected)
  const sessionsQuery = useTaskSessions(client, projectIsActive && (expanded || selected) ? task.task_id : null)
  const sessions = sessionsQuery.data?.data.items ?? []
  // `TaskSummary.workspace_ids` arrives with the Task, so the marker costs no request. Only a
  // Workspace other than the Project default is worth marking: that is the case where the Task
  // runs somewhere the Project row does not already imply.
  const offDefault = task.workspace_ids.filter((id) => id !== defaultWorkspaceId)
  const markerLabel = offDefault
    .map((id) => workspaces.find((workspace) => workspace.workspace_id === id))
    .map((workspace, index) => workspace?.paths.join(', ') ?? offDefault[index] ?? '')
    .join('\n')

  useEffect(() => {
    if (selected) setExpanded(true)
  }, [selected])

  // Named for what it is, not for the Task it sits in. Copying the Task title read as the honest
  // default until the rail showed two of them: a Task title is long enough to be truncated at this
  // width, so every Session under one Task ellipsed to the same string and the numbering that was
  // meant to separate them fell off the end. "New session" is short enough to survive truncation and
  // says the one thing true of a Session with no messages yet. Naming it after its subject is the
  // reader's job once there is a subject, and the rail's rename does that.
  const createSession = useMutation({
    mutationFn: async (): Promise<SessionSummary> => {
      const preferences = getPreferences()
      // Checked against the connected backend before it is sent. The remembered model is a browser
      // preference and outlives any config change, so it can name a Provider this Core does not have --
      // and Core answers the whole request with `MODEL_NOT_FOUND` rather than ignoring the field, which
      // makes the Task impossible to start over a value the reader cannot see.
      const options = await queryClient.ensureQueryData({
        queryKey: queryKeys.route(client.scopeKey, 'CORE-15', {}, {}),
        queryFn: async () => client.request<ConfigOptions>({ route: requireRoute('CORE-15') })
      })
      const resolved = resolveModelPreference(preferences, options.data.models)
      // Forgotten, not just skipped: leaving it stored would fail the next Session the same way, and the
      // composer would keep showing a model this backend cannot serve.
      if (resolved.discarded) {
        setPreferences({ modelReference: resolved.modelReference, modelReasoningEffort: resolved.modelReasoningEffort })
      }
      const response = await client.request<{ readonly session: SessionSummary }>({
        route: requireRoute('SES-02'),
        path: { task_id: task.task_id },
        body: {
          title: dedupeName(NEW_SESSION_TITLE, sessions.map((session) => session.title)),
          ...(activeWorkspaceId === null ? {} : { workspace_id: activeWorkspaceId }),
          ...(resolved.modelReference === null ? {} : { model_reference: resolved.modelReference }),
          ...(resolved.modelReasoningEffort === null ? {} : { model_reasoning_effort: resolved.modelReasoningEffort })
        },
        idempotencyKey: crypto.randomUUID()
      })
      return response.data.session
    },
    onSuccess: (session) => {
      void queryClient.invalidateQueries()
      setExpanded(true)
      onSelect(projectId, task.task_id, session.session_id)
    }
  })

  // Renaming happens in the row, because the rail is where a reader notices a Task carries the
  // wrong title -- the first prompt names the Task, so a Task named after a question that turned
  // out to be the wrong question is the normal case, not an edge one. Same one-submission guard as
  // the Project row: Enter commits, committing unmounts the input, the unmount fires `onBlur`, and
  // that second submit carries the revision the first one just consumed -- a 409 the row caused
  // itself. `onSettled` refetches either way, so a rejected attempt is retryable rather than stuck
  // holding a stale revision.
  const [renaming, setRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState(task.title)
  const submittedRef = useRef(false)
  const rename = useMutation({
    mutationFn: async () => client.request<TaskSummary>({
      route: requireRoute('CORE-24'),
      path: { task_id: task.task_id },
      body: { title: renameValue.trim(), expected_revision: task.revision }
    }),
    onSuccess: () => {
      setRenaming(false)
    },
    onError: () => {
      submittedRef.current = false
    },
    onSettled: () => {
      void queryClient.invalidateQueries()
    }
  })
  const startRename = (): void => {
    submittedRef.current = false
    setRenameValue(task.title)
    setRenaming(true)
  }
  const cancelRename = (): void => {
    submittedRef.current = false
    setRenaming(false)
    setRenameValue(task.title)
  }
  const submitRename = (): void => {
    const decision = renameSubmission({
      submitted: submittedRef.current,
      pending: rename.isPending,
      value: renameValue,
      current: task.title
    })
    if (decision === 'ignore') return
    if (decision === 'cancel') {
      cancelRename()
      return
    }
    submittedRef.current = true
    rename.mutate()
  }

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
        {renaming ? (
          <TextInput
            aria-label={`Rename ${task.title}`}
            autoFocus
            className="task-tree__task-rename"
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
            aria-current={rowState === 'current' ? 'page' : undefined}
            className={railRowClass('task-tree__task-button', rowState)}
            onClick={() => onSelect(projectId, task.task_id, null)}
          >
            <span className="task-tree__task-copy">
              <strong>{task.title}</strong>
            </span>
            {offDefault.length > 0 && (
              <Tooltip label={markerLabel} multiline>
                <span aria-label={`Runs in ${offDefault.length === 1 ? 'another Workspace' : `${offDefault.length} other Workspaces`}`} className="task-tree__task-marker">
                  <GitBranch size={13} />
                </span>
              </Tooltip>
            )}
          </UnstyledButton>
        )}
        {!renaming && (
          <div className="task-tree__task-actions">
            <Tooltip label="Rename task">
              <ActionIcon
                aria-label={`Rename ${task.title}`}
                onClick={(event) => {
                  event.stopPropagation()
                  startRename()
                }}
                size="sm"
                variant="subtle"
              >
                <Pencil size={13} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label="New session in this task">
              <ActionIcon
                aria-label={`New session in ${task.title}`}
                loading={createSession.isPending}
                onClick={(event) => {
                  event.stopPropagation()
                  if (!projectIsActive) onSelectProject(projectId)
                  createSession.mutate()
                }}
                size="sm"
                variant="subtle"
              >
                <Plus size={14} />
              </ActionIcon>
            </Tooltip>
          </div>
        )}
      </div>
      {rename.error !== null && <ErrorDetail error={normalizeError(rename.error)} />}
      {createSession.error !== null && <ErrorDetail error={normalizeError(createSession.error)} />}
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
  const status = sessionStatusLabel(session.status)
  return (
    <div className="task-tree__session">
      <UnstyledButton
        aria-current={selectedSessionId === session.session_id ? 'page' : undefined}
        className={railRowClass('task-tree__session-button', selectedSessionId === session.session_id ? 'current' : 'none')}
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

/**
 * Pinning only reorders the rail. Projects carry no pin field on the server, so this stays in
 * client-local preferences rather than pretending to be Project state.
 */
function togglePinned(projectId: string): void {
  const current = getPreferences().pinnedProjectIds
  setPreferences({
    pinnedProjectIds: current.includes(projectId)
      ? current.filter((entry) => entry !== projectId)
      : [...current, projectId]
  })
}

/**
 * The rail shows two different things and used to draw them identically: the one row the reader is on,
 * and the rows on the path down to it. Every level filled with the same colour, so an open Project, its
 * open Task and the open Session rendered as one solid block, and nothing said which of the three was
 * current. Hover used that same fill too, so pointing at a row looked exactly like having selected it.
 *
 * A row is `current` when it is selected and nothing deeper is, which is what makes this a function of
 * the level below rather than of the row itself.
 */
export function railRowState(onPath: boolean, deeperSelection: string | null): 'current' | 'path' | 'none' {
  if (!onPath) return 'none'
  return deeperSelection === null ? 'current' : 'path'
}

function railRowClass(base: string, state: 'current' | 'path' | 'none'): string {
  if (state === 'current') return `${base} is-current`
  return state === 'path' ? `${base} is-path` : base
}

/**
 * What a rename submission should do. Enter submits, and committing unmounts the input, which fires
 * `onBlur` -- a second submission carrying the revision the first one just consumed, which the
 * Server correctly rejects as a conflict. Exported so that stays pinned: it is one line of state
 * whose absence is invisible until a rename reports a 409 it caused itself.
 */
export function renameSubmission(state: {
  readonly submitted: boolean
  readonly pending: boolean
  readonly value: string
  readonly current: string
}): 'submit' | 'cancel' | 'ignore' {
  if (state.submitted || state.pending) return 'ignore'
  const next = state.value.trim()
  return next.length === 0 || next === state.current ? 'cancel' : 'submit'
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
