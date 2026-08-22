import type { LensApiClient } from '@lens/api-client'
import type { AgentDetail, CallSummary, Page, RunSummary } from '@lens/contracts-types'
import { CircleDot, ExternalLink, FileText, History, RefreshCw, Users, Wrench } from 'lucide-react'
import { useState } from 'react'
import { AgentsPanel } from './AgentsPanel.js'
import { ContextPanel } from './ContextPanel.js'
import { compactId, normalizeError, useOperationQuery } from './OperationsPrimitives.js'
import { ErrorDetail } from './RouteRunner.js'

type SidePanelTab = 'session' | 'context' | 'agents' | 'runs' | 'calls'

interface RunTimelineResponse {
  readonly calls: Page<CallSummary> | null
}

/**
 * Session-scoped inspector beside the conversation. High-frequency facts stay
 * close to the current Session; full route consoles remain available in the
 * bounded Control center.
 */
export function SessionSidePanel({
  client,
  taskId,
  activeAgentId,
  onOpenCalls
}: {
  readonly client: LensApiClient
  readonly taskId: string
  readonly activeAgentId: string | null
  readonly onOpenCalls: () => void
}) {
  const [tab, setTab] = useState<SidePanelTab>('session')
  const tabs: ReadonlyArray<{ readonly id: SidePanelTab; readonly icon: typeof History; readonly label: string }> = [
    { id: 'session', icon: CircleDot, label: 'Session' },
    { id: 'context', icon: FileText, label: 'Context' },
    { id: 'agents', icon: Users, label: 'Agents' },
    { id: 'runs', icon: History, label: 'Runs' },
    { id: 'calls', icon: Wrench, label: 'Calls' }
  ]

  return (
    <aside className="session-side-panel">
      <div className="inspector-heading">
        <div>
          <span className="eyebrow">Inspector</span>
          <strong>Session state</strong>
        </div>
        <code title={activeAgentId ?? taskId}>{compactId(activeAgentId ?? taskId)}</code>
      </div>
      <div className="settings-subtabs session-inspector-tabs" role="tablist" aria-label="Session inspector">
        {tabs.map(({ id, icon: Icon, label }) => (
          <button
            aria-selected={tab === id}
            className={tab === id ? 'settings-subtabs__item is-active' : 'settings-subtabs__item'}
            key={id}
            onClick={() => setTab(id)}
            role="tab"
            type="button"
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>
      <div className="session-side-panel__body">
        {tab === 'session' && (
          activeAgentId === null
            ? <div className="empty-state">Select a Session to inspect its runtime.</div>
            : <SessionInspector client={client} agentId={activeAgentId} />
        )}
        {tab === 'context' && (
          activeAgentId === null
            ? <div className="empty-state">This task does not have a Root Agent yet.</div>
            : <ContextPanel client={client} agentId={activeAgentId} />
        )}
        {tab === 'agents' && <AgentsPanel client={client} taskId={taskId} />}
        {tab === 'runs' && (
          activeAgentId === null
            ? <div className="empty-state">Select an Agent to inspect Runs.</div>
            : <RunsInspector client={client} agentId={activeAgentId} />
        )}
        {tab === 'calls' && (
          activeAgentId === null
            ? <div className="empty-state">Select an Agent to inspect Calls.</div>
            : <CallsInspector client={client} agentId={activeAgentId} onOpenCalls={onOpenCalls} />
        )}
      </div>
    </aside>
  )
}

function SessionInspector({ client, agentId }: { readonly client: LensApiClient; readonly agentId: string }) {
  const query = useOperationQuery<AgentDetail>(client, 'AG-01', { agent_id: agentId }, {})
  if (query.isPending) return <InspectorLoading label="Session" />
  if (query.error !== null) return <ErrorDetail error={normalizeError(query.error)} />
  if (query.data === undefined) return <div className="empty-state">Session data is unavailable.</div>
  const { agent, session, active_run: activeRun } = query.data.data
  return (
    <div className="session-inspector">
      <div className="session-inspector__identity">
        <CircleDot size={18} />
        <div>
          <strong>{agent.name} session</strong>
          <code title={session.session_id}>{compactId(session.session_id)}</code>
        </div>
      </div>
      <dl className="session-inspector__facts">
        <div><dt>Agent</dt><dd>{agent.is_subagent ? 'Subagent' : 'Root agent'}</dd></div>
        <div><dt>Context revision</dt><dd>{session.context_revision}</dd></div>
        <div><dt>Context high water</dt><dd>{session.context_high_water}</dd></div>
        <div><dt>Pending messages</dt><dd>{session.pending_seq_high_water}</dd></div>
        <div><dt>Active Run</dt><dd>{activeRun?.status ?? 'None'}</dd></div>
      </dl>
      <p className="session-inspector__note">Agents and subagents belong to this Session. Workspace files and global model/tool settings live outside this inspector.</p>
    </div>
  )
}

function RunsInspector({ client, agentId }: { readonly client: LensApiClient; readonly agentId: string }) {
  const query = useOperationQuery<Page<RunSummary>>(client, 'HIST-01', { agent_id: agentId }, { limit: 25 })
  const runs = query.data?.data.items ?? []
  if (query.isPending) return <InspectorLoading label="Runs" />
  if (query.error !== null) return <ErrorDetail error={normalizeError(query.error)} />
  if (runs.length === 0) return <div className="empty-state">No Runs recorded for this Agent.</div>
  return (
    <div className="inspector-list">
      <div className="inspector-list__meta"><span>Recent Runs</span><RefreshCw size={13} /></div>
      {runs.map((run) => (
        <div className="inspector-record" key={run.run_id}>
          <div className="inspector-record__title">
            <span className={`run-status run-status--${run.status.toLowerCase()}`} />
            <strong>{run.status}</strong>
          </div>
          <code title={run.run_id}>{compactId(run.run_id)}</code>
          <span>{new Date(run.created_at).toLocaleString()}</span>
          {run.error_code !== null && <em>{run.error_code}</em>}
        </div>
      ))}
    </div>
  )
}

function CallsInspector({
  client,
  agentId,
  onOpenCalls
}: {
  readonly client: LensApiClient
  readonly agentId: string
  readonly onOpenCalls: () => void
}) {
  const runsQuery = useOperationQuery<Page<RunSummary>>(client, 'HIST-01', { agent_id: agentId }, { limit: 1 })
  const runId = runsQuery.data?.data.items[0]?.run_id ?? ''
  const timelineQuery = useOperationQuery<RunTimelineResponse>(
    client,
    'CORE-09',
    { run_id: runId },
    { step_limit: 50, call_limit: 100, include_calls: true },
    runId.length > 0
  )
  const calls = timelineQuery.data?.data.calls?.items ?? []
  if (runsQuery.isPending || (runId.length > 0 && timelineQuery.isPending)) return <InspectorLoading label="Calls" />
  if (runsQuery.error !== null) return <ErrorDetail error={normalizeError(runsQuery.error)} />
  if (timelineQuery.error !== null) return <ErrorDetail error={normalizeError(timelineQuery.error)} />
  return (
    <div className="inspector-list">
      <div className="inspector-list__meta"><span>{calls.length} calls in latest Run</span><Wrench size={13} /></div>
      {calls.length === 0 && <div className="empty-state">No Calls in the latest Run.</div>}
      {calls.map((call) => (
        <div className="inspector-record inspector-record--call" key={call.call_id}>
          <div className="inspector-record__title">
            <Wrench size={13} />
            <strong>{call.requested_capability}</strong>
            <span className={`status-chip status-chip--${call.state === 'TERMINAL' ? (call.outcome === 'success' ? 'ok' : 'warning') : 'info'}`}>{call.state}</span>
          </div>
          <code title={call.call_id}>{compactId(call.call_id)}</code>
          {call.wait_reason !== null && <span>Waiting for {call.wait_reason === 'policy_review' ? 'approval' : 'input'}</span>}
        </div>
      ))}
      <button className="button button--quiet" onClick={onOpenCalls} type="button">
        <ExternalLink size={14} /> Open Calls control center
      </button>
    </div>
  )
}

function InspectorLoading({ label }: { readonly label: string }) {
  return <div className="empty-state"><RefreshCw size={14} className="spin" /> Loading {label}…</div>
}
