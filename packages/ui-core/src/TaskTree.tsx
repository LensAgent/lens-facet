import type { SessionSummary, TaskSummary, ProjectSummary } from '@lens/contracts-types'
import type { LensApiClient } from '@lens/api-client'
import { Tooltip, UnstyledButton } from '@mantine/core'
import { ChevronDown, ChevronRight, Folder, MessageCircle, Rows3 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTaskSessions } from './session-list.js'
import { useProjectList, useProjectTasks } from './project-list.js'

export type TaskTreeSelection = (projectId: string, taskId: string, sessionId: string | null) => void

/** Project navigation only. Agent/Subagent relationships stay inside a Session tab. */
export function TaskTree({
  client,
  search,
  selectedProjectId,
  selectedTaskId,
  selectedSessionId,
  onSelect,
  onSelectProject
}: {
  readonly client: LensApiClient
  readonly search: string
  readonly selectedProjectId: string | null
  readonly selectedTaskId: string | null
  readonly selectedSessionId: string | null
  readonly onSelect: TaskTreeSelection
  readonly onSelectProject: (projectId: string) => void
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
          project={project}
          onSelect={onSelect}
          onSelectProject={onSelectProject}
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
  project,
  onSelect,
  onSelectProject,
  onToggle
}: {
  readonly client: LensApiClient
  readonly expanded: boolean
  readonly search: string
  readonly selectedProjectId: string | null
  readonly selectedTaskId: string | null
  readonly selectedSessionId: string | null
  readonly project: ProjectSummary
  readonly onSelect: TaskTreeSelection
  readonly onSelectProject: (projectId: string) => void
  readonly onToggle: () => void
}) {
  const query = useProjectTasks(client, project.project_id)
  const needle = search.trim().toLowerCase()
  const tasks = (query.data?.data.items ?? []).filter((task) => needle.length === 0 || task.title.toLowerCase().includes(needle))
  const selected = project.project_id === selectedProjectId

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
      </div>
      {expanded && (
        <div className="task-tree__project-children">
          {query.isPending && <div className="task-tree__loading">Loading tasks...</div>}
          {query.error !== null && <div className="task-tree__loading">Tasks unavailable</div>}
          {!query.isPending && query.error === null && tasks.length === 0 && (
            <div className="task-tree__loading">{needle.length === 0 ? 'No tasks yet' : 'No matching tasks'}</div>
          )}
          {tasks.map((task) => (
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
