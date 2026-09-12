import type { ApiResponse, LensApiClient } from '@lens/api-client'
import type {
  AgentDetail,
  AgentSummary,
  CapabilityAssignmentSummary,
  ConfigOptions,
  LoadedCapabilitySummary,
  MessageDocument,
  Page,
  PendingMessageSummary,
  RunSummary,
  WireRecord
} from '@lens/contracts-types'
import { ActionIcon, Button, Input, NativeSelect, Textarea, Tooltip, UnstyledButton } from '@mantine/core'
import { ArrowDown, ArrowUp, Ban, Bot, Pencil, Plus, RotateCcw, Save, Send, Share2, Trash2 } from 'lucide-react'
import type { UseQueryResult } from '@tanstack/react-query'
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
import { useProjectWorkspaces } from './project-list.js'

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
  const configOptionsQuery = useOperationQuery<ConfigOptions>(client, 'CORE-15', {}, {}, activeAgentId.length > 0)
  const pendingQuery = useOperationQuery<Page<PendingMessageSummary>>(
    client, 'CORE-26', { agent_id: activeAgentId }, { limit: 100 }, activeAgentId.length > 0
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
                <Fact label="Workspace" value={compactId(value.agent.workspace_id ?? 'Project default')} />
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

        {agentQuery.data !== undefined && (
          <AgentEditor
            agent={agentQuery.data.data.agent}
            active={agentQuery.data.data.active_run !== null}
            client={client}
            options={configOptionsQuery.data?.data}
          />
        )}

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
        <PendingMessageQueue
          agentId={activeAgentId}
          client={client}
          pendingRevision={agentQuery.data?.data.session.pending_revision ?? null}
          query={pendingQuery}
        />
        <PendingMessageLookup client={client} />
      </div>
    </ResizableSplit>
  )
}

function AgentEditor({
  active,
  agent,
  client,
  options
}: {
  readonly active: boolean
  readonly agent: AgentSummary
  readonly client: LensApiClient
  readonly options: ConfigOptions | undefined
}) {
  const [name, setName] = useState(agent.name)
  const [modelReference, setModelReference] = useState(agent.model_reference)
  const [reasoningEffort, setReasoningEffort] = useState(agent.model_reasoning_effort)
  const [policyPreset, setPolicyPreset] = useState(agent.policy_preset)
  const [workspaceId, setWorkspaceId] = useState(agent.workspace_id ?? '')
  const mutation = useOperationMutation(client)
  const workspacesQuery = useProjectWorkspaces(client, agent.project_id)
  const workspaces = workspacesQuery.data?.data.items ?? []

  useEffect(() => {
    setName(agent.name)
    setModelReference(agent.model_reference)
    setReasoningEffort(agent.model_reasoning_effort)
    setPolicyPreset(agent.policy_preset)
    setWorkspaceId(agent.workspace_id ?? '')
  }, [agent.agent_id, agent.revision])

  const modelOptions = uniqueOptions([
    agent.model_reference,
    ...(options?.models?.map((model) => model.model_reference) ?? [])
  ])
  const selectedModel = options?.models?.find((model) => model.model_reference === modelReference)
  const reasoningOptions = uniqueOptions([
    agent.model_reasoning_effort,
    ...(selectedModel?.allowed_reasoning_efforts ?? [])
  ])
  const policyOptions = uniqueOptions([
    agent.policy_preset,
    ...(options?.policy_presets?.map((preset) => preset.name) ?? [])
  ])

  return (
    <section className="operation-card operation-card--wide">
      <header>
        <div>
          <h3><Pencil size={15} /> Agent metadata</h3>
          <p>{active ? 'The Agent is busy. Metadata changes are available when its Run is terminal.' : 'CORE-25 updates metadata with Agent revision CAS.'}</p>
        </div>
        {active && <span className="operation-status operation-status--warning">busy</span>}
      </header>
      <form className="inline-form" onSubmit={(event) => {
        event.preventDefault()
        const nextName = name.trim()
        if (active || mutation.isPending || nextName.length === 0) return
        mutation.mutate({
          routeId: 'CORE-25',
          path: { agent_id: agent.agent_id },
          body: {
            expected_revision: agent.revision,
            name: nextName,
            model_reference: modelReference,
            model_reasoning_effort: reasoningEffort,
            policy_preset: policyPreset,
            workspace_id: workspaceId.length === 0 ? null : workspaceId
          }
        })
      }}>
        <label><span>Name</span><Input disabled={active} onChange={(event) => setName(event.target.value)} required value={name} /></label>
        <label><span>Model reference</span>
          <NativeSelect disabled={active} onChange={(event) => {
            const nextModelReference = event.target.value
            setModelReference(nextModelReference)
            const nextModel = options?.models?.find((model) => model.model_reference === nextModelReference)
            if (nextModel !== undefined) setReasoningEffort(nextModel.default_reasoning_effort)
          }} value={modelReference}>
            {modelOptions.map((value) => <option key={value} value={value}>{value}</option>)}
          </NativeSelect>
        </label>
        <label><span>Reasoning effort</span>
          <NativeSelect disabled={active} onChange={(event) => setReasoningEffort(event.target.value)} value={reasoningEffort}>
            {reasoningOptions.map((value) => <option key={value} value={value}>{value}</option>)}
          </NativeSelect>
        </label>
        <label><span>Policy preset</span>
          <NativeSelect disabled={active} onChange={(event) => setPolicyPreset(event.target.value)} value={policyPreset}>
            {policyOptions.map((value) => <option key={value} value={value}>{value}</option>)}
          </NativeSelect>
        </label>
        <label><span>Workspace</span>
          <NativeSelect disabled={active || workspacesQuery.isPending} onChange={(event) => setWorkspaceId(event.target.value)} value={workspaceId}>
            <option value="">Project default</option>
            {workspaces.map((workspace) => <option key={workspace.workspace_id} value={workspace.workspace_id}>{workspace.name}{workspace.is_default ? ' · default' : ''}</option>)}
          </NativeSelect>
        </label>
        <div className="action-row">
          <Button disabled={active || mutation.isPending || name.trim().length === 0} leftSection={<Save size={14} />} type="submit">Save metadata</Button>
          <span className="settings-note">Revision {agent.revision}</span>
        </div>
      </form>
      {mutation.error !== null && <ErrorDetail error={normalizeError(mutation.error)} />}
    </section>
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

function PendingMessageQueue({
  agentId,
  client,
  pendingRevision,
  query
}: {
  readonly agentId: string
  readonly client: LensApiClient
  readonly pendingRevision: number | null
  readonly query: UseQueryResult<ApiResponse<Page<PendingMessageSummary>>, Error>
}) {
  const items = query.data?.data.items ?? []
  const [selectedId, setSelectedId] = useState('')
  const selected = items.find((item) => item.pending_message_id === selectedId) ?? items[0] ?? null
  const messageQuery = useOperationQuery<MessageDocument>(
    client,
    'MSG-01',
    { message_id: selected?.message_id ?? '' },
    {},
    selected !== null
  )
  const [text, setText] = useState('')
  const action = useOperationMutation(client)

  useEffect(() => {
    if (selected !== null && selected.pending_message_id !== selectedId) setSelectedId(selected.pending_message_id)
  }, [selected, selectedId])
  useEffect(() => {
    const message = messageQuery.data?.data
    if (message !== undefined) setText(message.body_text)
  }, [messageQuery.data?.data.message_id, messageQuery.data?.data.revision])

  const canReorder = pendingRevision !== null && query.data?.data.next_cursor === null
  const move = (index: number, offset: -1 | 1): void => {
    if (!canReorder || pendingRevision === null) return
    const next = items.map((item) => item.pending_message_id)
    const target = index + offset
    if (target < 0 || target >= next.length) return
    const current = next[index]
    const replacement = next[target]
    if (current === undefined || replacement === undefined) return
    next[index] = replacement
    next[target] = current
    action.mutate({
      routeId: 'CORE-29',
      path: { agent_id: agentId },
      body: { expected_pending_revision: pendingRevision, ordered_pending_message_ids: next }
    })
  }

  return (
    <section className="operation-card operation-card--wide">
      <header>
        <div>
          <h3><ArrowDown size={15} /> Pending Message queue</h3>
          <p>CORE-26..29 manage FIFO messages before they enter Full Context. Collection revision {pendingRevision ?? '—'}.</p>
        </div>
        <span className="operation-status operation-status--info">{items.length} queued</span>
      </header>
      {query.isPending && <p className="settings-note">Loading Pending Messages...</p>}
      {query.error !== null && <ErrorDetail error={normalizeError(query.error)} />}
      {!query.isPending && items.length === 0 && <EmptyState>No Pending Messages for this Agent.</EmptyState>}
      {items.length > 0 && (
        <div className="pending-message-queue">
          <ol className="pending-message-list">
            {items.map((item, index) => (
              <li className={item.pending_message_id === selected?.pending_message_id ? 'pending-message-row is-active' : 'pending-message-row'} key={item.pending_message_id}>
                <UnstyledButton className="pending-message-row__select" onClick={() => setSelectedId(item.pending_message_id)} type="button">
                  <strong>#{item.pending_seq}</strong>
                  <span>{compactId(item.pending_message_id)}</span>
                  <code>{compactId(item.message_id)}</code>
                </UnstyledButton>
                <div className="pending-message-row__actions">
                  <Tooltip label="Move earlier">
                    <ActionIcon aria-label="Move Pending Message earlier" disabled={!canReorder || index === 0 || action.isPending} onClick={() => move(index, -1)} variant="subtle">
                      <ArrowUp size={14} />
                    </ActionIcon>
                  </Tooltip>
                  <Tooltip label="Move later">
                    <ActionIcon aria-label="Move Pending Message later" disabled={!canReorder || index === items.length - 1 || action.isPending} onClick={() => move(index, 1)} variant="subtle">
                      <ArrowDown size={14} />
                    </ActionIcon>
                  </Tooltip>
                  <Tooltip label="Cancel Pending Message">
                    <ActionIcon aria-label="Cancel Pending Message" color="red" disabled={action.isPending} onClick={() => action.mutate({
                      routeId: 'CORE-28',
                      path: { pending_message_id: item.pending_message_id },
                      query: { expected_revision: String(item.revision) }
                    })} variant="subtle">
                      <Trash2 size={14} />
                    </ActionIcon>
                  </Tooltip>
                </div>
              </li>
            ))}
          </ol>
          {query.data?.data.next_cursor !== null && <p className="settings-note">This page is not complete, so reordering is disabled. Use the API Console with the opaque cursor to inspect later items.</p>}
        </div>
      )}
      {selected !== null && (
        <div className="pending-message-editor">
          <div className="pending-message-editor__heading">
            <div><strong>Edit user Pending Message</strong><span>{compactId(selected.pending_message_id)}</span></div>
            <span>Object revision {selected.revision}</span>
          </div>
          {messageQuery.isPending && <p className="settings-note">Loading message body...</p>}
          {messageQuery.error !== null && <ErrorDetail error={normalizeError(messageQuery.error)} />}
          {messageQuery.data !== undefined && (
            <form className="inline-form" onSubmit={(event) => {
              event.preventDefault()
              if (messageQuery.data?.data.origin !== 'user' || action.isPending || text.trim().length === 0) return
              action.mutate({
                routeId: 'CORE-27',
                path: { pending_message_id: selected.pending_message_id },
                body: { text, expected_revision: selected.revision }
              })
            }}>
              <label><span>Message text</span><Textarea disabled={messageQuery.data.data.origin !== 'user'} minRows={3} onChange={(event) => setText(event.target.value)} value={text} /></label>
              <div className="action-row">
                <Button disabled={action.isPending || messageQuery.data.data.origin !== 'user' || text.trim().length === 0} leftSection={<Save size={14} />} type="submit">Save message</Button>
                {messageQuery.data.data.origin !== 'user' && <span className="settings-note">Only user-origin Pending Messages can be edited.</span>}
              </div>
            </form>
          )}
        </div>
      )}
      {action.error !== null && <ErrorDetail error={normalizeError(action.error)} />}
    </section>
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

function uniqueOptions(values: readonly (string | null)[]): readonly string[] {
  return [...new Set(values.filter((value): value is string => value !== null && value.length > 0))]
}
