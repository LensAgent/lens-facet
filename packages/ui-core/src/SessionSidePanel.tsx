import type { LensApiClient } from '@lens/api-client'
import type { SessionSnapshot } from '@lens/contracts-types'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Braces, CircleDot, History, ListTree, RefreshCw, Users, Wrench } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { AgentsPanel } from './AgentsPanel.js'
import { CallTimelineItem, type CallActionRoute } from './ChatView.js'
import { ContextPanel } from './ContextPanel.js'
import { compactId, normalizeError, useOperationQuery, requireRoute } from './OperationsPrimitives.js'
import { ErrorDetail } from './RouteRunner.js'

export type SessionTab = 'chat' | 'trace' | 'context' | 'agents' | 'runs' | 'calls'

const SESSION_TABS: ReadonlyArray<{ readonly id: SessionTab; readonly icon: LucideIcon; readonly label: string; readonly hint: string }> = [
  { id: 'chat', icon: CircleDot, label: 'Chat', hint: 'Conversation' },
  { id: 'trace', icon: ListTree, label: 'Trace', hint: 'Steps and calls' },
  { id: 'context', icon: Braces, label: 'Context', hint: 'Full context' },
  { id: 'agents', icon: Users, label: 'Agents', hint: 'Agent tree' },
  { id: 'runs', icon: History, label: 'Runs', hint: 'Run history' },
  { id: 'calls', icon: Wrench, label: 'Calls', hint: 'Call queue' }
]

export function SessionTabBar({ activeTab, onChange }: { readonly activeTab: SessionTab; readonly onChange: (tab: SessionTab) => void }) {
  return (
    <nav className="session-tabs" aria-label="Session views" role="tablist">
      {SESSION_TABS.map(({ id, icon: Icon, label, hint }) => (
        <button
          aria-selected={activeTab === id}
          aria-controls="session-tabpanel"
          className={activeTab === id ? 'session-tabs__item is-active' : 'session-tabs__item'}
          key={id}
          id={`session-tab-${id}`}
          onClick={() => onChange(id)}
          role="tab"
          title={hint}
          type="button"
        >
          <Icon size={15} />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )
}

export function SessionTabContent({
  client,
  tab,
  sessionId,
  activeAgentId
}: {
  readonly client: LensApiClient
  readonly tab: SessionTab
  readonly sessionId: string
  readonly activeAgentId: string | null
}) {
  if (tab === 'chat') {
    return null
  }
  if (tab === 'trace') return <TraceInspector client={client} sessionId={sessionId} />
  if (tab === 'context') {
    return activeAgentId === null
      ? <div className="empty-state session-view-empty">Select an Agent to inspect Context.</div>
      : <ContextPanel client={client} agentId={activeAgentId} />
  }
  if (tab === 'agents') return <AgentsPanel client={client} sessionId={sessionId} />
  if (tab === 'runs') return <RunsInspector client={client} sessionId={sessionId} />
  return <CallsInspector client={client} sessionId={sessionId} />
}

function useSessionSnapshot(client: LensApiClient, sessionId: string) {
  return useOperationQuery<SessionSnapshot>(client, 'SES-07', { session_id: sessionId })
}

function TraceInspector({ client, sessionId }: { readonly client: LensApiClient; readonly sessionId: string }) {
  const query = useSessionSnapshot(client, sessionId)
  const action = useCallAction(client)
  if (query.isPending) return <InspectorLoading label="Trace" />
  if (query.error !== null) return <ErrorDetail error={normalizeError(query.error)} />
  const snapshot = query.data?.data
  if (snapshot === undefined) return <div className="empty-state session-view-empty">Trace is unavailable.</div>

  const agents = new Map(snapshot.agents.map((agent) => [agent.agent_id, agent.name]))
  const runs = [...snapshot.runs].reverse()
  const stepsByRun = groupBy(snapshot.steps, (step) => step.run_id)
  const callsByStep = groupBy(snapshot.calls, (call) => call.step_id ?? '')
  return (
    <section className="trace-view">
      <header className="trace-view__header">
        <div>
          <span className="eyebrow">Execution trace</span>
          <h2>Session activity</h2>
          <p>Committed steps and Calls from the current Session Snapshot.</p>
        </div>
        <div className="trace-view__metrics">
          <TraceMetric label="Runs" value={snapshot.runs.length} />
          <TraceMetric label="Steps" value={snapshot.steps.length} />
          <TraceMetric label="Calls" value={snapshot.calls.length} />
        </div>
      </header>
      <div className="trace-view__list">
        {runs.length === 0 && <div className="empty-state session-view-empty">No Run activity yet.</div>}
        {runs.map((run) => {
          const runSteps = stepsByRun.get(run.run_id) ?? []
          return (
            <article className="trace-run" key={run.run_id}>
              <header className="trace-run__header">
                <div className="trace-run__title">
                  <span className={`run-status run-status--${run.status.toLowerCase()}`} />
                  <strong>{run.status}</strong>
                  <code title={run.run_id}>{compactId(run.run_id)}</code>
                </div>
                <div className="trace-run__meta">
                  <span>{run.initial_step_pending ? 'Initial step pending' : `${runSteps.length} step${runSteps.length === 1 ? '' : 's'}`}</span>
                  <span>{new Date(run.created_at).toLocaleString()}</span>
                </div>
              </header>
              {runSteps.length === 0 && <p className="trace-run__empty">No committed steps in this Run yet.</p>}
              {runSteps.map((step) => (
                <div className="trace-step" key={step.step_id}>
                  <div className="trace-step__rail"><span>{step.step_ordinal + 1}</span></div>
                  <div className="trace-step__body">
                    <header>
                      <div>
                        <strong>{step.status.replaceAll('_', ' ')}</strong>
                        <span>{agents.get(snapshot.agent_sessions.find((session) => session.session_id === run.session_id)?.agent_id ?? '') ?? 'Agent'}</span>
                      </div>
                      <code title={step.step_id}>{compactId(step.step_id)}</code>
                    </header>
                    <div className="trace-step__facts">
                      <span>{step.stream_closed ? 'Stream closed' : 'Streaming'}</span>
                      {step.error_code !== null && <span className="trace-step__error">{step.error_code}</span>}
                      <span>{(callsByStep.get(step.step_id) ?? []).length} Calls</span>
                    </div>
                    {(callsByStep.get(step.step_id) ?? []).map((call) => (
                      <CallTimelineItem actionPending={action.isPending} call={call} key={call.call_id} onAction={(routeId, body) => action.mutate({ routeId, callId: call.call_id, body })} />
                    ))}
                  </div>
                </div>
              ))}
            </article>
          )
        })}
      </div>
      {action.error !== null && <ErrorDetail error={normalizeError(action.error)} />}
    </section>
  )
}

function RunsInspector({ client, sessionId }: { readonly client: LensApiClient; readonly sessionId: string }) {
  const query = useSessionSnapshot(client, sessionId)
  if (query.isPending) return <InspectorLoading label="Runs" />
  if (query.error !== null) return <ErrorDetail error={normalizeError(query.error)} />
  const snapshot = query.data?.data
  if (snapshot === undefined || snapshot.runs.length === 0) return <div className="empty-state session-view-empty">No Runs recorded for this Session.</div>
  const agentNames = new Map(snapshot.agents.map((agent) => [agent.agent_id, agent.name]))
  const runtimeAgents = new Map(snapshot.agent_sessions.map((runtime) => [runtime.session_id, runtime.agent_id]))
  return (
    <section className="session-record-view">
      <header className="session-record-view__header">
        <div><span className="eyebrow">Session history</span><h2>Runs</h2><p>Every Agent Run retained in this Session.</p></div>
        <span className="status-chip status-chip--info">{snapshot.runs.length} records</span>
      </header>
      <div className="session-record-list">
        {[...snapshot.runs].reverse().map((run) => (
          <article className="session-record" key={run.run_id}>
            <div className="session-record__leading"><span className={`run-status run-status--${run.status.toLowerCase()}`} /><div><strong>{run.status}</strong><span>{agentNames.get(runtimeAgents.get(run.session_id) ?? '') ?? 'Agent'}</span></div></div>
            <code title={run.run_id}>{compactId(run.run_id)}</code>
            <time>{new Date(run.created_at).toLocaleString()}</time>
            {run.error_code !== null && <em>{run.error_code}</em>}
          </article>
        ))}
      </div>
    </section>
  )
}

function CallsInspector({ client, sessionId }: { readonly client: LensApiClient; readonly sessionId: string }) {
  const query = useSessionSnapshot(client, sessionId)
  const action = useCallAction(client)
  if (query.isPending) return <InspectorLoading label="Calls" />
  if (query.error !== null) return <ErrorDetail error={normalizeError(query.error)} />
  const calls = query.data?.data.calls ?? []
  return (
    <section className="session-record-view">
      <header className="session-record-view__header">
        <div><span className="eyebrow">Session actions</span><h2>Calls</h2><p>Review, answer or cancel capability Calls without leaving the conversation.</p></div>
        <span className="status-chip status-chip--info">{calls.length} records</span>
      </header>
      <div className="calls-view__list">
        {calls.length === 0 && <div className="empty-state session-view-empty">No Calls recorded for this Session.</div>}
        {calls.map((call) => <CallTimelineItem actionPending={action.isPending} call={call} key={call.call_id} onAction={(routeId, body) => action.mutate({ routeId, callId: call.call_id, body })} />)}
      </div>
      {action.error !== null && <ErrorDetail error={normalizeError(action.error)} />}
    </section>
  )
}

function useCallAction(client: LensApiClient) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { readonly routeId: CallActionRoute; readonly callId: string; readonly body: Readonly<Record<string, unknown>> }) => client.request({
      route: requireRoute(input.routeId),
      path: { call_id: input.callId },
      body: input.body
    }),
    onSuccess: () => void queryClient.invalidateQueries()
  })
}

function TraceMetric({ label, value }: { readonly label: string; readonly value: number }) {
  return <div><strong>{value}</strong><span>{label}</span></div>
}

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const key = keyOf(item)
    const group = groups.get(key) ?? []
    group.push(item)
    groups.set(key, group)
  }
  return groups
}

function InspectorLoading({ label }: { readonly label: string }) {
  return <div className="empty-state session-view-empty"><RefreshCw size={14} className="spin" /> Loading {label}...</div>
}
