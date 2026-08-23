import type { SessionSummary, TaskSummary, WorkspaceSummary } from '@lens/contracts-types'
import type { LensApiClient } from '@lens/api-client'
import { Tooltip, UnstyledButton } from '@mantine/core'
import { ChevronDown, ChevronRight, Folder, MessageCircle, Rows3 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTaskSessions } from './session-list.js'
import { useWorkspaceList, useWorkspaceTasks } from './workspace-list.js'

export type TaskTreeSelection = (workspaceId: string, taskId: string, sessionId: string | null) => void

/** Workspace navigation only. Agent/Subagent relationships stay inside a Session tab. */
export function TaskTree({
  client,
  search,
  selectedWorkspaceId,
  selectedTaskId,
  selectedSessionId,
  onSelect
}: {
  readonly client: LensApiClient
  readonly search: string
  readonly selectedWorkspaceId: string | null
  readonly selectedTaskId: string | null
  readonly selectedSessionId: string | null
  readonly onSelect: TaskTreeSelection
}) {
  const query = useWorkspaceList(client)
  const [expandedWorkspaces, setExpandedWorkspaces] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    if (selectedWorkspaceId === null || expandedWorkspaces.has(selectedWorkspaceId)) return
    setExpandedWorkspaces((current) => new Set(current).add(selectedWorkspaceId))
  }, [expandedWorkspaces, selectedWorkspaceId])

  if (query.isPending) return <div className="task-tree__empty">Loading workspaces...</div>
  if (query.error !== null) return <div className="task-tree__empty">Could not load workspaces.</div>
  const workspaces = query.data?.data.items ?? []
  if (workspaces.length === 0) return <div className="task-tree__empty">No workspaces yet</div>

  return (
    <ul className="task-tree" aria-label="Workspace task session navigation">
      {workspaces.map((workspace) => (
        <WorkspaceTreeNode
          client={client}
          expanded={expandedWorkspaces.has(workspace.workspace_id)}
          key={workspace.workspace_id}
          search={search}
          selectedSessionId={selectedSessionId}
          selectedTaskId={selectedTaskId}
          selectedWorkspaceId={selectedWorkspaceId}
          workspace={workspace}
          onSelect={onSelect}
          onToggle={() => setExpandedWorkspaces((current) => toggle(current, workspace.workspace_id))}
        />
      ))}
    </ul>
  )
}

function WorkspaceTreeNode({
  client,
  expanded,
  search,
  selectedWorkspaceId,
  selectedTaskId,
  selectedSessionId,
  workspace,
  onSelect,
  onToggle
}: {
  readonly client: LensApiClient
  readonly expanded: boolean
  readonly search: string
  readonly selectedWorkspaceId: string | null
  readonly selectedTaskId: string | null
  readonly selectedSessionId: string | null
  readonly workspace: WorkspaceSummary
  readonly onSelect: TaskTreeSelection
  readonly onToggle: () => void
}) {
  const query = useWorkspaceTasks(client, workspace.workspace_id)
  const needle = search.trim().toLowerCase()
  const tasks = (query.data?.data.items ?? []).filter((task) => needle.length === 0 || task.title.toLowerCase().includes(needle))
  const selected = workspace.workspace_id === selectedWorkspaceId

  return (
    <li className={selected ? 'task-tree__workspace is-active' : 'task-tree__workspace'}>
      <div className="task-tree__workspace-row">
        <Tooltip label={expanded ? 'Collapse workspace' : 'Expand workspace'}>
        <UnstyledButton
          aria-label={expanded ? `Collapse ${workspace.name}` : `Expand ${workspace.name}`}
          className="task-tree__disclosure"
          onClick={onToggle}
        >
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </UnstyledButton>
        </Tooltip>
        <UnstyledButton className="task-tree__workspace-button" onClick={onToggle}>
          <Folder size={14} />
          <span className="task-tree__workspace-copy">
            <strong>{workspace.name}</strong>
            <small>Workspace</small>
          </span>
        </UnstyledButton>
      </div>
      {expanded && (
        <div className="task-tree__workspace-children">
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
              selectedWorkspaceId={selectedWorkspaceId}
              task={task}
              workspaceId={workspace.workspace_id}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
    </li>
  )
}

function TaskTreeTask({
  client,
  selectedWorkspaceId,
  selectedTaskId,
  selectedSessionId,
  task,
  workspaceId,
  onSelect
}: {
  readonly client: LensApiClient
  readonly selectedWorkspaceId: string | null
  readonly selectedTaskId: string | null
  readonly selectedSessionId: string | null
  readonly task: TaskSummary
  readonly workspaceId: string
  readonly onSelect: TaskTreeSelection
}) {
  const selected = task.task_id === selectedTaskId && workspaceId === selectedWorkspaceId
  const [expanded, setExpanded] = useState(selected)
  const sessionsQuery = useTaskSessions(client, expanded || selected ? task.task_id : null)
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
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </UnstyledButton>
        </Tooltip>
        <UnstyledButton className="task-tree__task-button" onClick={() => onSelect(workspaceId, task.task_id, null)}>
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
              workspaceId={workspaceId}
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
  workspaceId,
  selectedSessionId,
  session,
  onSelect
}: {
  readonly index: number
  readonly taskId: string
  readonly workspaceId: string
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
        onClick={() => onSelect(workspaceId, taskId, session.session_id)}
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
