import { requireRoute, type LensApiClient } from '@lens/api-client'
import { normalizeError } from './operation-errors.js'
import type { AgentDetail, BatchReadResponse, ConfigOptions, Page, WireRecord } from '@lens/contracts-types'
import { Button, Checkbox, Input, NativeSelect, Textarea } from '@mantine/core'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { EyeOff, GitBranch, RotateCcw, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { Disclosure, EmptyState } from './presentation.js'
import { ErrorDetail } from './RouteRunner.js'
import { ResizableSplit } from './ResizableSplit.js'
import { message, useMessages } from './messages.js'
import {
  QueryCard,
  SelectionList,
  compactId,
  fieldText,
  parseIdList,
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
  const t = useMessages()
  const queryClient = useQueryClient()
  const [agentId, setAgentId] = useState(defaultAgentId)
  const [visibilityIds, setVisibilityIds] = useState('')
  const [visible, setVisible] = useState(true)
  const [orderedIds, setOrderedIds] = useState('')
  const [projectionStages, setProjectionStages] = useState<readonly string[]>([])
  const [forkGroupId, setForkGroupId] = useState('')
  const [forkName, setForkName] = useState(t.defaultForkName)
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
  const stageLabels = { tool_result_budget: t.stageToolBudget, snip: t.stageSnip, microcompact: t.stageMicrocompact, context_collapse: t.stageCollapse }
  const kindLabels = { agent: t.targetAgent, message: t.targetMessage, result: t.targetResult }
  return (
    <ResizableSplit className="operations-panel operations-panel--split" initialSize={336} maxSize={544} minSize={288} storageKey="operations-context">
      <section className="operation-card operation-card--wide">
        <header>
          <div><h3>{t.contextControls}</h3><p>{t.contextControlsDescription}</p></div>
        </header>
        <form className="operation-toolbar" onSubmit={(event) => event.preventDefault()}>
          <label><span>{t.agentId}</span>
            <Input onChange={(event) => { setAgentId(event.target.value); setTargetKey(''); setSelectedOverrideId(null); setEditOverride(null) }} placeholder="agent:…" value={agentId} />
          </label>
        </form>
        {!trimmedAgent && <EmptyState>{t.enterAgentId}</EmptyState>}
        {agentQuery.error !== null && trimmedAgent.length > 0 && <ErrorDetail error={normalizeError(agentQuery.error)} />}
        {contextRevision === null && trimmedAgent.length > 0 && !agentQuery.isPending && (
          <EmptyState>{t.agentRevisionUnavailable}</EmptyState>
        )}

        <h4 className="selection-heading">{t.turnGroups}</h4>
        <SelectionList
          emptyLabel={trimmedAgent ? t.noTurnGroups : t.enterAgentFirst}
          getId={(item) => fieldText(item.turn_group_id)}
          getTitle={(item) => `#${fieldText(item.ordinal)} ${fieldText(item.kind)}${fieldText(item.locked) === 'true' ? ` · ${t.locked}` : ''}`}
          items={turnGroupsQuery.data?.data.items ?? []}
          onSelect={(id) => {
            setForkGroupId(id)
            setTargetGroupId(id)
          }}
          selectedId={targetGroupId}
          title={t.turnGroups}
        />

        <h4 className="selection-heading">{t.overrides}</h4>
        <SelectionList
          emptyLabel={t.noOverrides}
          getId={(item) => fieldText(item.id)}
          getTitle={(item) => `${fieldText(item.target_kind)} · ${compactId(fieldText(item.target_id))}`}
          items={overrides}
          onSelect={setSelectedOverrideId}
          selectedId={activeOverrideId}
          title={t.contextOverrides}
        />
      </section>

      <div className="operation-stack">
        <section className="operation-card operation-card--wide">
          <header><div><h3><ShieldCheck size={15} /> {t.projectionActions}</h3><p>{t.casRevision}: <code>{contextRevision ?? '—'}</code></p></div></header>
          <div className="action-row">
            <Button variant="filled" disabled={busy} onClick={() => action.mutate({ routeId: 'CTX-12', body: { expected_context_revision: contextRevision } })}>
              {t.previewProjection}
            </Button>
            <Button color="red" variant="light" disabled={busy} onClick={() => action.mutate({ routeId: 'CTX-11', body: { expected_context_revision: contextRevision } })}>
              <RotateCcw size={14} /> {t.resetAllDecisions}
            </Button>
          </div>
          <div className="check-grid">
            {PROJECTION_STAGES.map((stage) => (
              <Checkbox
                className="check-row"
                key={stage}
                  checked={projectionStages.includes(stage)}
                  label={stageLabels[stage]}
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
            {t.resetSelectedStages}
          </Button>
        </section>

        <section className="operation-card operation-card--wide">
          <header><div><h3><EyeOff size={15} /> {t.visibilityAndOrder}</h3><p>{t.visibilityDescription}</p></div></header>
          <form className="inline-form" onSubmit={(event) => event.preventDefault()}>
            <label><span>{t.visibilityGroupIds}</span>
              <Textarea onChange={(event) => setVisibilityIds(event.target.value)} rows={3} value={visibilityIds} />
            </label>
            <Checkbox checked={visible} className="check-row" label={t.visible} onChange={(event) => setVisible(event.target.checked)} />
            <div className="action-row">
              <Button variant="default" disabled={busy || parseIdList(visibilityIds).length === 0} onClick={() => action.mutate({ routeId: 'CTX-09', body: { expected_context_revision: contextRevision, turn_group_ids: parseIdList(visibilityIds), visible } })} type="button">
                {t.applyVisibility}
              </Button>
            </div>
            <label><span>{t.orderedGroupIds}</span>
              <Textarea onChange={(event) => setOrderedIds(event.target.value)} rows={4} value={orderedIds} />
            </label>
            <div className="action-row">
              <Button variant="default" disabled={busy || parseIdList(orderedIds).length === 0} onClick={() => action.mutate({ routeId: 'CTX-10', body: { expected_context_revision: contextRevision, ordered_turn_group_ids: parseIdList(orderedIds) } })} type="button">
                {t.reorderContext}
              </Button>
            </div>
          </form>
        </section>

        <section className="operation-card operation-card--wide">
          <header><div><h3><GitBranch size={15} /> {t.forkContext}</h3><p>{t.forkDescription}</p></div></header>
          <form className="inline-form" onSubmit={(event) => event.preventDefault()}>
            <label><span>{t.throughGroup}</span><Input onChange={(event) => setForkGroupId(event.target.value)} required value={forkGroupId} /></label>
            <label><span>{t.name}</span><Input onChange={(event) => setForkName(event.target.value)} required value={forkName} /></label>
            <label><span>{t.optionalModel}</span><Input onChange={(event) => setForkModel(event.target.value)} value={forkModel} /></label>
            <label><span>{t.optionalEffort}</span><Input onChange={(event) => setForkEffort(event.target.value)} value={forkEffort} /></label>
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
                {t.createFork}
              </Button>
            </div>
          </form>
        </section>

        <section className="operation-card operation-card--wide">
          <header><div><h3>{t.createOverride}</h3></div></header>
          <form className="inline-form" onSubmit={(event) => event.preventDefault()}>
            <label><span>{t.targetKind}</span>
              <NativeSelect aria-label={t.overrideTargetKind} onChange={(event) => { setTargetKind(event.target.value as typeof targetKind); setTargetKey('') }} value={targetKind}>
                {Object.entries(kindLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </NativeSelect>
            </label>
            {targetKind !== 'agent' && <SelectionList
              emptyLabel={targetsQuery.isPending ? t.loadingTargets : t.noActiveTargets}
              getId={item => item.source_id}
              getTitle={item => `${kindLabels[targetKind]} · #${fieldText(item.ordinal)} · ${fieldText(item.role)}`}
              items={candidates} onSelect={setTargetKey} selectedId={targetKey} title={t.overrideTargets} />}
            <Textarea label={t.overrideInstructions} onChange={(event) => setOverrideBody(event.currentTarget.value)} required rows={4} value={overrideBody} />
            <details><summary>{t.preview}</summary><pre className="operation-data">{overrideBody}{selectedTarget === undefined ? '' : `\n\n${fieldText(selectedTarget.content).slice(0, 4000)}`}</pre></details>
            {optionsQuery.isSuccess && !supportsCreateCas && <p role="status">{t.overrideLegacyCas}</p>}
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
                {t.create}
              </Button>
            </div>
          </form>
          {optionsQuery.error !== null && <ErrorDetail error={normalizeError(optionsQuery.error)} />}
          {targetsQuery.error !== null && <ErrorDetail error={normalizeError(targetsQuery.error)} />}
        </section>

        {activeOverrideId !== null && selectedOverride !== undefined && (
          <section className="operation-card operation-card--wide">
            <header>
              <div><h3>{t.updateOverride}</h3><p>{compactId(activeOverrideId)} · {t.revision} {fieldText(selectedOverride.revision)}</p></div>
              <Button
                color="red" variant="light"
                disabled={busy}
                onClick={() => action.mutate({ routeId: 'CTX-08', path: { context_override_id: activeOverrideId }, query: { expected_revision: fieldText(selectedOverride.revision) } })}
                type="button"
              >
                {t.delete}
              </Button>
            </header>
            {selectedOverride.target_kind === 'artifact' && <p role="status">{t.artifactOverrideInactive}</p>}
            <Textarea label={t.editOverrideInstructions} onChange={event => {
              if (overrideRevision === null) return
              const text = event.currentTarget.value
              setEditOverride(previous => ({ id: activeOverrideId, revision: previous?.id === activeOverrideId ? previous.revision : overrideRevision, text }))
            }} rows={5} value={editText} />
            {staleEdit && <p role="status">{t.overrideChanged}</p>}
            {staleEdit && <Button size="compact-sm" variant="subtle" onClick={() => setEditOverride(null)}>{t.reloadOverride}</Button>}
            <Button
              variant="filled"
              disabled={busy || staleEdit || overrideRevision === null || editText.trim().length === 0}
              onClick={() => action.mutate({ routeId: 'CTX-07', path: { context_override_id: activeOverrideId }, body: { instructions: editText, expected_revision: edit?.revision ?? overrideRevision } })}
              type="button"
            >
              {t.saveOverride}
            </Button>
          </section>
        )}

        <QueryCard query={contextItemsQuery} subtitle={t.contextItemsDescription} title={t.contextItems} />
        {parseIdList(batchText).length > 0 && (
          <ContextBatch client={client} ids={parseIdList(batchText)} />
        )}
        <section className="operation-card operation-card--wide">
          <header><div><h3>{t.batchContextRead}</h3><p>{t.batchContextDescription}</p></div></header>
          <label><span>{t.contextItemIds}</span>
            <Textarea onChange={(event) => setBatchText(event.target.value)} rows={4} value={batchText} />
          </label>
        </section>
        <QueryCard query={decisionsQuery} subtitle={t.projectionDecisionsDescription} title={t.projectionDecisions} />

        {action.error !== null && <ErrorDetail error={normalizeError(action.error)} />}
        {action.isSuccess && action.data !== undefined && (
          <Disclosure label={t.lastMutationResponse}>
            <pre className="operation-data">{JSON.stringify(action.data.data, null, 2)}</pre>
          </Disclosure>
        )}
      </div>
    </ResizableSplit>
  )
}

function ContextBatch({ client, ids }: { readonly client: LensApiClient; readonly ids: readonly string[] }) {
  const t = useMessages()
  const query = useOperationQuery<BatchReadResponse<WireRecord>>(client, 'CORE-05', {}, { context_item_ids: ids }, true)
  return (
    <QueryCard query={query} subtitle={message(t.requestedCount, { count: String(ids.length) })} title="CORE-05">
      {(value) => (
        <>
          <p className="settings-note">{message(t.batchReadSummary, { found: String(value.items.length), missing: String(value.missing_ids.length), state: fieldText(value.state_revision) })}</p>
          <pre className="operation-data">{JSON.stringify(value.items, null, 2)}</pre>
        </>
      )}
    </QueryCard>
  )
}
