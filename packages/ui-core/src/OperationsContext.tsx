import type { LensApiClient } from '@lens/api-client'
import type { AgentDetail, BatchReadResponse, ConfigOptions, Page, WireRecord } from '@lens/contracts-types'
import { Button, Checkbox, Input, NativeSelect, Textarea } from '@mantine/core'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { EyeOff, GitBranch, RotateCcw, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { Disclosure, EmptyState } from './presentation.js'
import { ErrorDetail } from './RouteRunner.js'
import { ResizableSplit } from './ResizableSplit.js'
import {
  QueryCard,
  SelectionList,
  compactId,
  fieldText,
  normalizeError,
  parseIdList,
  requireRoute,
  useOperationQuery
} from './OperationsPrimitives.js'

type OverrideTarget = WireRecord & { readonly kind: string; readonly source_id: string }

const PROJECTION_STAGES = ['tool_result_budget', 'snip', 'microcompact', 'context_collapse'] as const

export function OperationsContext({
  client,
  defaultAgentId = ''
}: {
  readonly client: LensApiClient
  readonly defaultAgentId?: string
}) {
  const queryClient = useQueryClient()
  const [agentId, setAgentId] = useState(defaultAgentId)
  const [visibilityIds, setVisibilityIds] = useState('')
  const [visible, setVisible] = useState(true)
  const [orderedIds, setOrderedIds] = useState('')
  const [projectionStages, setProjectionStages] = useState<readonly string[]>([])
  const [forkGroupId, setForkGroupId] = useState('')
  const [forkName, setForkName] = useState('Forked Agent')
  const [forkModel, setForkModel] = useState('')
  const [forkEffort, setForkEffort] = useState('')
  const [targetGroupId, setTargetGroupId] = useState('')
  const [targetKind, setTargetKind] = useState<'agent' | 'message' | 'result'>('agent')
  const [targetKey, setTargetKey] = useState('')
  const [overrideBody, setOverrideBody] = useState('')
  const [editOverride, setEditOverride] = useState<{ readonly id: string; readonly revision: number; readonly text: string } | null>(null)
  const [selectedOverrideId, setSelectedOverrideId] = useState<string | null>(null)
  const [batchText, setBatchText] = useState('')

  const trimmedAgent = agentId.trim()
  const agentQuery = useOperationQuery<AgentDetail>(client, 'AG-01', { agent_id: trimmedAgent }, {}, trimmedAgent.length > 0)
  const contextRevision = agentQuery.data?.data.session.context_revision ?? null
  const optionsQuery = useOperationQuery<ConfigOptions>(client, 'CORE-15', {}, {}, trimmedAgent.length > 0)

  const contextItemsQuery = useOperationQuery<Page<WireRecord>>(
    client, 'CTX-01', { agent_id: trimmedAgent }, { limit: 100, direction: 'forward' }, trimmedAgent.length > 0
  )
  const turnGroupsQuery = useOperationQuery<Page<WireRecord>>(
    client, 'CORE-16', { agent_id: trimmedAgent }, { limit: 100, direction: 'backward' }, trimmedAgent.length > 0
  )
  const overridesQuery = useOperationQuery<Page<WireRecord>>(
    client, 'CTX-04', { agent_id: trimmedAgent }, { limit: 100 }, trimmedAgent.length > 0
  )
  const decisionsQuery = useOperationQuery<Page<WireRecord>>(
    client, 'CORE-17', { agent_id: trimmedAgent }, { limit: 100 }, trimmedAgent.length > 0
  )
  const targetsQuery = useOperationQuery<readonly OverrideTarget[]>(client, 'CTX-03', { agent_id: trimmedAgent }, {}, trimmedAgent.length > 0)

  const overrides = overridesQuery.data?.data.items ?? []
  const activeOverrideId = selectedOverrideId !== null && overrides.some((item) => fieldText(item.id) === selectedOverrideId)
    ? selectedOverrideId
    : (overrides[0]?.id !== undefined ? fieldText(overrides[0].id) : null)
  const overrideDetailQuery = useOperationQuery<WireRecord>(
    client, 'CTX-06', { context_override_id: activeOverrideId ?? '' }, {}, activeOverrideId !== null
  )
  const selectedOverride = overrideDetailQuery.data?.data

  const action = useMutation({
    mutationFn: async (input: {
      readonly body?: Record<string, unknown>
      readonly path?: Readonly<Record<string, string>>
      readonly query?: Readonly<Record<string, unknown>>
      readonly routeId: string
    }) => {
      return client.request({
        route: requireRoute(input.routeId),
        path: input.path ?? {},
        ...(input.body === undefined ? {} : { body: input.body }),
        ...(input.query === undefined ? {} : { query: input.query })
      })
    },
    onSuccess: (_response, input) => {
      if (input.routeId === 'CTX-07') setEditOverride(null)
      void queryClient.invalidateQueries()
    }
  })

  const targetData = Array.isArray(targetsQuery.data?.data) ? targetsQuery.data.data : []
  const candidates = [...new Map(targetData.filter(item => item !== null && typeof item === 'object' && item.kind === targetKind && typeof item.source_id === 'string'
    && (item.locked !== true || item.kind === 'message' && item.role === 'system')).map(item => [item.source_id, item])).values()]
  const selectedTarget = candidates.find(item => item.source_id === targetKey)
  const effectiveTarget = targetKind === 'agent' ? trimmedAgent : selectedTarget?.source_id ?? ''
  const overrideRevision = typeof selectedOverride?.revision === 'number' ? selectedOverride.revision : null
  const edit = editOverride?.id === activeOverrideId ? editOverride : null
  const editText = edit?.text ?? fieldText(selectedOverride?.instructions)
  const staleEdit = edit !== null && edit.revision !== overrideRevision
  const supportsCreateCas = optionsQuery.data?.data.context_override_cas_supported === true
  const busy = action.isPending || contextRevision === null
  return (
    <ResizableSplit className="operations-panel operations-panel--split" initialSize={336} maxSize={544} minSize={288} storageKey="operations-context">
      <section className="operation-card operation-card--wide">
        <header>
          <div><h3>Context controls</h3><p>Inspect canonical Context and apply revision-controlled changes.</p></div>
        </header>
        <form className="operation-toolbar" onSubmit={(event) => event.preventDefault()}>
          <label><span>Agent ID</span>
            <Input onChange={(event) => { setAgentId(event.target.value); setTargetKey(''); setSelectedOverrideId(null); setEditOverride(null) }} placeholder="agent:…" value={agentId} />
          </label>
        </form>
        {!trimmedAgent && <EmptyState>Enter an Agent ID.</EmptyState>}
        {agentQuery.error !== null && trimmedAgent.length > 0 && <ErrorDetail error={normalizeError(agentQuery.error)} />}
        {contextRevision === null && trimmedAgent.length > 0 && !agentQuery.isPending && (
          <EmptyState>Context revision is unavailable until the Agent loads.</EmptyState>
        )}

        <h4 className="selection-heading">TurnGroups</h4>
        <SelectionList
          emptyLabel={trimmedAgent ? 'No TurnGroups loaded.' : 'Enter an Agent first.'}
          getId={(item) => fieldText(item.turn_group_id)}
          getTitle={(item) => `#${fieldText(item.ordinal)} ${fieldText(item.kind)}${fieldText(item.locked) === 'true' ? ' · locked' : ''}`}
          items={turnGroupsQuery.data?.data.items ?? []}
          onSelect={(id) => {
            setForkGroupId(id)
            setTargetGroupId(id)
          }}
          selectedId={targetGroupId}
          title="TurnGroups"
        />

        <h4 className="selection-heading">Overrides</h4>
        <SelectionList
          emptyLabel="No ContextOverrides on this page."
          getId={(item) => fieldText(item.id)}
          getTitle={(item) => `${fieldText(item.target_kind)} · ${compactId(fieldText(item.target_id))}`}
          items={overrides}
          onSelect={setSelectedOverrideId}
          selectedId={activeOverrideId}
          title="ContextOverrides"
        />
      </section>

      <div className="operation-stack">
        <section className="operation-card operation-card--wide">
          <header><div><h3><ShieldCheck size={15} /> Projection actions</h3><p>CAS revision: <code>{contextRevision ?? '—'}</code></p></div></header>
          <div className="action-row">
            <Button variant="filled" disabled={busy} onClick={() => action.mutate({ routeId: 'CTX-12', body: { expected_context_revision: contextRevision } })}>
              Preview projection
            </Button>
            <Button color="red" variant="light" disabled={busy} onClick={() => action.mutate({ routeId: 'CTX-11', body: { expected_context_revision: contextRevision } })}>
              <RotateCcw size={14} /> Reset all decisions
            </Button>
          </div>
          <div className="check-grid">
            {PROJECTION_STAGES.map((stage) => (
              <Checkbox
                className="check-row"
                key={stage}
                  checked={projectionStages.includes(stage)}
                  label={stage}
                  onChange={(event) => setProjectionStages(event.target.checked
                    ? [...projectionStages, stage]
                    : projectionStages.filter((item) => item !== stage))}
              />
            ))}
          </div>
          <Button
            variant="default"
            disabled={busy || projectionStages.length === 0}
            onClick={() => action.mutate({ routeId: 'CTX-11', body: { expected_context_revision: contextRevision, stages: projectionStages } })}
            type="button"
          >
            Reset selected stages
          </Button>
        </section>

        <section className="operation-card operation-card--wide">
          <header><div><h3><EyeOff size={15} /> Visibility and order</h3><p>Provide complete TurnGroup sets where required.</p></div></header>
          <form className="inline-form" onSubmit={(event) => event.preventDefault()}>
            <label><span>TurnGroup IDs for visibility</span>
              <Textarea onChange={(event) => setVisibilityIds(event.target.value)} rows={3} value={visibilityIds} />
            </label>
            <Checkbox checked={visible} className="check-row" label="Visible" onChange={(event) => setVisible(event.target.checked)} />
            <div className="action-row">
              <Button variant="default" disabled={busy || parseIdList(visibilityIds).length === 0} onClick={() => action.mutate({ routeId: 'CTX-09', body: { expected_context_revision: contextRevision, turn_group_ids: parseIdList(visibilityIds), visible } })} type="button">
                Apply visibility
              </Button>
            </div>
            <label><span>Complete ordered TurnGroup IDs</span>
              <Textarea onChange={(event) => setOrderedIds(event.target.value)} rows={4} value={orderedIds} />
            </label>
            <div className="action-row">
              <Button variant="default" disabled={busy || parseIdList(orderedIds).length === 0} onClick={() => action.mutate({ routeId: 'CTX-10', body: { expected_context_revision: contextRevision, ordered_turn_group_ids: parseIdList(orderedIds) } })} type="button">
                Reorder Context
              </Button>
            </div>
          </form>
        </section>

        <section className="operation-card operation-card--wide">
          <header><div><h3><GitBranch size={15} /> Fork Context</h3><p>Creates a new Agent through CTX-14.</p></div></header>
          <form className="inline-form" onSubmit={(event) => event.preventDefault()}>
            <label><span>Through TurnGroup</span><Input onChange={(event) => setForkGroupId(event.target.value)} required value={forkGroupId} /></label>
            <label><span>Name</span><Input onChange={(event) => setForkName(event.target.value)} required value={forkName} /></label>
            <label><span>Model override (optional)</span><Input onChange={(event) => setForkModel(event.target.value)} value={forkModel} /></label>
            <label><span>Reasoning effort (optional)</span><Input onChange={(event) => setForkEffort(event.target.value)} value={forkEffort} /></label>
            <div className="action-row">
              <Button
                variant="filled"
                disabled={busy || forkGroupId.trim().length === 0 || forkName.trim().length === 0}
                onClick={() => action.mutate({
                  routeId: 'CTX-14',
                  body: {
                    expected_context_revision: contextRevision,
                    name: forkName.trim(),
                    through_turn_group_id: forkGroupId.trim(),
                    ...(forkModel.trim().length === 0 ? {} : { model_reference: forkModel.trim() }),
                    ...(forkEffort.trim().length === 0 ? {} : { model_reasoning_effort: forkEffort.trim() })
                  }
                })}
                type="button"
              >
                Create fork
              </Button>
            </div>
          </form>
        </section>

        <section className="operation-card operation-card--wide">
          <header><div><h3>Create override</h3></div></header>
          <form className="inline-form" onSubmit={(event) => event.preventDefault()}>
            <label><span>Target kind</span>
              <NativeSelect aria-label="Override target kind" onChange={(event) => { setTargetKind(event.target.value as typeof targetKind); setTargetKey('') }} value={targetKind}>
                {['agent', 'message', 'result'].map((item) => <option key={item} value={item}>{item}</option>)}
              </NativeSelect>
            </label>
            {targetKind !== 'agent' && <SelectionList
              emptyLabel={targetsQuery.isPending ? 'Loading targets…' : 'No active targets.'}
              getId={item => item.source_id}
              getTitle={item => `${item.kind} · #${fieldText(item.ordinal)} · ${fieldText(item.role)}`}
              items={candidates} onSelect={setTargetKey} selectedId={targetKey} title="Override targets" />}
            <Textarea label="Override instructions" onChange={(event) => setOverrideBody(event.currentTarget.value)} required rows={4} value={overrideBody} />
            <details><summary>Preview</summary><pre className="operation-data">{overrideBody}{selectedTarget === undefined ? '' : `\n\n${fieldText(selectedTarget.content).slice(0, 4000)}`}</pre></details>
            {optionsQuery.isSuccess && !supportsCreateCas && <p role="status">This Core cannot check the Context revision when creating an override.</p>}
            <div className="action-row">
              <Button
                variant="filled"
                disabled={busy || !optionsQuery.isSuccess || effectiveTarget.length === 0 || overrideBody.trim().length === 0}
                onClick={() => action.mutate({
                  routeId: 'CTX-05',
                  body: {
                    agent_id: trimmedAgent,
                    instructions: overrideBody,
                    ...(supportsCreateCas ? { expected_context_revision: contextRevision } : {}),
                    target_id: effectiveTarget,
                    target_kind: targetKind,
                  }
                })}
                type="button"
              >
                Create
              </Button>
            </div>
          </form>
          {optionsQuery.error !== null && <ErrorDetail error={normalizeError(optionsQuery.error)} />}
          {targetsQuery.error !== null && <ErrorDetail error={normalizeError(targetsQuery.error)} />}
        </section>

        {activeOverrideId !== null && selectedOverride !== undefined && (
          <section className="operation-card operation-card--wide">
            <header>
              <div><h3>Update override</h3><p>{compactId(activeOverrideId)} · revision {fieldText(selectedOverride.revision)}</p></div>
              <Button
                color="red" variant="light"
                disabled={busy}
                onClick={() => action.mutate({ routeId: 'CTX-08', path: { context_override_id: activeOverrideId }, query: { expected_revision: fieldText(selectedOverride.revision) } })}
                type="button"
              >
                Delete
              </Button>
            </header>
            {selectedOverride.target_kind === 'artifact' && <p role="status">Artifact overrides are not applied to the current Context projection.</p>}
            <Textarea label="Edit override instructions" onChange={event => {
              if (overrideRevision === null) return
              const text = event.currentTarget.value
              setEditOverride(previous => ({ id: activeOverrideId, revision: previous?.id === activeOverrideId ? previous.revision : overrideRevision, text }))
            }} rows={5} value={editText} />
            {staleEdit && <p role="status">This override changed while you were editing. Reload before saving.</p>}
            {staleEdit && <Button size="compact-sm" variant="subtle" onClick={() => setEditOverride(null)}>Reload override</Button>}
            <Button
              variant="filled"
              disabled={busy || staleEdit || overrideRevision === null || editText.trim().length === 0}
              onClick={() => action.mutate({ routeId: 'CTX-07', path: { context_override_id: activeOverrideId }, body: { instructions: editText, expected_revision: edit?.revision ?? overrideRevision } })}
              type="button"
            >
              Save override
            </Button>
          </section>
        )}

        <QueryCard query={contextItemsQuery} subtitle="Canonical summaries in forward order" title="Context items" />
        {parseIdList(batchText).length > 0 && (
          <ContextBatch client={client} ids={parseIdList(batchText)} />
        )}
        <section className="operation-card operation-card--wide">
          <header><div><h3>Batch Context read</h3><p>CORE-05 preserves request order and reports missing IDs.</p></div></header>
          <label><span>Context Item IDs (one per line)</span>
            <Textarea onChange={(event) => setBatchText(event.target.value)} rows={4} value={batchText} />
          </label>
        </section>
        <QueryCard query={decisionsQuery} subtitle="Structured deterministic decisions" title="Projection decisions" />

        {action.error !== null && <ErrorDetail error={normalizeError(action.error)} />}
        {action.isSuccess && action.data !== undefined && (
          <Disclosure label="Last mutation response">
            <pre className="operation-data">{JSON.stringify(action.data.data, null, 2)}</pre>
          </Disclosure>
        )}
      </div>
    </ResizableSplit>
  )
}

function ContextBatch({ client, ids }: { readonly client: LensApiClient; readonly ids: readonly string[] }) {
  const query = useOperationQuery<BatchReadResponse<WireRecord>>(client, 'CORE-05', {}, { context_item_ids: ids }, true)
  return (
    <QueryCard query={query} subtitle={`${ids.length} requested`} title="CORE-05 response">
      {(value) => (
        <>
          <p className="settings-note">{value.items.length} found · {value.missing_ids.length} missing · state {fieldText(value.state_revision)}</p>
          <pre className="operation-data">{JSON.stringify(value.items, null, 2)}</pre>
        </>
      )}
    </QueryCard>
  )
}
