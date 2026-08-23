import { UiButton, UiInput, UiTextarea } from './controls.js'
import type { LensApiClient } from '@lens/api-client'
import type { AgentDetail, BatchReadResponse, ResultDocument } from '@lens/contracts-types'
import { Download, Inbox } from 'lucide-react'
import { useState } from 'react'
import {
  compactId,
  downloadArtifact,
  normalizeError,
  parseIdList,
  QueryCard,
  useOperationMutation,
  useOperationQuery
} from './OperationsPrimitives.js'
import { ErrorDetail } from './RouteRunner.js'

export function OperationsResults({ client }: { readonly client: LensApiClient }) {
  const [resultId, setResultId] = useState('')
  const [includeAgentId, setIncludeAgentId] = useState('')
  const [batchText, setBatchText] = useState('')
  const detailQuery = useOperationQuery<ResultDocument>(
    client, 'RES-01', { result_id: resultId.trim() }, {}, resultId.trim().length > 0
  )
  const agentQuery = useOperationQuery<AgentDetail>(
    client, 'AG-01', { agent_id: includeAgentId.trim() }, {}, includeAgentId.trim().length > 0
  )
  const action = useOperationMutation(client)
  const batchIds = parseIdList(batchText)

  return (
    <div className="operations-panel">
      <section className="operation-card operation-card--wide">
        <header><div><h3><Inbox size={15} /> Results and Artifacts</h3><p>Inspect normalized output, hydrate in batch, include a Result, or download an Artifact.</p></div></header>
        <form className="inline-form" onSubmit={(event) => event.preventDefault()}>
          <label><span>Result ID</span><UiInput onChange={(event) => setResultId(event.target.value)} placeholder="result:…" value={resultId} /></label>
        </form>
        {detailQuery.error !== null && <ErrorDetail error={normalizeError(detailQuery.error)} />}
      </section>

      <QueryCard query={detailQuery} subtitle={resultId.trim().length === 0 ? 'Enter a Result ID.' : compactId(resultId.trim())} title="Result">
        {(result) => (
          <>
            <dl className="fact-grid">
              <Fact label="Outcome" value={result.outcome} />
              <Fact label="Call" value={compactId(result.call_id)} />
              <Fact label="Artifacts" value={String(result.artifact_ids.length)} />
              <Fact label="Truncated" value={String(result.truncated)} />
            </dl>
            {result.text !== null && result.text.length > 0 && <pre className="operation-text">{result.text}</pre>}
            {result.structured !== null && (
              <details open><summary>Structured content</summary><pre className="operation-data">{JSON.stringify(result.structured, null, 2)}</pre></details>
            )}
          </>
        )}
      </QueryCard>

      <div className="operations-grid">
        <section className="operation-card">
          <header><div><h3>Include Result</h3><p>RES-02 with Context revision CAS.</p></div></header>
          <form className="inline-form" onSubmit={(event) => {
            event.preventDefault()
            const contextRevision = agentQuery.data?.data.session.context_revision
            if (contextRevision === undefined || resultId.trim().length === 0 || includeAgentId.trim().length === 0) return
            action.mutate({
              routeId: 'RES-02',
              path: { result_id: resultId.trim() },
              body: { agent_id: includeAgentId.trim(), expected_context_revision: contextRevision }
            })
          }}>
            <label><span>Target Agent ID</span><UiInput onChange={(event) => setIncludeAgentId(event.target.value)} value={includeAgentId} /></label>
            <UiButton variant="filled" disabled={action.isPending || agentQuery.data === undefined} type="submit">Include</UiButton>
          </form>
          {agentQuery.error !== null && <ErrorDetail error={normalizeError(agentQuery.error)} />}
          <p className="settings-note">Context revision {agentQuery.data?.data.session.context_revision ?? '—'}</p>
        </section>

        <section className="operation-card">
          <header><div><h3>Batch Read</h3><p>CORE-07 preserves request order; missing IDs do not fail the request.</p></div></header>
          <label><span>Result IDs (one per line)</span><UiTextarea onChange={(event) => setBatchText(event.target.value)} rows={5} value={batchText} /></label>
        </section>
      </div>

      {batchIds.length > 0 && <ResultBatch client={client} ids={batchIds} />}

      {detailQuery.data !== undefined && (
        <section className="operation-card operation-card--wide">
          <header><div><h3>Artifacts</h3><p>ART-01 GET supports full bytes or one Range.</p></div></header>
          <div className="action-row">
            {detailQuery.data.data.artifact_ids.map((artifactId) => (
              <UiButton variant="default" key={artifactId} onClick={() => void downloadArtifact(client, artifactId)} type="button">
                <Download size={14} /> {compactId(artifactId)}
              </UiButton>
            ))}
            {detailQuery.data.data.artifact_ids.length === 0 && <div className="empty-state">This Result has no Artifact references.</div>}
          </div>
        </section>
      )}
      {action.error !== null && <ErrorDetail error={normalizeError(action.error)} />}
    </div>
  )
}

function ResultBatch({ client, ids }: { readonly client: LensApiClient; readonly ids: readonly string[] }) {
  const query = useOperationQuery<BatchReadResponse<ResultDocument>>(client, 'CORE-07', {}, { result_ids: ids }, true)
  return (
    <QueryCard query={query} subtitle={`${ids.length} requested`} title="CORE-07 response">
      {(value) => (
        <>
          <p className="settings-note">{value.items.length} found · {value.missing_ids.length} missing · state {value.state_revision}</p>
          <pre className="operation-data">{JSON.stringify(value.items, null, 2)}</pre>
        </>
      )}
    </QueryCard>
  )
}

function Fact({ label, value }: { readonly label: string; readonly value: string }) {
  return <div><dt>{label}</dt><dd>{value}</dd></div>
}
