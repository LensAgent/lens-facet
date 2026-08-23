import { UiButton, UiSelect, UiTextarea } from './controls.js'
import type { LensApiClient } from '@lens/api-client'
import type {
  BatchReadResponse,
  CallDetail,
  CallSummary,
  CapabilityCatalogEntry,
  Page,
  ResultDocument
} from '@lens/contracts-types'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, Download, Play, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ErrorDetail } from './RouteRunner.js'
import {
  QueryCard,
  SelectionList,
  compactId,
  downloadArtifact,
  fieldText,
  normalizeError,
  parseIdList,
  requireRoute,
  useOperationQuery
} from './OperationsPrimitives.js'
import { useCapabilityCatalog } from './capability-catalog.js'
import { useDirectCall } from './direct-call.js'

type CallFilter = 'ALL' | CallSummary['state']
type SourceFilter = 'ALL' | CallSummary['source']

const CALL_STATES: readonly CallFilter[] = ['ALL', 'WAITING', 'QUEUED', 'RUNNING', 'TERMINAL']
const CALL_SOURCES: readonly SourceFilter[] = ['ALL', 'user', 'llm']

export function OperationsCalls({ client }: { readonly client: LensApiClient }) {
  const queryClient = useQueryClient()
  const [source, setSource] = useState<SourceFilter>('ALL')
  const [state, setState] = useState<CallFilter>('ALL')
  const [selectedCallId, setSelectedCallId] = useState<string | null>(null)
  const [answerText, setAnswerText] = useState('{}')
  const [batchText, setBatchText] = useState('')

  const filter = {
    limit: 100,
    ...(source === 'ALL' ? {} : { source }),
    ...(state === 'ALL' ? {} : { state })
  }
  const callsQuery = useOperationQuery<Page<CallSummary>>(client, 'CALL-01', {}, filter)
  const calls = callsQuery.data?.data.items ?? []
  const activeId = calls.some((call) => call.call_id === selectedCallId) ? selectedCallId : (calls[0]?.call_id ?? null)

  useEffect(() => {
    setAnswerText('{}')
  }, [activeId])

  const detailQuery = useOperationQuery<CallDetail>(client, 'CALL-03', { call_id: activeId ?? '' }, {}, activeId !== null)
  const detail = detailQuery.data?.data ?? null
  const summary = detail?.summary ?? calls.find((call) => call.call_id === activeId) ?? null
  const resultQuery = useOperationQuery<ResultDocument>(
    client,
    'RES-01',
    { result_id: detail?.result_id ?? '' },
    {},
    detail?.result_id !== null && detail?.result_id !== undefined
  )

  const action = useMutation({
    mutationFn: async ({ routeId, body }: { readonly body: Record<string, unknown>; readonly routeId: string }) => {
      return client.request({
        route: requireRoute(routeId),
        path: { call_id: summary?.call_id ?? '' },
        body
      })
    },
    onSuccess: () => void queryClient.invalidateQueries()
  })

  let parsedAnswer: Record<string, unknown> | null = null
  let answerError: string | null = null
  try {
    const value: unknown = JSON.parse(answerText)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError('The answer must be an object.')
    parsedAnswer = value as Record<string, unknown>
  } catch (error) {
    answerError = error instanceof Error ? error.message : 'Invalid JSON.'
  }

  return (
    <div className="operations-panel operations-panel--split">
      <section className="operation-card operation-card--wide">
        <header>
          <div><h3>Call queue</h3><p>Global policy reviews, user inputs, execution states and terminal outcomes.</p></div>
        </header>
        <div className="operation-toolbar">
          <label><span>Source</span>
            <UiSelect value={source} onChange={(event) => setSource(event.target.value as SourceFilter)}>
              {CALL_SOURCES.map((item) => <option key={item} value={item}>{item}</option>)}
            </UiSelect>
          </label>
          <label><span>State</span>
            <UiSelect value={state} onChange={(event) => setState(event.target.value as CallFilter)}>
              {CALL_STATES.map((item) => <option key={item} value={item}>{item}</option>)}
            </UiSelect>
          </label>
          <span className="settings-note">{calls.length} loaded</span>
        </div>
        {callsQuery.isPending && <div className="empty-state">Loading calls…</div>}
        {callsQuery.error !== null && <ErrorDetail error={normalizeError(callsQuery.error)} />}
        {!callsQuery.isPending && calls.length === 0 && callsQuery.error === null && (
          <div className="empty-state">No Calls match this filter.</div>
        )}
        <SelectionList
          emptyLabel=""
          getId={(item) => item.call_id}
          getTitle={(item) => item.requested_capability}
          items={calls}
          onSelect={setSelectedCallId}
          selectedId={activeId}
          title="Calls"
        />
      </section>

      <div className="operation-stack">
        <QueryCard query={detailQuery} subtitle={activeId === null ? 'Select a Call.' : compactId(activeId)} title="Call inspector">
          {(value) => (
            <>
              {summary !== null && (
                <dl className="fact-grid">
                  <Fact label="State" value={summary.state} />
                  <Fact label="Wait reason" value={summary.wait_reason ?? '—'} />
                  <Fact label="Outcome" value={summary.outcome ?? (summary.outcome_unknown ? 'UNKNOWN' : '—')} />
                  <Fact label="Policy" value={summary.policy_value ?? '—'} />
                  <Fact label="Effect" value={summary.effect_scope ?? '—'} />
                  <Fact label="Revision" value={String(summary.revision)} />
                  <Fact label="Step" value={compactId(summary.step_id ?? '—')} />
                  <Fact label="Parent" value={compactId(summary.parent_call_id ?? '—')} />
                </dl>
              )}

              <div className="action-row">
                {summary?.state === 'WAITING' && summary.wait_reason === 'policy_review' && (
                  <>
                    <UiButton variant="filled" disabled={action.isPending} onClick={() => action.mutate({ routeId: 'CALL-04', body: { expected_revision: summary.revision } })}>
                      <Check size={15} /> Approve
                    </UiButton>
                    <UiButton color="red" variant="light" disabled={action.isPending} onClick={() => action.mutate({ routeId: 'CALL-05', body: { expected_revision: summary.revision } })}>
                      <X size={15} /> Reject
                    </UiButton>
                  </>
                )}
                {summary !== null && summary.state !== 'TERMINAL' && (
                  <UiButton variant="default" disabled={action.isPending} onClick={() => action.mutate({ routeId: 'CALL-06', body: { expected_revision: summary.revision } })}>
                    Cancel
                  </UiButton>
                )}
              </div>

              {summary?.state === 'WAITING' && summary.wait_reason === 'user_input' && (
                <form className="inline-form" onSubmit={(event) => {
                  event.preventDefault()
                  if (parsedAnswer === null) return
                  action.mutate({ routeId: 'CALL-07', body: { expected_revision: summary.revision, answer: parsedAnswer } })
                }}>
                  <label>
                    <span>Structured answer</span>
                    <UiTextarea onChange={(event) => setAnswerText(event.target.value)} spellCheck={false} value={answerText} />
                  </label>
                  {answerError !== null && <p className="settings-note">{answerError}</p>}
                  <div className="action-row">
                    <UiButton variant="filled" disabled={answerError !== null || action.isPending || parsedAnswer === null} type="submit">
                      Submit answer
                    </UiButton>
                  </div>
                </form>
              )}

              {action.error !== null && <ErrorDetail error={normalizeError(action.error)} />}
              {action.isSuccess && <p className="settings-note">Call action accepted.</p>}
              <details>
                <summary>Raw response</summary>
                <pre className="operation-data">{JSON.stringify(value, null, 2)}</pre>
              </details>
            </>
          )}
        </QueryCard>

        {detail?.result_id !== null && detail?.result_id !== undefined && (
          <QueryCard query={resultQuery} subtitle={fieldText(detail.result_id)} title="Result">
            {(result) => (
              <>
                {typeof result.text === 'string' && result.text.length > 0 && <pre className="operation-text">{result.text}</pre>}
                {result.artifact_ids.length > 0 && (
                  <div className="action-row">
                    {result.artifact_ids.map((artifactId) => (
                      <UiButton
                        variant="default"
                        key={artifactId}
                        type="button"
                        onClick={() => void downloadArtifact(client, artifactId)}
                      >
                        <Download size={14} /> Download Artifact
                      </UiButton>
                    ))}
                  </div>
                )}
                {result.structured !== null && (
                  <details open>
                    <summary>Structured content</summary>
                    <pre className="operation-data">{JSON.stringify(result.structured, null, 2)}</pre>
                  </details>
                )}
              </>
            )}
          </QueryCard>
        )}

        <DirectCallForm client={client} />

        <section className="operation-card operation-card--wide">
          <header><div><h3>Batch Call read</h3><p>CORE-08 preserves request order and returns revision-bearing details.</p></div></header>
          <label><span>Call IDs (one per line)</span>
            <UiTextarea onChange={(event) => setBatchText(event.target.value)} rows={4} value={batchText} />
          </label>
        </section>
        {parseIdList(batchText).length > 0 && <CallBatch client={client} ids={parseIdList(batchText)} />}
      </div>
    </div>
  )
}

function CallBatch({ client, ids }: { readonly client: LensApiClient; readonly ids: readonly string[] }) {
  const query = useOperationQuery<BatchReadResponse<CallDetail>>(client, 'CORE-08', {}, { call_ids: ids }, true)
  return (
    <QueryCard query={query} subtitle={`${ids.length} requested`} title="CORE-08 response">
      {(value) => (
        <>
          <p className="settings-note">{value.items.length} found · {value.missing_ids.length} missing · state {value.state_revision}</p>
          <pre className="operation-data">{JSON.stringify(value.items.map((item) => item.summary), null, 2)}</pre>
        </>
      )}
    </QueryCard>
  )
}

function DirectCallForm({ client }: { readonly client: LensApiClient }) {
  const queryClient = useQueryClient()
  const catalog = useCapabilityCatalog(client)
  const capabilities = catalog.data?.data.items ?? []
  const [capabilityId, setCapabilityId] = useState('')
  const [argumentsText, setArgumentsText] = useState('{}')
  const directCall = useDirectCall(client)

  let parsedArguments: Record<string, unknown> | null = null
  let argumentsError: string | null = null
  try {
    const value: unknown = JSON.parse(argumentsText)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError('Arguments must be an object.')
    parsedArguments = value as Record<string, unknown>
  } catch (error) {
    argumentsError = error instanceof Error ? error.message : 'Invalid JSON.'
  }

  return (
    <section className="operation-card operation-card--wide">
      <header>
        <div><h3><Play size={15} /> Direct Call</h3><p>Calls a Capability without a Run using CALL-02.</p></div>
      </header>
      {catalog.isPending && <div className="empty-state">Loading Capability catalog…</div>}
      {catalog.error !== null && <ErrorDetail error={normalizeError(catalog.error)} />}
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault()
          if (parsedArguments === null || capabilityId.length === 0) return
          directCall.mutate(
            { arguments: parsedArguments, capabilityId },
            { onSuccess: () => void queryClient.invalidateQueries() }
          )
        }}
      >
        <label>
          <span>Capability</span>
          <UiSelect onChange={(event) => setCapabilityId(event.target.value)} required value={capabilityId}>
            <option value="">Select a Capability</option>
            {capabilities.map((item: CapabilityCatalogEntry) => (
              <option key={item.capability_id} value={item.capability_id}>{item.name}</option>
            ))}
          </UiSelect>
        </label>
        <label>
          <span>Arguments</span>
          <UiTextarea onChange={(event) => setArgumentsText(event.target.value)} rows={5} spellCheck={false} value={argumentsText} />
        </label>
        {argumentsError !== null && <p className="settings-note">{argumentsError}</p>}
        <div className="action-row">
          <UiButton variant="filled" disabled={directCall.isPending || parsedArguments === null || capabilityId.length === 0} type="submit">
            {directCall.isPending ? 'Calling…' : 'Run direct Call'}
          </UiButton>
        </div>
      </form>
      {directCall.error !== null && <ErrorDetail error={normalizeError(directCall.error)} />}
      {directCall.data !== undefined && (
        <pre className="operation-data">{JSON.stringify(directCall.data, null, 2)}</pre>
      )}
    </section>
  )
}

function Fact({ label, value }: { readonly label: string; readonly value: string }) {
  return <div><dt>{label}</dt><dd>{value}</dd></div>
}
