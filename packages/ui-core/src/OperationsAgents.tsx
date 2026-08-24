import type { LensApiClient } from '@lens/api-client'
import type {
  AgentDetail,
  AgentSummary,
  CapabilityAssignmentSummary,
  LoadedCapabilitySummary,
  Page,
  RunSummary,
  WireRecord
} from '@lens/contracts-types'
import { Button, Input, NativeSelect, Textarea } from '@mantine/core'
import { Ban, Bot, Plus, RotateCcw, Send, Share2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { EmptyState } from './presentation.js'
import {
  compactId,
  fieldText,
  normalizeError,
  QueryCard,
  SelectionList,
  useOperationMutation,
  useOperationQuery
} from './OperationsPrimitives.js'
import { ErrorDetail } from './RouteRunner.js'
import { ResizableSplit } from './ResizableSplit.js'

export function OperationsAgents({
  client,
  defaultTaskId = ''
}: {
  readonly client: LensApiClient
  readonly defaultTaskId?: string
}) {
  const [taskId, setTaskId] = useState(defaultTaskId)
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null)
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)

  const validTask = taskId.trim().length > 0
  const agentsQuery = useOperationQuery<Page<AgentSummary>>(
    client, 'TASK-04', { task_id: taskId.trim() }, { limit: 200 }, validTask
  )
  const agents = agentsQuery.data?.data.items ?? []
  const activeAgentId = selectedAgentId !== null && agents.some((agent) => agent.agent_id === selectedAgentId)
    ? selectedAgentId
    : (agents[0]?.agent_id ?? '')

  const agentQuery = useOperationQuery<AgentDetail>(
    client, 'AG-01', { agent_id: activeAgentId }, {}, activeAgentId.length > 0
  )
  const runsQuery = useOperationQuery<Page<RunSummary>>(
    client, 'HIST-01', { agent_id: activeAgentId }, { limit: 100 }, activeAgentId.length > 0
  )
  const runs = runsQuery.data?.data.items ?? []
  const selectedRun = runs.find((run) => run.run_id === selectedRunId) ?? runs[0] ?? null
  const assignedQuery = useOperationQuery<Page<CapabilityAssignmentSummary>>(
    client, 'AG-05', { agent_id: activeAgentId }, { limit: 100, view: 'assigned' }, activeAgentId.length > 0
  )
  const loadedQuery = useOperationQuery<Page<LoadedCapabilitySummary>>(
    client, 'AG-05', { agent_id: activeAgentId }, { limit: 100, view: 'loaded' }, activeAgentId.length > 0
  )
  const action = useOperationMutation(client)

  useEffect(() => setTaskId(defaultTaskId), [defaultTaskId])

  return (
    <ResizableSplit className="operations-panel operations-panel--split" initialSize={336} maxSize={544} minSize={288} storageKey="operations-agents">
      <section className="operation-card operation-card--wide">
        <header><div><h3>Agents and Subagents</h3><p>Operate Runs, Capabilities, Subagents and pending Messages.</p></div></header>
        <form className="operation-toolbar" onSubmit={(event) => event.preventDefault()}>
          <label><span>Task ID</span><Input onChange={(event) => setTaskId(event.target.value)} placeholder="task:…" value={taskId} /></label>
        </form>
        {!validTask && <EmptyState>Enter a Task ID.</EmptyState>}
        {agentsQuery.error !== null && <ErrorDetail error={normalizeError(agentsQuery.error)} />}
        <SelectionList
          emptyLabel={validTask ? 'No Agents loaded.' : 'Enter a Task first.'}
          getId={(item) => item.agent_id}
          getTitle={(item) => `${item.name}${item.is_subagent ? ' · subagent' : ''}`}
          items={agents}
          onSelect={setSelectedAgentId}
          selectedId={activeAgentId || null}
          title="Agents"
        />
      </section>

      <div className="operation-stack">
        <QueryCard query={agentQuery} subtitle={compactId(activeAgentId)} title="Agent">
          {(value) => (
            <>
              <dl className="fact-grid">
                <Fact label="Model" value={value.agent.model_reference} />
                <Fact label="Policy" value={value.agent.policy_preset} />
                <Fact label="Context revision" value={String(value.session.context_revision)} />
                <Fact label="Active Run" value={compactId(value.active_run?.run_id ?? '—')} />
              </dl>
              <div className="action-row">
                <Button
                  variant="default"
                  disabled={action.isPending || value.active_run === null || !['READY', 'RUNNING', 'WAITING'].includes(value.active_run.status)}
                  onClick={() => value.active_run !== null && action.mutate({
                    routeId: 'AG-03',
                    path: { agent_id: activeAgentId },
                    body: { run_id: value.active_run.run_id, expected_revision: value.active_run.revision }
                  })}
                  type="button"
                >
                  <Ban size={14} /> Cancel active Run
                </Button>
                <Button
                  variant="filled"
                  disabled={action.isPending || selectedRun?.status !== 'FAILED'}
                  onClick={() => selectedRun !== null && action.mutate({
                    routeId: 'AG-04',
                    path: { agent_id: activeAgentId },
                    body: { failed_run_id: selectedRun.run_id, expected_failed_run_revision: selectedRun.revision }
                  })}
                  type="button"
                >
                  <RotateCcw size={14} /> Retry failed Run
                </Button>
              </div>
              {action.error !== null && <ErrorDetail error={normalizeError(action.error)} />}
            </>
          )}
        </QueryCard>

        <QueryCard query={runsQuery} subtitle={selectedRun === null ? undefined : `${selectedRun.status} · ${compactId(selectedRun.run_id)}`} title="Runs">
          {() => (
            <SelectionList
              emptyLabel="No Runs on this page."
              getId={(item) => fieldText(item.run_id)}
              getTitle={(item) => `${fieldText(item.status)} · ${new Date(fieldText(item.created_at)).toLocaleString()}`}
              items={runs}
              onSelect={setSelectedRunId}
              selectedId={selectedRun?.run_id ?? null}
              title="Runs"
            />
          )}
        </QueryCard>

        <SubagentForms client={client} agentId={activeAgentId} />
        <CapabilityControl
          client={client}
          agentId={activeAgentId}
          agentRevision={agentQuery.data?.data.agent.revision ?? null}
          assigned={assignedQuery.data?.data.items ?? []}
          loadedIds={new Set((loadedQuery.data?.data.items ?? []).map((item) => item.capability_id))}
        />
        <PendingMessageLookup client={client} />
      </div>
    </ResizableSplit>
  )
}

function SubagentForms({ client, agentId }: { readonly client: LensApiClient; readonly agentId: string }) {
  const [name, setName] = useState('')
  const [forkContext, setForkContext] = useState<'none' | 'compact' | 'full'>('none')
  const [initialMessage, setInitialMessage] = useState('')
  const [targetAgentId, setTargetAgentId] = useState('')
  const [message, setMessage] = useState('')
  const mutation = useOperationMutation(client)

  return (
    <>
    <section className="operation-card operation-card--wide">
      <header><div><h3><Bot size={15} /> Subagent operations</h3><p>Server-enforced Idempotency-Key mutations.</p></div></header>
      <form className="inline-form" onSubmit={(event) => {
        event.preventDefault()
        if (name.trim().length === 0) return
        mutation.mutate({
          routeId: 'CORE-10',
          idempotencyKey: crypto.randomUUID(),
          path: { agent_id: agentId },
          body: {
            fork_context: forkContext,
            name: name.trim(),
            ...(forkContext !== 'none' || initialMessage.trim().length === 0 ? {} : { initial_message: initialMessage.trim() })
          }
        })
      }}>
        <label><span>Name</span><Input onChange={(event) => setName(event.target.value)} required value={name} /></label>
        <label><span>Fork Context</span>
          <NativeSelect onChange={(event) => setForkContext(event.target.value as typeof forkContext)} value={forkContext}>
            <option value="none">none</option><option value="compact">compact</option><option value="full">full</option>
          </NativeSelect>
        </label>
        <label><span>Initial message for none</span><Textarea onChange={(event) => setInitialMessage(event.target.value)} rows={2} value={initialMessage} /></label>
        <div className="action-row"><Button variant="filled" disabled={mutation.isPending || agentId.length === 0} type="submit"><Plus size={14} /> Create</Button></div>
      </form>

      <form className="inline-form" onSubmit={(event) => {
        event.preventDefault()
        if (targetAgentId.trim().length === 0 || message.trim().length === 0) return
        mutation.mutate({
          routeId: 'CORE-11',
          idempotencyKey: crypto.randomUUID(),
          path: { agent_id: agentId },
          body: { target_agent_id: targetAgentId.trim(), message: message.trim() }
        })
      }}>
        <label><span>Target Subagent</span><Input onChange={(event) => setTargetAgentId(event.target.value)} required value={targetAgentId} /></label>
        <label><span>Copied Message</span><Textarea onChange={(event) => setMessage(event.target.value)} rows={3} value={message} /></label>
        <div className="action-row">
          <Button variant="default" disabled={mutation.isPending} type="submit"><Send size={14} /> Send unicast</Button>
          <Button
            variant="default"
            disabled={mutation.isPending || message.trim().length === 0}
            onClick={() => mutation.mutate({
              routeId: 'CORE-12',
              idempotencyKey: crypto.randomUUID(),
              path: { agent_id: agentId },
              body: { message: message.trim() }
            })}
            type="button"
          >
            <Share2 size={14} /> Broadcast
          </Button>
        </div>
      </form>
      {mutation.error !== null && <ErrorDetail error={normalizeError(mutation.error)} />}
    </section>
    </>
  )
}

function CapabilityControl({
  agentId,
  agentRevision,
  assigned,
  client,
  loadedIds
}: {
  readonly agentId: string
  readonly agentRevision: number | null
  readonly assigned: readonly CapabilityAssignmentSummary[]
  readonly client: LensApiClient
  readonly loadedIds: ReadonlySet<string>
}) {
  const [globalId, setGlobalId] = useState(assigned[0]?.capability_id ?? '')
  const assignment = useOperationQuery<WireRecord>(
    client, 'CORE-14', { agent_id: agentId, capability_id: globalId }, {}, agentId.length > 0 && globalId.length > 0
  )
  const detail = useOperationQuery<WireRecord>(client, 'CORE-13', { capability_id: globalId }, {}, globalId.length > 0)
  const action = useOperationMutation(client)

  return (
    <>
    <section className="operation-card operation-card--wide">
      <header><div><h3>Capabilities</h3><p>Inspect global and assignment-safe details, then load or unload.</p></div></header>
      <SelectionList
        emptyLabel="No assigned Capabilities."
        getId={(item) => item.capability_id}
        getTitle={(item) => `${item.capability_id}${loadedIds.has(item.capability_id) ? ' · loaded' : ''}`}
        items={assigned}
        onSelect={(id) => setGlobalId(id)}
        selectedId={globalId}
        title="Assigned capabilities"
      />
      <div className="action-row">
        <Button variant="filled" disabled={action.isPending || globalId.length === 0} onClick={() => action.mutate({
          routeId: 'AG-07', path: { agent_id: agentId }, body: { capability_ids: [globalId], expected_agent_revision: agentRevision }
        })} type="button">Load</Button>
        <Button variant="default" disabled={action.isPending || globalId.length === 0} onClick={() => action.mutate({
          routeId: 'AG-08', path: { agent_id: agentId }, body: { capability_ids: [globalId], expected_agent_revision: agentRevision }
        })} type="button">Unload</Button>
        <Button variant="default" disabled={action.isPending} onClick={() => action.mutate({
          routeId: 'AG-06', path: { agent_id: agentId }, body: { expected_agent_revision: agentRevision }
        })} type="button">Refresh assignment</Button>
      </div>
      {action.error !== null && <ErrorDetail error={normalizeError(action.error)} />}
    </section>
    <QueryCard query={detail} subtitle="CORE-13" title="Global safe detail" />
    <QueryCard query={assignment} subtitle="CORE-14" title="Assignment detail" />
    </>
  )
}

function PendingMessageLookup({ client }: { readonly client: LensApiClient }) {
  const [id, setId] = useState('')
  const query = useOperationQuery<WireRecord>(client, 'MSG-02', { pending_message_id: id.trim() }, {}, id.trim().length > 0)
  return (
    <>
    <section className="operation-card operation-card--wide">
      <header><div><h3>Pending Message</h3><p>Read a still-pending queue reference with MSG-02.</p></div></header>
      <form className="inline-form" onSubmit={(event) => event.preventDefault()}>
        <label><span>Pending Message ID</span><Input onChange={(event) => setId(event.target.value)} placeholder="pending_message:…" value={id} /></label>
      </form>
    </section>
      <QueryCard query={query} subtitle={id.trim().length === 0 ? 'Enter an ID.' : compactId(id.trim())} title="Lookup result">
        {(value) => <pre className="operation-data">{JSON.stringify(value, null, 2)}</pre>}
      </QueryCard>
    </>
  )
}

function Fact({ label, value }: { readonly label: string; readonly value: string }) {
  return <div><dt>{label}</dt><dd>{value}</dd></div>
}
