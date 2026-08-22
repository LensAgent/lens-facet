import { LensApiError, ROUTE_BY_ID, type LensApiClient, type RouteDefinition } from '@lens/api-client'
import type { AgentSummary, CapabilityAssignmentSummary, LoadedCapabilitySummary, Page } from '@lens/contracts-types'
import { connectionStore, queryKeys } from '@lens/domain'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, Plus, RefreshCw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useStore } from 'zustand'
import { ErrorDetail } from './RouteRunner.js'

/**
 * Session-scoped Agents & Subagents viewer, with real Capability editing.
 * `taskId` is a compatibility scope until the Session Agent route is available.
 *
 * List: `TASK-04` with no `parent_agent_id` query param returns **all** Agents in
 * the Task (root and sub), not just roots — confirmed in
 * `apps/server/src/modules/store/store.ts:4839-4844` (`taskAgents()` only adds the
 * `parent_agent_id = ?` clause when the parameter is explicitly provided). The tree
 * is built client-side from `parent_agent_id`/`subagent_list`.
 *
 * Editing scope, confirmed against real backend source (not assumed):
 * - `model_reference`, `model_reasoning_effort`, `policy_preset` are stored per-Agent
 *   but are set once at creation and have **no** edit Route anywhere in the backend
 *   (the only `PATCH`/`PUT` Routes in the whole server are Config and Context
 *   item/override) — shown read-only here.
 * - `contextStrategy`/`providerRouting` are **not per-Agent data at all** (no such
 *   columns on the `agents` table) — they are global per-Role settings in
 *   `config/lens.jsonc`, editable in Settings → Models instead.
 * - Capabilities are the one real per-Agent edit path: `AG-06` (refresh the
 *   Assigned set from current Role config), `AG-07`/`AG-08` (load/unload within
 *   the Assigned set), all CAS-guarded by `expected_agent_revision`.
 */
export function AgentsPanel({ client, taskId }: { readonly client: LensApiClient; readonly taskId: string }) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const identity = client.identity.clientId
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const query = useQuery({
    queryKey: queryKeys.route(identity, 'TASK-04', { task_id: taskId }, { limit: 200 }),
    queryFn: async ({ signal }) => client.request<Page<AgentSummary>>({
      route: requireRoute('TASK-04'),
      path: { task_id: taskId },
      query: { limit: 200 },
      signal
    }),
    enabled: phase === 'synced',
    meta: { readRoute: `/api/v1/tasks/${taskId}/agents` }
  })

  const agents = query.data?.data.items ?? []
  const byParent = useMemo(() => {
    const map = new Map<string | null, AgentSummary[]>()
    for (const agent of agents) {
      const list = map.get(agent.parent_agent_id) ?? []
      list.push(agent)
      map.set(agent.parent_agent_id, list)
    }
    return map
  }, [agents])
  const selected = agents.find((agent) => agent.agent_id === selectedId) ?? null

  return (
    <div className="context-panel">
      <div className="context-panel__list">
        {query.isPending && <div className="empty-state">Loading agents…</div>}
        {query.error !== null && <ErrorDetail error={normalizeError(query.error)} />}
        {!query.isPending && agents.length === 0 && <div className="empty-state">No Agents in this Session yet.</div>}
        <ul className="context-item-list agent-tree">
          <AgentTreeLevel byParent={byParent} parentId={null} selectedId={selectedId} onSelect={setSelectedId} />
        </ul>
      </div>
      <div className="context-panel__detail">
        {selected === null
          ? <div className="empty-state">Select an Agent to view its details and Capabilities.</div>
          : (
            <div className="session-agent-management">
              <AgentDetailView key={selected.agent_id} client={client} agent={selected} />
              <SubagentCreatePanel client={client} parentAgentId={selected.agent_id} />
            </div>
          )}
      </div>
    </div>
  )
}

function SubagentCreatePanel({ client, parentAgentId }: { readonly client: LensApiClient; readonly parentAgentId: string }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [forkContext, setForkContext] = useState<'none' | 'compact' | 'full'>('none')
  const [initialMessage, setInitialMessage] = useState('')
  const create = useMutation({
    mutationFn: async () => client.request({
      route: requireRoute('CORE-10'),
      path: { agent_id: parentAgentId },
      body: {
        name: name.trim(),
        fork_context: forkContext,
        ...(forkContext === 'none' && initialMessage.trim().length > 0 ? { initial_message: initialMessage.trim() } : {})
      },
      idempotencyKey: crypto.randomUUID()
    }),
    onSuccess: () => {
      setName('')
      setInitialMessage('')
      void queryClient.invalidateQueries()
    }
  })

  return (
    <section className="session-agent-create">
      <header>
        <div>
          <strong>Create Subagent</strong>
          <p>Attach a child Agent to the selected Session.</p>
        </div>
      </header>
      <form className="inline-form" onSubmit={(event) => {
        event.preventDefault()
        if (name.trim().length === 0 || create.isPending) return
        create.mutate()
      }}>
        <label><span>Name</span><input required value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label>
          <span>Fork context</span>
          <select value={forkContext} onChange={(event) => setForkContext(event.target.value as typeof forkContext)}>
            <option value="none">None</option>
            <option value="compact">Compact</option>
            <option value="full">Full</option>
          </select>
        </label>
        {forkContext === 'none' && <label><span>Initial message</span><textarea rows={2} value={initialMessage} onChange={(event) => setInitialMessage(event.target.value)} /></label>}
        <div className="action-row">
          <button className="button button--primary" disabled={create.isPending || name.trim().length === 0} type="submit">
            <Plus size={14} /> {create.isPending ? 'Creating...' : 'Create Subagent'}
          </button>
        </div>
      </form>
      {create.error !== null && <ErrorDetail error={normalizeError(create.error)} />}
    </section>
  )
}

function AgentTreeLevel({
  byParent,
  parentId,
  selectedId,
  onSelect
}: {
  readonly byParent: ReadonlyMap<string | null, readonly AgentSummary[]>
  readonly parentId: string | null
  readonly selectedId: string | null
  readonly onSelect: (id: string) => void
}) {
  const children = byParent.get(parentId) ?? []
  if (children.length === 0) return null
  return (
    <>
      {children.map((agent) => (
        <li key={agent.agent_id}>
          <button
            type="button"
            className={agent.agent_id === selectedId ? 'context-item-row is-active' : 'context-item-row'}
            onClick={() => onSelect(agent.agent_id)}
          >
            <Bot size={13} />
            <span className="agent-tree__name">{agent.name}</span>
            {agent.is_subagent && <span className="status-chip status-chip--info">subagent</span>}
          </button>
          {agent.subagent_list.length > 0 && (
            <ul className="context-item-list agent-tree__children">
              <AgentTreeLevel byParent={byParent} parentId={agent.agent_id} selectedId={selectedId} onSelect={onSelect} />
            </ul>
          )}
        </li>
      ))}
    </>
  )
}

function AgentDetailView({ client, agent }: { readonly client: LensApiClient; readonly agent: AgentSummary }) {
  const identity = client.identity.clientId
  const queryClient = useQueryClient()

  const assignedQuery = useQuery({
    queryKey: queryKeys.route(identity, 'AG-05', { agent_id: agent.agent_id }, { limit: 100, view: 'assigned' }),
    queryFn: async ({ signal }) => client.request<Page<CapabilityAssignmentSummary>>({
      route: requireRoute('AG-05'),
      path: { agent_id: agent.agent_id },
      query: { limit: 100, view: 'assigned' },
      signal
    }),
    meta: { readRoute: `/api/v1/agents/${agent.agent_id}/capabilities` }
  })
  const loadedQuery = useQuery({
    queryKey: queryKeys.route(identity, 'AG-05', { agent_id: agent.agent_id }, { limit: 100, view: 'loaded' }),
    queryFn: async ({ signal }) => client.request<Page<LoadedCapabilitySummary>>({
      route: requireRoute('AG-05'),
      path: { agent_id: agent.agent_id },
      query: { limit: 100, view: 'loaded' },
      signal
    }),
    meta: { readRoute: `/api/v1/agents/${agent.agent_id}/capabilities` }
  })

  const assigned = assignedQuery.data?.data.items ?? []
  const loadedIds = new Set((loadedQuery.data?.data.items ?? []).map((item) => item.capability_id))

  const toggle = useMutation({
    mutationFn: async ({ capabilityId, load }: { readonly capabilityId: string; readonly load: boolean }) => client.request({
      route: requireRoute(load ? 'AG-07' : 'AG-08'),
      path: { agent_id: agent.agent_id },
      body: { capability_ids: [capabilityId], expected_agent_revision: agent.revision }
    }),
    onSuccess: () => void queryClient.invalidateQueries()
  })

  const refresh = useMutation({
    mutationFn: async () => client.request({
      route: requireRoute('AG-06'),
      path: { agent_id: agent.agent_id },
      body: { expected_agent_revision: agent.revision }
    }),
    onSuccess: () => void queryClient.invalidateQueries()
  })

  return (
    <div className="context-detail">
      <header>
        <div>
          <strong>{agent.name}</strong>
          <code>{agent.agent_id}</code>
        </div>
        <span className={`status-chip status-chip--${agent.is_subagent ? 'info' : 'ok'}`}>
          {agent.is_subagent ? 'Subagent' : 'Root Agent'}
        </span>
      </header>
      <dl className="context-detail__facts">
        <div><dt>Model</dt><dd><code>{agent.model_reference}</code></dd></div>
        <div><dt>Reasoning effort</dt><dd>{agent.model_reasoning_effort}</dd></div>
        <div><dt>Policy preset</dt><dd>{agent.policy_preset}</dd></div>
        <div><dt>Revision</dt><dd>{agent.revision}</dd></div>
      </dl>
      <p className="settings-note">
        Model, reasoning effort and Policy preset are fixed when the Agent is created — there is no
        backend Route to edit them afterward. Context strategy and Provider routing are not
        per-Agent settings at all; they are global Role config, editable in Settings → Models.
      </p>

      <div className="agent-capabilities">
        <header>
          <h3>Capabilities</h3>
          <button type="button" className="button" disabled={refresh.isPending} onClick={() => refresh.mutate()}>
            <RefreshCw size={14} className={refresh.isPending ? 'spin' : ''} /> Refresh assignment
          </button>
        </header>
        {refresh.error !== null && <ErrorDetail error={normalizeError(refresh.error)} />}
        {(assignedQuery.isPending || loadedQuery.isPending) && <div className="empty-state">Loading capabilities…</div>}
        {assignedQuery.error !== null && <ErrorDetail error={normalizeError(assignedQuery.error)} />}
        {!assignedQuery.isPending && assignedQuery.error === null && assigned.length === 0 && (
          <div className="empty-state">No Capabilities are assigned to this Agent.</div>
        )}
        <ul className="agent-capability-list">
          {assigned.map((item) => {
            const loaded = loadedIds.has(item.capability_id)
            return (
              <li key={item.capability_id} className="agent-capability-row">
                <div>
                  <strong>{item.capability_id}</strong>
                  <span>{item.load_mode}</span>
                </div>
                <button
                  type="button"
                  className={loaded ? 'button button--primary' : 'button'}
                  disabled={toggle.isPending}
                  onClick={() => toggle.mutate({ capabilityId: item.capability_id, load: !loaded })}
                >
                  {loaded ? 'Loaded · Unload' : 'Not loaded · Load'}
                </button>
              </li>
            )
          })}
        </ul>
        {toggle.error !== null && <ErrorDetail error={normalizeError(toggle.error)} />}
      </div>
    </div>
  )
}

function requireRoute(id: string): RouteDefinition {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return route
}

function normalizeError(error: unknown): LensApiError {
  if (error instanceof LensApiError) return error
  return new LensApiError({ message: error instanceof Error ? error.message : 'The operation failed.' })
}
