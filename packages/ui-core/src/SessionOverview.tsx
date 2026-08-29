import { ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { SessionDetail, TaskDetail, WorkspaceSummary } from '@lens/contracts-types'
import { connectionStore, queryKeys } from '@lens/domain'
import { Badge, Button } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, FolderTree, ListChecks } from 'lucide-react'
import { useStore } from 'zustand'
import { ChatView } from './ChatView.js'
import { useSessionAgents } from './session-agents.js'
import { SessionRecoveryNotice } from './SessionRecoveryNotice.js'
import { SessionTabBar, SessionTabContent, sessionTabIds, type SessionTab } from './SessionSidePanel.js'

export function SessionOverview({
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
  readonly onSwitchTask: (projectId: string, taskId: string, sessionId?: string | null) => void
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
        <SessionRecoveryNotice client={client} onRecovered={onSwitchTask} taskId={taskId} />
        <Button leftSection={<FolderTree size={14} />} onClick={() => onOpenProject()} variant="subtle">Project files</Button>
      </section>
    )
  }
  if (sessionQuery.isPending || agentsQuery.isPending) return <div className="session-landing"><p>Loading Session...</p></div>
  if (sessionQuery.error || sessionQuery.data === undefined) return <div className="session-landing"><p>Could not load this Session.</p></div>

  const detail = sessionQuery.data.data
  const taskTitle = taskQuery.data?.data.task.title ?? 'Task'
  const agents = agentsQuery.data?.data.items ?? [detail.root_agent]
  const requestedAgent = selectedAgentId === null
    ? null
    : agents.find((agent) => agent.agent_id === selectedAgentId) ?? null
  const activeAgent = requestedAgent ?? detail.root_agent
  const activeAgentId = activeAgent.agent_id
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
        aria-labelledby={sessionTabIds(sessionTab).tabId}
        className="session-overview__body"
        id={sessionTabIds(sessionTab).panelId}
        role="tabpanel"
      >
        <div className="session-overview__main">
          {sessionTab === 'chat' && (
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

function compact(value: string, maximum: number): string {
  if (value.length <= maximum) return value
  return `${value.slice(0, maximum - 7)}…${value.slice(-6)}`
}
