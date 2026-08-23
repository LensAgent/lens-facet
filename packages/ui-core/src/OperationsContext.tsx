import { UiButton, UiInput, UiSelect, UiTextarea } from './controls.js'
import { Checkbox } from '@mantine/core'
import type { LensApiClient } from '@lens/api-client'
import type { AgentDetail, BatchReadResponse, Page, WireRecord } from '@lens/contracts-types'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { EyeOff, GitBranch, RotateCcw, ShieldCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ErrorDetail } from './RouteRunner.js'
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

type OverrideTarget = WireRecord & {
  readonly can_create: boolean
  readonly source_digest: string
  readonly target_key: string
}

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
  const [targetKind, setTargetKind] = useState<'turn_group' | 'context_item' | 'message_part' | 'call'>('context_item')
  const [targetKey, setTargetKey] = useState('')
  const [sourceDigest, setSourceDigest] = useState('')
  const [overrideMode, setOverrideMode] = useState<'replace' | 'append_note'>('replace')
  const [overrideBody, setOverrideBody] = useState('')
  const [selectedOverrideId, setSelectedOverrideId] = useState<string | null>(null)
  const [batchText, setBatchText] = useState('')

  const trimmedAgent = agentId.trim()
  const agentQuery = useOperationQuery<AgentDetail>(client, 'AG-01', { agent_id: trimmedAgent }, {}, trimmedAgent.length > 0)
  const contextRevision = agentQuery.data?.data.session.context_revision ?? null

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
  const targetsQuery = useOperationQuery<Page<OverrideTarget>>(
    client, 'CTX-03', { agent_id: trimmedAgent },
    { limit: 100, turn_group_id: targetGroupId.trim() }, trimmedAgent.length > 0 && targetGroupId.trim().length > 0
  )

  const overrides = overridesQuery.data?.data.items ?? []
  const activeOverrideId = selectedOverrideId !== null && overrides.some((item) => fieldText(item.context_override_id) === selectedOverrideId)
    ? selectedOverrideId
    : (overrides[0]?.context_override_id !== undefined ? fieldText(overrides[0].context_override_id) : null)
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
    onSuccess: () => void queryClient.invalidateQueries()
  })

  useEffect(() => {
    if (selectedOverride !== undefined) {
      setOverrideMode(fieldText(selectedOverride.mode) === 'append_note' ? 'append_note' : 'replace')
      setOverrideBody(fieldText(selectedOverride.body_text))
    }
  }, [selectedOverride])

  const busy = action.isPending || contextRevision === null
  return (
    <div className="operations-panel operations-panel--split">
      <section className="operation-card operation-card--wide">
        <header>
          <div><h3>Context controls</h3><p>Inspect canonical Context and apply revision-controlled changes.</p></div>
        </header>
        <form className="operation-toolbar" onSubmit={(event) => event.preventDefault()}>
          <label><span>Agent ID</span>
            <UiInput onChange={(event) => setAgentId(event.target.value)} placeholder="agent:…" value={agentId} />
          </label>
        </form>
        {!trimmedAgent && <div className="empty-state">Enter an Agent ID.</div>}
        {agentQuery.error !== null && trimmedAgent.length > 0 && <ErrorDetail error={normalizeError(agentQuery.error)} />}
        {contextRevision === null && trimmedAgent.length > 0 && !agentQuery.isPending && (
          <div className="empty-state">Context revision is unavailable until the Agent loads.</div>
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
          getId={(item) => fieldText(item.context_override_id)}
          getTitle={(item) => `${fieldText(item.target_kind)} · ${fieldText(item.mode)}`}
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
            <UiButton variant="filled" disabled={busy} onClick={() => action.mutate({ routeId: 'CTX-12', body: { expected_context_revision: contextRevision } })}>
              Preview projection
            </UiButton>
            <UiButton color="red" variant="light" disabled={busy} onClick={() => action.mutate({ routeId: 'CTX-11', body: { expected_context_revision: contextRevision } })}>
              <RotateCcw size={14} /> Reset all decisions
            </UiButton>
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
          <UiButton
            variant="default"
            disabled={busy || projectionStages.length === 0}
            onClick={() => action.mutate({ routeId: 'CTX-11', body: { expected_context_revision: contextRevision, stages: projectionStages } })}
            type="button"
          >
            Reset selected stages
          </UiButton>
        </section>

        <section className="operation-card operation-card--wide">
          <header><div><h3><EyeOff size={15} /> Visibility and order</h3><p>Provide complete TurnGroup sets where required.</p></div></header>
          <form className="inline-form" onSubmit={(event) => event.preventDefault()}>
            <label><span>TurnGroup IDs for visibility</span>
              <UiTextarea onChange={(event) => setVisibilityIds(event.target.value)} rows={3} value={visibilityIds} />
            </label>
            <Checkbox checked={visible} className="check-row" label="Visible" onChange={(event) => setVisible(event.target.checked)} />
            <div className="action-row">
              <UiButton variant="default" disabled={busy || parseIdList(visibilityIds).length === 0} onClick={() => action.mutate({ routeId: 'CTX-09', body: { expected_context_revision: contextRevision, turn_group_ids: parseIdList(visibilityIds), visible } })} type="button">
                Apply visibility
              </UiButton>
            </div>
            <label><span>Complete ordered TurnGroup IDs</span>
              <UiTextarea onChange={(event) => setOrderedIds(event.target.value)} rows={4} value={orderedIds} />
            </label>
            <div className="action-row">
              <UiButton variant="default" disabled={busy || parseIdList(orderedIds).length === 0} onClick={() => action.mutate({ routeId: 'CTX-10', body: { expected_context_revision: contextRevision, ordered_turn_group_ids: parseIdList(orderedIds) } })} type="button">
                Reorder Context
              </UiButton>
            </div>
          </form>
        </section>

        <section className="operation-card operation-card--wide">
          <header><div><h3><GitBranch size={15} /> Fork Context</h3><p>Creates a new Agent through CTX-14.</p></div></header>
          <form className="inline-form" onSubmit={(event) => event.preventDefault()}>
            <label><span>Through TurnGroup</span><UiInput onChange={(event) => setForkGroupId(event.target.value)} required value={forkGroupId} /></label>
            <label><span>Name</span><UiInput onChange={(event) => setForkName(event.target.value)} required value={forkName} /></label>
            <label><span>Model override (optional)</span><UiInput onChange={(event) => setForkModel(event.target.value)} value={forkModel} /></label>
            <label><span>Reasoning effort (optional)</span><UiInput onChange={(event) => setForkEffort(event.target.value)} value={forkEffort} /></label>
            <div className="action-row">
              <UiButton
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
              </UiButton>
            </div>
          </form>
        </section>

        <section className="operation-card operation-card--wide">
          <header><div><h3>Create override</h3><p>Select a valid CTX-03 target to copy its source digest.</p></div></header>
          <form className="inline-form" onSubmit={(event) => event.preventDefault()}>
            <label><span>TurnGroup ID</span><UiInput onChange={(event) => setTargetGroupId(event.target.value)} required value={targetGroupId} /></label>
            <label><span>Target kind</span>
              <UiSelect onChange={(event) => setTargetKind(event.target.value as typeof targetKind)} value={targetKind}>
                {['turn_group', 'context_item', 'message_part', 'call'].map((item) => <option key={item} value={item}>{item}</option>)}
              </UiSelect>
            </label>
            <label><span>Target key</span><UiInput onChange={(event) => setTargetKey(event.target.value)} required value={targetKey} /></label>
            <label><span>Source digest</span><UiInput onChange={(event) => setSourceDigest(event.target.value)} required value={sourceDigest} /></label>
            <label><span>Mode</span>
              <UiSelect onChange={(event) => setOverrideMode(event.target.value as typeof overrideMode)} value={overrideMode}>
                <option value="replace">replace</option>
                <option value="append_note">append_note</option>
              </UiSelect>
            </label>
            <label><span>Replacement or note text</span><UiTextarea onChange={(event) => setOverrideBody(event.target.value)} required rows={4} value={overrideBody} /></label>
            <div className="action-row">
              <UiButton
                variant="filled"
                disabled={busy || targetKey.trim().length === 0 || sourceDigest.trim().length === 0 || overrideBody.trim().length === 0}
                onClick={() => action.mutate({
                  routeId: 'CTX-05',
                  body: {
                    agent_id: trimmedAgent,
                    body_text: overrideBody,
                    expected_context_revision: contextRevision,
                    mode: overrideMode,
                    source_digest: sourceDigest.trim(),
                    target_key: targetKey.trim(),
                    target_kind: targetKind,
                    turn_group_id: targetGroupId.trim()
                  }
                })}
                type="button"
              >
                Create
              </UiButton>
            </div>
          </form>
          {targetsQuery.error !== null && <ErrorDetail error={normalizeError(targetsQuery.error)} />}
          {targetGroupId.trim().length > 0 && (
            <SelectionList
              emptyLabel={targetsQuery.isPending ? 'Loading targets…' : 'No override targets.'}
              getId={(item) => `${fieldText(item.target_kind)}:${fieldText(item.target_key)}`}
              getTitle={(item) => `${item.target_kind}:${item.target_key}${item.can_create ? '' : ' (blocked)'}`}
              items={targetsQuery.data?.data.items ?? []}
              onSelect={() => undefined}
              selectedId=""
              title="Override targets"
            />
          )}
        </section>

        {activeOverrideId !== null && selectedOverride !== undefined && (
          <section className="operation-card operation-card--wide">
            <header>
              <div><h3>Update override</h3><p>{compactId(activeOverrideId)} · revision {fieldText(selectedOverride.revision)}</p></div>
              <UiButton
                color="red" variant="light"
                disabled={busy}
                onClick={() => action.mutate({ routeId: 'CTX-08', path: { context_override_id: activeOverrideId }, query: { expected_revision: fieldText(selectedOverride.revision) } })}
                type="button"
              >
                Delete
              </UiButton>
            </header>
            <label><span>Mode</span>
              <UiSelect onChange={(event) => setOverrideMode(event.target.value as typeof overrideMode)} value={overrideMode}>
                <option value="replace">replace</option>
                <option value="append_note">append_note</option>
              </UiSelect>
            </label>
            <label><span>Text</span><UiTextarea onChange={(event) => setOverrideBody(event.target.value)} rows={5} value={overrideBody} /></label>
            <UiButton
              variant="filled"
              disabled={busy || overrideBody.trim().length === 0}
              onClick={() => action.mutate({ routeId: 'CTX-07', path: { context_override_id: activeOverrideId }, body: { body_text: overrideBody, expected_revision: Number(selectedOverride.revision), mode: overrideMode } })}
              type="button"
            >
              Save override
            </UiButton>
          </section>
        )}

        <QueryCard query={contextItemsQuery} subtitle="Canonical summaries in forward order" title="Context items" />
        {parseIdList(batchText).length > 0 && (
          <ContextBatch client={client} ids={parseIdList(batchText)} />
        )}
        <section className="operation-card operation-card--wide">
          <header><div><h3>Batch Context read</h3><p>CORE-05 preserves request order and reports missing IDs.</p></div></header>
          <label><span>Context Item IDs (one per line)</span>
            <UiTextarea onChange={(event) => setBatchText(event.target.value)} rows={4} value={batchText} />
          </label>
        </section>
        <QueryCard query={decisionsQuery} subtitle="Structured deterministic decisions" title="Projection decisions" />

        {action.error !== null && <ErrorDetail error={normalizeError(action.error)} />}
        {action.isSuccess && action.data !== undefined && (
          <details className="operation-card operation-card--wide">
            <summary>Last mutation response</summary>
            <pre className="operation-data">{JSON.stringify(action.data.data, null, 2)}</pre>
          </details>
        )}
      </div>
    </div>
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
