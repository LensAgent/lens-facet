import type { LensApiClient } from '@lens/api-client'
import type { Page, SessionSnapshot, SessionTimelineEntry } from '@lens/contracts-types'
import { connectionStore, queryKeys } from '@lens/domain'
import { Badge, Button, Code, Input, NativeSelect, SegmentedControl, Tabs, Tooltip } from '@mantine/core'
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Braces, CircleDot, ListTree, Users } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useStore } from 'zustand'
import { AgentsPanel } from './AgentsPanel.js'
import { callUiStateStore } from './call-ui-state.js'
import { CallTimelineItem, type CallActionRoute } from './ChatView.js'
import { ContextPanel } from './ContextPanel.js'
import { normalizeError, useOperationQuery, requireRoute } from './OperationsPrimitives.js'
import { Disclosure, EmptyState, LoadingState } from './presentation.js'
import { newestRuns } from './run-history.js'
import { ErrorDetail } from './RouteRunner.js'

export type SessionTab = 'chat' | 'activity' | 'context' | 'agents'

export function sessionTabIds(tab: SessionTab): { readonly tabId: string; readonly panelId: string } {
  return { tabId: `session-tab-${tab}`, panelId: `session-tabpanel-${tab}` }
}

const SESSION_TABS: ReadonlyArray<{ readonly id: SessionTab; readonly icon: LucideIcon; readonly label: string; readonly hint: string }> = [
  { id: 'chat', icon: CircleDot, label: 'Chat', hint: 'Conversation' },
  { id: 'activity', icon: ListTree, label: 'Activity', hint: 'Messages, Runs and Calls' },
  { id: 'context', icon: Braces, label: 'Context', hint: 'Full context' },
  { id: 'agents', icon: Users, label: 'Agents', hint: 'Agent tree' }
]

export function SessionTabBar({ activeTab, onChange }: { readonly activeTab: SessionTab; readonly onChange: (tab: SessionTab) => void }) {
  return (
    <div className="session-tabs">
      <Tabs className="session-tabs-root" onChange={(value) => value !== null && onChange(value as SessionTab)} value={activeTab}>
        <Tabs.List aria-label="Session views">
          {SESSION_TABS.map(({ id, icon: Icon, label, hint }) => (
            <Tooltip key={id} label={hint}>
              <Tabs.Tab
                aria-controls={sessionTabIds(id).panelId}
                id={sessionTabIds(id).tabId}
                leftSection={<Icon size={15} />}
                value={id}
              >
                {label}
              </Tabs.Tab>
            </Tooltip>
          ))}
        </Tabs.List>
      </Tabs>
    </div>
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
  if (tab === 'activity') return <SessionActivity client={client} sessionId={sessionId} />
  if (tab === 'context') {
    return activeAgentId === null
      ? <EmptyState className="session-view-empty">Select an Agent to inspect Context.</EmptyState>
      : <ContextPanel client={client} agentId={activeAgentId} />
  }
  return <AgentsPanel client={client} sessionId={sessionId} />
}

type ActivityFilter = 'all' | 'messages' | 'runs' | 'calls'

function SessionActivity({ client, sessionId }: { readonly client: LensApiClient; readonly sessionId: string }) {
  const [filter, setFilter] = useState<ActivityFilter>('all')
  return (
    <section className="session-activity-view">
      <header className="session-activity-view__toolbar">
        <div><span className="eyebrow">Session history</span><h2>Activity</h2></div>
        <SegmentedControl
          aria-label="Activity filter"
          data={[
            { value: 'all', label: 'All' },
            { value: 'messages', label: 'Messages' },
            { value: 'runs', label: 'Runs' },
            { value: 'calls', label: 'Calls' }
          ]}
          onChange={(value) => setFilter(value as ActivityFilter)}
          value={filter}
        />
      </header>
      {filter === 'all' && <TraceInspector client={client} sessionId={sessionId} />}
      {filter === 'messages' && <SessionTimelineInspector client={client} sessionId={sessionId} />}
      {filter === 'runs' && <RunsInspector client={client} sessionId={sessionId} />}
      {filter === 'calls' && <CallsInspector client={client} sessionId={sessionId} />}
    </section>
  )
}

function useSessionSnapshot(client: LensApiClient, sessionId: string) {
  return useOperationQuery<SessionSnapshot>(client, 'SES-07', { session_id: sessionId })
}

function SessionTimelineInspector({ client, sessionId }: { readonly client: LensApiClient; readonly sessionId: string }) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const [agentId, setAgentId] = useState('')
  const [role, setRole] = useState<'all' | SessionTimelineEntry['role']>('all')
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
  const entries = query.data?.pages.flatMap((page) => page.data.items) ?? []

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
          <article className="session-timeline-entry" key={entry.message_id}>
            <div className="session-timeline-entry__meta">
              <Badge color={entry.role === 'user' ? 'blue' : entry.role === 'assistant' ? 'green' : 'gray'} variant="light">{entry.role}</Badge>
              <strong>{entry.agent_name}</strong>
              {entry.parent_agent_id !== null && <span>subagent</span>}
              <time>{new Date(entry.created_at).toLocaleString()}</time>
            </div>
            <p className="session-timeline-entry__body">{entry.body_text}</p>
            {entry.structured !== null && <Disclosure label="Structured content"><pre className="operation-data">{JSON.stringify(entry.structured, null, 2)}</pre></Disclosure>}
            <TechnicalDetails items={[['Message', entry.message_id]]} />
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
  const runs = newestRuns(snapshot.runs)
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
                </div>
                <div className="trace-run__meta">
                  <span>{run.initial_step_pending ? 'Initial step pending' : `${runSteps.length} step${runSteps.length === 1 ? '' : 's'}`}</span>
                  <span>{new Date(run.created_at).toLocaleString()}</span>
                </div>
              </header>
              <TechnicalDetails items={[
                ['Run', run.run_id],
                ...(run.error_code === null ? [] : [['Error', run.error_code] as const])
              ]} />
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
                    </header>
                    <div className="trace-step__facts">
                      <span>{step.stream_closed ? 'Stream closed' : 'Streaming'}</span>
                      {step.error_code !== null && <span className="trace-step__error">Failed</span>}
                      <span>{(callsByStep.get(step.step_id) ?? []).length} Calls</span>
                    </div>
                    <TechnicalDetails items={[
                      ['Step', step.step_id],
                      ...(step.error_code === null ? [] : [['Error', step.error_code] as const])
                    ]} />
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
  if (snapshot === undefined || snapshot.runs.length === 0) return <EmptyState className="session-view-empty">No Runs recorded for this Session.</EmptyState>
  const agentNames = new Map(snapshot.agents.map((agent) => [agent.agent_id, agent.name]))
  const runtimeAgents = new Map(snapshot.agent_sessions.map((runtime) => [runtime.agent_session_id, runtime.agent_id]))
  return (
    <section className="session-record-view">
      <header className="session-record-view__header">
        <div><span className="eyebrow">Session history</span><h2>Runs</h2></div>
        <Badge color="blue" variant="light">{snapshot.runs.length} records</Badge>
      </header>
      <div className="session-record-list">
        {newestRuns(snapshot.runs).map((run) => (
          <article className="session-record" key={run.run_id}>
            <div className="session-record__leading"><span className={`run-status run-status--${run.status.toLowerCase()}`} /><div><strong>{run.status}</strong><span>{agentNames.get(runtimeAgents.get(run.agent_session_id) ?? '') ?? 'Agent'}</span></div></div>
            <time>{new Date(run.created_at).toLocaleString()}</time>
            <TechnicalDetails items={[
              ['Run', run.run_id],
              ...(run.error_code === null ? [] : [['Error', run.error_code] as const])
            ]} />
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
        <div><span className="eyebrow">Session actions</span><h2>Calls</h2></div>
        <Badge color="blue" variant="light">{calls.length} records</Badge>
      </header>
      <div className="calls-view__list">
        {calls.length === 0 && <EmptyState className="session-view-empty">No Calls recorded for this Session.</EmptyState>}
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
    onSuccess: (_response, input) => {
      if (input.routeId === 'CALL-07') callUiStateStore.clear(input.callId)
      void queryClient.invalidateQueries()
    }
  })
}

function TraceMetric({ label, value }: { readonly label: string; readonly value: number }) {
  return <div><strong>{value}</strong><span>{label}</span></div>
}

function TechnicalDetails({ items }: { readonly items: ReadonlyArray<readonly [string, string | number]> }) {
  return (
    <details className="technical-details">
      <summary>Technical details</summary>
      <dl className="technical-details__facts">
        {items.map(([label, value]) => <div key={label}><dt>{label}</dt><dd><Code>{value}</Code></dd></div>)}
      </dl>
    </details>
  )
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
