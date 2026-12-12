import { message, useMessages } from './messages.js'
import { normalizeError } from './operation-errors.js'
import { requireRoute, type LensApiClient } from '@lens/api-client'
import type { MessageDocument, Page, SessionSnapshot, SessionTimelineEntry } from '@lens/contracts-types'
import { connectionStore, queryKeys } from '@lens/domain'
import { Badge, Button, Code, Input, NativeSelect } from '@mantine/core'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Braces, CircleDot, History, ListTree, Users, Wrench } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useStore } from 'zustand'
import { AgentsPanel } from './AgentsPanel.js'
import { CallTimelineItem, useCallAction } from './ChatView.js'
import { ContextPanel } from './ContextPanel.js'
import { ErrorBoundary } from './ErrorBoundary.js'
import { compactId, useOperationQuery } from './OperationsPrimitives.js'
import type { SessionTab } from '@lens/domain'
import { Disclosure, EmptyState, LoadingState } from './presentation.js'
import { ErrorDetail } from './RouteRunner.js'

// Re-exported from the navigation store so the tab set has one definition. The set is
// fixed by webui-implementation.md at exactly these six; `timeline` was an extra that
// the contract does not list and has been removed.
export type { SessionTab } from '@lens/domain'

const SESSION_TABS: ReadonlyArray<{ readonly id: SessionTab; readonly icon: LucideIcon; readonly label: string; readonly hint: string }> = [
  { id: 'chat', icon: CircleDot, label: 'Chat', hint: 'Conversation' },
  { id: 'trace', icon: ListTree, label: 'Trace', hint: 'Steps and calls' },
  { id: 'context', icon: Braces, label: 'Context', hint: 'Full context' },
  { id: 'agents', icon: Users, label: 'Agents', hint: 'Agent tree' },
  { id: 'runs', icon: History, label: 'Runs', hint: 'Run history' },
  { id: 'calls', icon: Wrench, label: 'Calls', hint: 'Call queue' }
]

export function SessionTabBar({ activeTab, onChange }: { readonly activeTab: SessionTab; readonly onChange: (tab: SessionTab) => void }) {
  const t = useMessages()
  return <nav className="conversation-views" aria-label={t.inspectSession}>
    <button type="button" aria-current={activeTab === 'chat' ? 'page' : undefined} onClick={() => onChange('chat')}><CircleDot size={16} />{t.conversation}</button>
    <label><ListTree size={16} /><select value={activeTab === 'chat' ? '' : activeTab} aria-label={t.inspectSession}
      onChange={e => onChange(e.target.value as SessionTab)}>
      <option value="" disabled>{t.inspectSession}</option>
      {SESSION_TABS.map(item => item.id !== 'chat' && <option value={item.id} key={item.id}>{t[item.id]}</option>)}
    </select></label>
  </nav>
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
  // Trace carries the aggregate message timeline as a collapsed section rather than a
  // seventh tab. The tab set is fixed at six by webui-implementation.md, and dropping the
  // timeline outright would leave CORE-30 with no UI at all, which the coverage principle
  // in design.md does not allow.
  // Each inspector is boundaried on its own. These are read-only diagnostic views over Server-shaped
  // records, and the one thing they must not do is take the workbench with them: a Trace tab reading a
  // field the Server had stopped sending threw during render, and with the only boundary wrapped around
  // the whole app, React discarded everything and the window went blank. Losing a panel is a bug worth
  // seeing; losing the Session, the rail and the composer with it is a different order of failure.
  // Keyed by tab so switching away from a failed panel clears it rather than latching the error.
  return (
    <ErrorBoundary key={tab} scope="panel">
      <SessionTabPanel activeAgentId={activeAgentId} client={client} sessionId={sessionId} tab={tab} />
    </ErrorBoundary>
  )
}

function SessionTabPanel({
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
  if (tab === 'trace') {
    return (
      <>
        <TraceInspector client={client} sessionId={sessionId} />
        <Disclosure label="Messages">
          <SessionTimelineInspector client={client} sessionId={sessionId} />
        </Disclosure>
      </>
    )
  }
  if (tab === 'context') {
    return activeAgentId === null
      ? <EmptyState className="session-view-empty">Select an Agent to inspect Context.</EmptyState>
      : <ContextPanel client={client} agentId={activeAgentId} />
  }
  if (tab === 'agents') return <AgentsPanel client={client} sessionId={sessionId} />
  if (tab === 'runs') return <RunsInspector client={client} sessionId={sessionId} />
  return <CallsInspector client={client} sessionId={sessionId} />
}

function useSessionSnapshot(client: LensApiClient, sessionId: string) {
  return useOperationQuery<SessionSnapshot>(client, 'SES-07', { session_id: sessionId })
}

function SessionTimelineInspector({ client, sessionId }: { readonly client: LensApiClient; readonly sessionId: string }) {
  const t = useMessages()
  const phase = useStore(connectionStore, (state) => state.phase)
  const [agentId, setAgentId] = useState('')
  const [role, setRole] = useState<'all' | MessageDocument['role']>('all')
  const [search, setSearch] = useState('')
  const filters = useMemo(() => ({
    limit: 100,
    ...(agentId.trim().length === 0 ? {} : { agent_id: agentId.trim() }),
    ...(role === 'all' ? {} : { role }),
    ...(search.trim().length === 0 ? {} : { query: search.trim() })
  }), [agentId, role, search])
  const query = useInfiniteQuery({
    queryKey: queryKeys.route(client.scopeKey, 'CORE-30', { session_id: sessionId }, filters),
    queryFn: async ({ pageParam, signal }) => client.request<Page<SessionTimelineEntry>>({
      route: requireRoute('CORE-30'),
      path: { session_id: sessionId },
      query: pageParam === null ? filters : { ...filters, cursor: pageParam },
      signal
    }),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.data.next_cursor ?? undefined,
    enabled: phase === 'synced' && sessionId.length > 0,
    meta: { readRoute: `/api/v1/sessions/${sessionId}/timeline` }
  })
  const entries = query.data?.pages.flatMap((page) => page.data.items).filter(entry => entry.entity_type === 'message') ?? []

  return (
    <section className="session-timeline-view">
      <header className="session-record-view__header">
        <div><span className="eyebrow">Aggregate Session history</span><h2>Message timeline</h2></div>
        <Badge color="blue" variant="light">{entries.length} messages</Badge>
      </header>
      <div className="session-timeline-filters">
        <label><span>Agent ID</span><Input onChange={(event) => setAgentId(event.target.value)} placeholder="Optional Agent ID" value={agentId} /></label>
        <label><span>Role</span>
          <NativeSelect onChange={(event) => setRole(event.target.value as typeof role)} value={role}>
            <option value="all">All roles</option>
            <option value="system">system</option>
            <option value="user">user</option>
            <option value="assistant">assistant</option>
            <option value="tool">tool</option>
          </NativeSelect>
        </label>
        <label><span>Text filter</span><Input onChange={(event) => setSearch(event.target.value)} placeholder="Search message text" value={search} /></label>
      </div>
      {query.isPending && <InspectorLoading label="Timeline" />}
      {query.error !== null && <ErrorDetail error={normalizeError(query.error)} />}
      {!query.isPending && query.error === null && entries.length === 0 && <EmptyState className="session-view-empty">No Messages match these filters.</EmptyState>}
      <div className="session-timeline-list">
        {entries.map((entry) => (
          <article className="session-timeline-entry" key={entry.id}>
            <div className="session-timeline-entry__meta">
              {entry.purpose === 'runtime_context'
                ? <Badge color="gray" variant="light">system</Badge>
                : <Badge color={entry.state === 'user' ? 'blue' : entry.state === 'assistant' ? 'green' : 'gray'} variant="light">{entry.state}</Badge>}
              {entry.pending_status === 'cancelled' && <Badge color="orange" variant="light">{t.messageWithdrawn}</Badge>}
              {entry.pending_status === 'queued' && <Badge color="blue" variant="light">{t.messageQueued}</Badge>}
              <strong>{entry.agent_name}</strong>
              {entry.parent_agent_id != null && <span>subagent</span>}
              <Code title={entry.id}>{compactId(entry.id)}</Code>
              <time>{new Date(entry.created_at).toLocaleString()}</time>
            </div>
            {entry.purpose === 'runtime_context'
              ? <Disclosure label={t.timelineSnapshot}><p className="session-timeline-entry__body">{entry.content}</p></Disclosure>
              : <p className="session-timeline-entry__body">{entry.tool_names?.length
                ? `${t.timelineTools} · ${entry.tool_names.join(', ')}` : entry.content}</p>}
          </article>
        ))}
      </div>
      {query.hasNextPage && <Button disabled={query.isFetchingNextPage} loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()} type="button">Load more messages</Button>}
    </section>
  )
}

function TraceInspector({ client, sessionId }: { readonly client: LensApiClient; readonly sessionId: string }) {
  const query = useSessionSnapshot(client, sessionId)
  const action = useCallAction(client)
  if (query.isPending) return <InspectorLoading label="Trace" />
  if (query.error !== null) return <ErrorDetail error={normalizeError(query.error)} />
  const snapshot = query.data?.data
  if (snapshot === undefined) return <EmptyState className="session-view-empty">Trace is unavailable.</EmptyState>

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
        </div>
        <div className="trace-view__metrics">
          <TraceMetric label="Runs" value={snapshot.runs.length} />
          <TraceMetric label="Steps" value={snapshot.steps.length} />
          <TraceMetric label="Calls" value={snapshot.calls.length} />
        </div>
      </header>
      <div className="trace-view__list">
        {runs.length === 0 && <EmptyState className="session-view-empty">No Run activity yet.</EmptyState>}
        {runs.map((run) => {
          const runSteps = stepsByRun.get(run.run_id) ?? []
          return (
            <article className="trace-run" key={run.run_id}>
              <header className="trace-run__header">
                <div className="trace-run__title">
                  <span className={`run-status run-status--${run.status.toLowerCase()}`} />
                  <strong>{run.status}</strong>
                  <Code title={run.run_id}>{compactId(run.run_id)}</Code>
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
                        <span>{agents.get(snapshot.agent_sessions.find((session) => session.agent_session_id === run.agent_session_id)?.agent_id ?? '') ?? 'Agent'}</span>
                      </div>
                      <Code title={step.step_id}>{compactId(step.step_id)}</Code>
                    </header>
                    <div className="trace-step__facts">
                      <span>{step.stream_closed ? 'Stream closed' : 'Streaming'}</span>
                      {step.error_code !== null && <span className="trace-step__error">{step.error_code}</span>}
                      <span>{(callsByStep.get(step.step_id) ?? []).length} Calls</span>
                    </div>
                    {(callsByStep.get(step.step_id) ?? []).map((call) => (
                      <CallTimelineItem client={client} actionPending={action.isPending} call={call} key={call.call_id} onAction={(routeId, body) => action.mutate({ routeId, callId: call.call_id, body })} />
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
  const t = useMessages()
  const query = useSessionSnapshot(client, sessionId)
  if (query.isPending) return <InspectorLoading label="Runs" />
  if (query.error !== null) return <ErrorDetail error={normalizeError(query.error)} />
  const snapshot = query.data?.data
  if (snapshot === undefined || snapshot.runs.length === 0) return <EmptyState className="session-view-empty">No Runs recorded for this Session.</EmptyState>
  const agentNames = new Map(snapshot.agents.map((agent) => [agent.agent_id, agent.name]))
  const runtimeAgents = new Map(snapshot.agent_sessions.map((runtime) => [runtime.agent_session_id, runtime.agent_id]))
  return (
    <section className="session-record-view">
      <header className="session-record-view__header">
        <div><span className="eyebrow">{t.sessionHistory}</span><h2>{t.runs}</h2></div>
        <Badge color="blue" variant="light">{message(snapshot.runs.length === 1 ? t.oneRecord : t.recordCount, { count: String(snapshot.runs.length) })}</Badge>
      </header>
      <div className="session-record-list">
        {[...snapshot.runs].reverse().map((run) => (
          <article className="session-record" key={run.run_id}>
            <div className="session-record__leading">
              <span className={`run-status run-status--${run.status.toLowerCase()}`} />
              <div><strong>{run.status}</strong>
                <span title={run.goal_preview ?? undefined}>{run.goal_preview?.trim() || agentNames.get(runtimeAgents.get(run.agent_session_id) ?? '') || 'Agent'}</span>
              </div>
            </div>
            <Code title={run.run_id}>{compactId(run.run_id)}</Code>
            <time>{new Date(run.created_at).toLocaleString()}</time>
            {run.error_code !== null && <em>{run.error_code}</em>}
          </article>
        ))}
      </div>
    </section>
  )
}

function CallsInspector({ client, sessionId }: { readonly client: LensApiClient; readonly sessionId: string }) {
  const t = useMessages()
  const query = useSessionSnapshot(client, sessionId)
  const action = useCallAction(client)
  if (query.isPending) return <InspectorLoading label="Calls" />
  if (query.error !== null) return <ErrorDetail error={normalizeError(query.error)} />
  const calls = query.data?.data.calls ?? []
  return (
    <section className="session-record-view">
      <header className="session-record-view__header">
        <div><span className="eyebrow">{t.sessionActions}</span><h2>{t.calls}</h2></div>
        <Badge color="blue" variant="light">{message(calls.length === 1 ? t.oneRecord : t.recordCount, { count: String(calls.length) })}</Badge>
      </header>
      <div className="calls-view__list">
        {calls.length === 0 && <EmptyState className="session-view-empty">No Calls recorded for this Session.</EmptyState>}
        {calls.map((call) => <CallTimelineItem client={client} actionPending={action.isPending} call={call} key={call.call_id} onAction={(routeId, body) => action.mutate({ routeId, callId: call.call_id, body })} />)}
      </div>
      {action.error !== null && <ErrorDetail error={normalizeError(action.error)} />}
    </section>
  )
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
  return <LoadingState className="session-view-empty">Loading {label}...</LoadingState>
}
