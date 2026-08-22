import type { TaskSummary } from '@lens/contracts-types'
import type { LensApiClient } from '@lens/api-client'
import { ChevronDown, ChevronRight, MessageCircle } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTaskAgents } from './session-agents.js'
import { useTaskList } from './task-list.js'

export type TaskTreeSelection = (taskId: string, agentId: string | null) => void

/**
 * Workspace navigation for the Harness shell.
 *
 * The target model is Workspace -> Task -> Session. Agent/Subagent management
 * is intentionally kept inside the selected Session view, not in this rail.
 * The current API only exposes Task agents, so a root Agent is used as the
 * compatibility source for a Session node until the Session API lands.
 */
export function TaskTree({
  client,
  search,
  selectedTaskId,
  selectedAgentId,
  onSelect
}: {
  readonly client: LensApiClient
  readonly search: string
  readonly selectedTaskId: string | null
  readonly selectedAgentId: string | null
  readonly onSelect: TaskTreeSelection
}) {
  const query = useTaskList(client)
  const [expandedTasks, setExpandedTasks] = useState<ReadonlySet<string>>(new Set())
  const needle = search.trim().toLowerCase()
  const items = query.data?.data.items ?? []
  const visible = useMemo(
    () => needle.length === 0 ? items : items.filter((task) => task.title.toLowerCase().includes(needle)),
    [items, needle]
  )

  useEffect(() => {
    if (selectedTaskId === null || expandedTasks.has(selectedTaskId)) return
    setExpandedTasks((current) => new Set(current).add(selectedTaskId))
  }, [expandedTasks, selectedTaskId])

  if (query.isPending) return <div className="task-tree__empty">Loading tasks...</div>
  if (query.error) return <div className="task-tree__empty">Could not load tasks.</div>
  if (visible.length === 0) {
    return <div className="task-tree__empty">{items.length === 0 ? 'No tasks yet' : 'No tasks match your search'}</div>
  }

  return (
    <ul className="task-tree" aria-label="Workspace tasks">
      {visible.map((task) => (
        <TaskTreeTask
          client={client}
          expanded={expandedTasks.has(task.task_id)}
          key={task.task_id}
          selectedAgentId={selectedAgentId}
          selectedTaskId={selectedTaskId}
          task={task}
          onSelect={onSelect}
          onToggle={() => setExpandedTasks((current) => {
            const next = new Set(current)
            if (next.has(task.task_id)) next.delete(task.task_id)
            else next.add(task.task_id)
            return next
          })}
        />
      ))}
    </ul>
  )
}

function TaskTreeTask({
  client,
  task,
  expanded,
  selectedTaskId,
  selectedAgentId,
  onSelect,
  onToggle
}: {
  readonly client: LensApiClient
  readonly task: TaskSummary
  readonly expanded: boolean
  readonly selectedTaskId: string | null
  readonly selectedAgentId: string | null
  readonly onSelect: TaskTreeSelection
  readonly onToggle: () => void
}) {
  const selected = task.task_id === selectedTaskId
  const agentsQuery = useTaskAgents(client, expanded || selected ? task.task_id : null)
  const agents = agentsQuery.data?.data.items ?? []
  const roots = agents.filter((agent) => agent.parent_agent_id === null)
  return (
    <li className={selected ? 'task-tree__task is-active' : 'task-tree__task'}>
      <div className="task-tree__task-row">
        <button
          aria-label={expanded ? `Collapse ${task.title}` : `Expand ${task.title}`}
          className="task-tree__disclosure"
          onClick={onToggle}
          title={expanded ? 'Collapse task' : 'Expand task'}
          type="button"
        >
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
        <button
          className="task-tree__task-button"
          onClick={() => onSelect(task.task_id, null)}
          type="button"
        >
          <span className="task-tree__task-icon" aria-hidden="true" />
          <span className="task-tree__task-copy">
            <strong>{task.title}</strong>
            <small>Task</small>
          </span>
        </button>
      </div>
      {expanded && (
        <div className="task-tree__task-children">
          {agentsQuery.isPending && <div className="task-tree__loading">Loading sessions...</div>}
          {!agentsQuery.isPending && agentsQuery.error && <div className="task-tree__loading">Sessions unavailable</div>}
          {!agentsQuery.isPending && !agentsQuery.error && roots.length === 0 && (
            <div className="task-tree__loading">No sessions yet</div>
          )}
          {roots.map((root, index) => (
            <SessionTreeNode
              agent={root}
              index={index}
              key={root.agent_id}
              selectedAgentId={selectedAgentId}
              onSelect={onSelect}
              taskId={task.task_id}
            />
          ))}
        </div>
      )}
    </li>
  )
}

function SessionTreeNode({
  agent,
  index,
  taskId,
  selectedAgentId,
  onSelect
}: {
  readonly agent: { readonly agent_id: string }
  readonly index: number
  readonly taskId: string
  readonly selectedAgentId: string | null
  readonly onSelect: TaskTreeSelection
}) {
  return (
    <div className="task-tree__session">
      <button
        className={selectedAgentId === agent.agent_id ? 'task-tree__session-button is-active' : 'task-tree__session-button'}
        onClick={() => onSelect(taskId, agent.agent_id)}
        type="button"
      >
        <MessageCircle size={14} />
        <span className="task-tree__session-copy">
          <strong>Session {index + 1}</strong>
        </span>
      </button>
    </div>
  )
}
