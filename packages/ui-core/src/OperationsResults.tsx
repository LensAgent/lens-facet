import type { LensApiClient } from '@lens/api-client'
import { normalizeError } from './operation-errors.js'
import type { AgentDetail, ArtifactMetadata, BatchReadResponse, Page, ResultDocument } from '@lens/contracts-types'
import { Badge, Button, Input, NativeSelect, Textarea, UnstyledButton } from '@mantine/core'
import { Download, Inbox } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Disclosure, EmptyState } from './presentation.js'
import {
  Fact,
  compactId,
  downloadArtifact,
  fieldText,
  parseIdList,
  QueryCard,
  useOperationMutation,
  useOperationQuery
} from './OperationsPrimitives.js'
import { ErrorDetail } from './RouteRunner.js'
import { TerminalScreenshot } from './TerminalScreenshot.js'

export function OperationsResults({ client }: { readonly client: LensApiClient }) {
  const [resultId, setResultId] = useState('')
  const [includeAgentId, setIncludeAgentId] = useState('')
  const [batchText, setBatchText] = useState('')
  const [artifactTaskId, setArtifactTaskId] = useState('')
  const [artifactAgentId, setArtifactAgentId] = useState('')
  const [artifactMediaType, setArtifactMediaType] = useState('')
  const [artifactOwnership, setArtifactOwnership] = useState<'all' | 'owned' | 'direct'>('all')
  const [selectedArtifactId, setSelectedArtifactId] = useState('')
  const detailQuery = useOperationQuery<ResultDocument>(
    client, 'RES-01', { result_id: resultId.trim() }, {}, resultId.trim().length > 0
  )
  const agentQuery = useOperationQuery<AgentDetail>(
    client, 'AG-01', { agent_id: includeAgentId.trim() }, {}, includeAgentId.trim().length > 0
  )
  const action = useOperationMutation(client)
  const batchIds = parseIdList(batchText)
  const artifactsQuery = useOperationQuery<Page<ArtifactMetadata>>(
    client,
    'CORE-31',
    {},
    {
      limit: 100,
      ownership: artifactOwnership,
      ...(artifactTaskId.trim().length === 0 ? {} : { task_id: artifactTaskId.trim() }),
      ...(artifactAgentId.trim().length === 0 ? {} : { agent_id: artifactAgentId.trim() }),
      ...(artifactMediaType.trim().length === 0 ? {} : { media_type: artifactMediaType.trim() })
    }
  )
  const metadataQuery = useOperationQuery<ArtifactMetadata>(
    client,
    'CORE-32',
    { artifact_id: selectedArtifactId.trim() },
    {},
    selectedArtifactId.trim().length > 0
  )
  const artifacts = artifactsQuery.data?.data.items ?? []

  useEffect(() => {
    if (selectedArtifactId.length > 0 && artifacts.some((artifact) => artifact.artifact_id === selectedArtifactId)) return
    setSelectedArtifactId(artifacts[0]?.artifact_id ?? '')
  }, [artifacts, selectedArtifactId])

  return (
    <div className="operations-panel">
      <section className="operation-card operation-card--wide">
        <header><div><h3><Inbox size={15} /> Results and Artifacts</h3><p>Inspect normalized output, hydrate in batch, include a Result, or download an Artifact.</p></div></header>
        <form className="inline-form" onSubmit={(event) => event.preventDefault()}>
          <label><span>Result ID</span><Input onChange={(event) => setResultId(event.target.value)} placeholder="result:…" value={resultId} /></label>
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
            <TerminalScreenshot client={client} result={result} />
            {result.structured !== null && (
              <Disclosure defaultOpen label="Structured content"><pre className="operation-data">{JSON.stringify(result.structured, null, 2)}</pre></Disclosure>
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
            <label><span>Target Agent ID</span><Input onChange={(event) => setIncludeAgentId(event.target.value)} value={includeAgentId} /></label>
            <Button variant="filled" disabled={action.isPending || agentQuery.data === undefined} type="submit">Include</Button>
          </form>
          {agentQuery.error !== null && <ErrorDetail error={normalizeError(agentQuery.error)} />}
          <p className="settings-note">Context revision {agentQuery.data?.data.session.context_revision ?? '—'}</p>
        </section>

        <section className="operation-card">
          <header><div><h3>Batch Read</h3><p>CORE-07 preserves request order; missing IDs do not fail the request.</p></div></header>
          <label><span>Result IDs (one per line)</span><Textarea onChange={(event) => setBatchText(event.target.value)} rows={5} value={batchText} /></label>
        </section>
      </div>

      {batchIds.length > 0 && <ResultBatch client={client} ids={batchIds} />}

      {detailQuery.data !== undefined && (
        <section className="operation-card operation-card--wide">
          <header><div><h3>Artifacts</h3><p>ART-01 GET supports full bytes or one Range.</p></div></header>
          <div className="action-row">
            {detailQuery.data.data.artifact_ids.map((artifactId) => (
              <Button variant="default" key={artifactId} onClick={() => void downloadArtifact(client, artifactId)} type="button">
                <Download size={14} /> {compactId(artifactId)}
              </Button>
            ))}
            {detailQuery.data.data.artifact_ids.length === 0 && <EmptyState compact>This Result has no Artifact references.</EmptyState>}
          </div>
        </section>
      )}

      <section className="operation-card operation-card--wide">
        <header>
          <div><h3><Inbox size={15} /> Artifact metadata</h3><p>CORE-31 lists safe metadata. CORE-32 never exposes a filesystem path.</p></div>
          <Badge color="blue" variant="light">{artifacts.length} records</Badge>
        </header>
        <div className="inline-form artifact-filter-form">
          <label><span>Task ID</span><Input onChange={(event) => setArtifactTaskId(event.target.value)} placeholder="Optional Task ID" value={artifactTaskId} /></label>
          <label><span>Agent ID</span><Input onChange={(event) => setArtifactAgentId(event.target.value)} placeholder="Optional Agent ID" value={artifactAgentId} /></label>
          <label><span>Media type</span><Input onChange={(event) => setArtifactMediaType(event.target.value)} placeholder="image/png" value={artifactMediaType} /></label>
          <label><span>Ownership</span>
            <NativeSelect onChange={(event) => setArtifactOwnership(event.target.value as typeof artifactOwnership)} value={artifactOwnership}>
              <option value="all">all</option><option value="owned">owned</option><option value="direct">direct</option>
            </NativeSelect>
          </label>
        </div>
        {artifactsQuery.error !== null && <ErrorDetail error={normalizeError(artifactsQuery.error)} />}
        {!artifactsQuery.isPending && artifacts.length === 0 && <EmptyState>No Artifacts match these filters.</EmptyState>}
        {artifacts.length > 0 && (
          <ul className="artifact-metadata-list">
            {artifacts.map((artifact) => (
              <li className={artifact.artifact_id === selectedArtifactId ? 'artifact-metadata-row is-active' : 'artifact-metadata-row'} key={artifact.artifact_id}>
                <UnstyledButton onClick={() => setSelectedArtifactId(artifact.artifact_id)} type="button">
                  <strong>{compactId(artifact.artifact_id)}</strong>
                  <span>{artifact.media_type}</span>
                  <span>{formatBytes(artifact.byte_length)}</span>
                  <time>{new Date(artifact.created_at).toLocaleString()}</time>
                </UnstyledButton>
              </li>
            ))}
          </ul>
        )}
      </section>

      <QueryCard query={metadataQuery} subtitle={selectedArtifactId.length === 0 ? 'Select an Artifact.' : compactId(selectedArtifactId)} title="Artifact detail">
        {(artifact) => (
          <>
            <dl className="fact-grid">
              <Fact label="SHA-256" value={artifact.sha256} />
              <Fact label="Bytes" value={formatBytes(artifact.byte_length)} />
              <Fact label="Media type" value={artifact.media_type} />
              <Fact label="Producer Call" value={compactId(fieldText(artifact.producer_call_id) || '—')} />
              <Fact label="Task" value={compactId(fieldText(artifact.task_id) || '—')} />
              <Fact label="Session" value={compactId(fieldText(artifact.session_id) || '—')} />
              <Fact label="Agent" value={compactId(fieldText(artifact.agent_id) || '—')} />
            </dl>
            <Button leftSection={<Download size={14} />} onClick={() => void downloadArtifact(client, artifact.artifact_id)} type="button">Download Artifact</Button>
          </>
        )}
      </QueryCard>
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

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KiB`
  return `${(value / (1024 * 1024)).toFixed(1)} MiB`
}
