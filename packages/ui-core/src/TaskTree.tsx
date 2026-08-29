import type { ProjectSummary, SessionSummary, TaskSummary } from '@lens/contracts-types'
import { normalizeError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import { ActionIcon, Button, NativeSelect, TextInput, Tooltip, UnstyledButton } from '@mantine/core'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderCog,
  Pencil,
  Rows3
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { ErrorDetail } from './RouteRunner.js'
import { useProjectList, useProjectTasks, useProjectWorkspaces } from './project-list.js'
import { useTaskSessions } from './session-list.js'

export type TaskTreeSelection = (projectId: string, taskId: string, sessionId: string | null) => void

/** Project selector followed by a strict Task -> Session tree. Workspace is a Project setting, not a tree level. */
export function TaskTree({
  client,
  search,
  selectedProjectId,
  selectedTaskId,
  selectedSessionId,
  selectedWorkspaceId,
  onSelect,
  onSelectProject,
  onSelectWorkspace,
  onManageWorkspaces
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
  readonly onManageWorkspaces: (projectId: string) => void
}) {
  const projectsQuery = useProjectList(client)
  const projects = projectsQuery.data?.data.items ?? []
  const project = projects.find((item) => item.project_id === selectedProjectId) ?? projects[0] ?? null
  const tasksQuery = useProjectTasks(client, project?.project_id ?? null)
  const workspacesQuery = useProjectWorkspaces(client, project?.project_id ?? null)
  const queryClient = useQueryClient()
  const [renaming, setRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [confirmingArchive, setConfirmingArchive] = useState(false)

  useEffect(() => {
    if (project !== null && !renaming) setRenameValue(project.name)
  }, [project, renaming])

  const rename = useMutation({
    mutationFn: async () => {
      if (project === null) throw new Error('No Project is selected.')
      return client.request<ProjectSummary>({
        route: requireRoute('PRJ-04'),
        path: { project_id: project.project_id },
        body: { name: renameValue.trim(), expected_revision: project.revision }
      })
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries()
      setRenaming(false)
    }
  })
  const archive = useMutation({
    mutationFn: async () => {
      if (project === null) throw new Error('No Project is selected.')
      return client.request<ProjectSummary>({
        route: requireRoute('PRJ-05'),
        path: { project_id: project.project_id },
        body: { expected_revision: project.revision }
      })
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries()
      setConfirmingArchive(false)
    }
  })

  if (projectsQuery.isPending) return <div className="task-tree__empty">Loading Projects...</div>
  if (projectsQuery.error !== null) return <div className="task-tree__empty">Could not load Projects.</div>
  if (project === null) return <div className="task-tree__empty">No Projects yet</div>

  const workspaces = workspacesQuery.data?.data.items ?? []
  const workspace = workspaces.find((item) => item.workspace_id === selectedWorkspaceId)
    ?? workspaces.find((item) => item.is_default)
    ?? workspaces[0]
  const needle = search.trim().toLowerCase()
  const tasks = (tasksQuery.data?.data.items ?? []).filter((task) =>
    needle.length === 0 || task.title.toLowerCase().includes(needle)
  )
  const submitRename = (): void => {
    if (renameValue.trim().length === 0 || renameValue.trim() === project.name) {
      setRenaming(false)
      setRenameValue(project.name)
      return
    }
    rename.mutate()
  }

  return (
    <div className="task-tree-shell">
      <section className="project-switcher" aria-label="Current Project and Workspace">
        <div className="project-switcher__project-row">
          {renaming ? (
            <TextInput
              aria-label={`Rename ${project.name}`}
              autoFocus
              disabled={rename.isPending}
              onBlur={submitRename}
              onChange={(event) => setRenameValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') { event.preventDefault(); submitRename() }
                if (event.key === 'Escape') { setRenaming(false); setRenameValue(project.name) }
              }}
              size="xs"
              value={renameValue}
            />
          ) : (
            <NativeSelect
              aria-label="Project"
              data={projects.map((item) => ({ value: item.project_id, label: item.name }))}
              leftSection={<Folder size={14} />}
              onChange={(event) => onSelectProject(event.target.value)}
              size="xs"
              value={project.project_id}
            />
          )}
          {!renaming && (
            <div className="project-switcher__actions">
              <Tooltip label="Rename Project">
                <ActionIcon aria-label={`Rename ${project.name}`} onClick={() => setRenaming(true)} size="sm" variant="subtle"><Pencil size={13} /></ActionIcon>
              </Tooltip>
              <Tooltip label="Manage Workspaces">
                <ActionIcon aria-label={`Manage Workspaces for ${project.name}`} onClick={() => onManageWorkspaces(project.project_id)} size="sm" variant="subtle"><FolderCog size={14} /></ActionIcon>
              </Tooltip>
              <Tooltip label="Archive Project">
                <ActionIcon aria-label={`Archive ${project.name}`} onClick={() => setConfirmingArchive(true)} size="sm" variant="subtle"><Archive size={14} /></ActionIcon>
              </Tooltip>
            </div>
          )}
        </div>
        {workspaces.length > 0 && (
          <NativeSelect
            aria-label="Workspace"
            data={workspaces.map((item) => ({ value: item.workspace_id, label: item.name }))}
            onChange={(event) => onSelectWorkspace(project.project_id, event.target.value)}
            size="xs"
            value={workspace?.workspace_id ?? ''}
          />
        )}
        {confirmingArchive && (
          <div className="project-switcher__confirm">
            <span>Archive "{project.name}"?</span>
            <Button onClick={() => setConfirmingArchive(false)} size="compact-xs" variant="subtle">Cancel</Button>
            <Button color="red" loading={archive.isPending} onClick={() => archive.mutate()} size="compact-xs">Archive</Button>
          </div>
        )}
        {rename.error !== null && <ErrorDetail error={normalizeError(rename.error)} />}
        {archive.error !== null && <ErrorDetail error={normalizeError(archive.error)} />}
      </section>

      {tasksQuery.isPending && <div className="task-tree__empty">Loading Tasks...</div>}
      {tasksQuery.error !== null && <div className="task-tree__empty">Tasks unavailable</div>}
      {!tasksQuery.isPending && tasksQuery.error === null && tasks.length === 0 && (
        <div className="task-tree__empty">{needle.length === 0 ? 'No Tasks yet' : 'No matching Tasks'}</div>
      )}
      {tasks.length > 0 && (
        <ul className="task-tree" aria-label={`Tasks and Sessions in ${project.name}`}>
          {tasks.map((task) => (
            <TaskTreeTask
              client={client}
              key={task.task_id}
              onSelect={onSelect}
              projectId={project.project_id}
              selectedSessionId={selectedSessionId}
              selectedTaskId={selectedTaskId}
              task={task}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function TaskTreeTask({
  client,
  selectedTaskId,
  selectedSessionId,
  task,
  projectId,
  onSelect
}: {
  readonly client: LensApiClient
  readonly selectedTaskId: string | null
  readonly selectedSessionId: string | null
  readonly task: TaskSummary
  readonly projectId: string
  readonly onSelect: TaskTreeSelection
}) {
  const selected = task.task_id === selectedTaskId
  const [expanded, setExpanded] = useState(selected)
  const sessionsQuery = useTaskSessions(client, expanded || selected ? task.task_id : null)
  const sessions = sessionsQuery.data?.data.items ?? []

  useEffect(() => {
    if (selected) setExpanded(true)
  }, [selected])

  return (
    <li className={selected ? 'task-tree__task is-active' : 'task-tree__task'}>
      <div className="task-tree__task-row">
        <Tooltip label={expanded ? 'Collapse Task' : 'Expand Task'}>
          <UnstyledButton
            aria-label={expanded ? `Collapse ${task.title}` : `Expand ${task.title}`}
            className="task-tree__disclosure"
            onClick={() => setExpanded((current) => !current)}
          >
            {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </UnstyledButton>
        </Tooltip>
        <UnstyledButton className="task-tree__task-button" onClick={() => onSelect(projectId, task.task_id, null)}>
          <Rows3 className="task-tree__task-icon" size={14} />
          <span className="task-tree__task-copy"><strong>{task.title}</strong></span>
        </UnstyledButton>
      </div>
      {expanded && (
        <div className="task-tree__task-children">
          {sessionsQuery.isPending && <div className="task-tree__loading">Loading Sessions...</div>}
          {sessionsQuery.error !== null && <div className="task-tree__loading">Sessions unavailable</div>}
          {!sessionsQuery.isPending && sessionsQuery.error === null && sessions.length === 0 && <div className="task-tree__loading">No Sessions yet</div>}
          {sessions.map((session, index) => (
            <SessionTreeNode
              index={index}
              key={session.session_id}
              onSelect={onSelect}
              projectId={projectId}
              selectedSessionId={selectedSessionId}
              session={session}
              taskId={task.task_id}
            />
          ))}
        </div>
      )}
    </li>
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
  const selected = session.session_id === selectedSessionId
  const title = session.title.trim().length > 0 ? session.title : `Session ${index + 1}`
  return (
    <UnstyledButton
      aria-current={selected ? 'page' : undefined}
      className={selected ? 'task-tree__session is-active' : 'task-tree__session'}
      onClick={() => onSelect(projectId, taskId, session.session_id)}
    >
      <span className={`task-tree__session-status is-${session.status}`} />
      <span>{title}</span>
    </UnstyledButton>
  )
}

function requireRoute(id: string) {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return route
}
