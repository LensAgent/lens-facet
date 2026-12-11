import type { LensApiClient } from '@lens/api-client'
import { normalizeError } from './operation-errors.js'
import type { ClientAccess } from '@lens/contracts-types'
import { Alert, Button, NativeSelect } from '@mantine/core'
import { useState } from 'react'
import { JsonView } from './JsonView.js'
import { useOperationQuery } from './OperationsPrimitives.js'
import { ErrorDetail } from './RouteRunner.js'
import { useExecutors } from './CreateRemoteProject.js'

type AuditSource = 'core' | 'executor'
interface AuditPage {
  readonly items: readonly Record<string, unknown>[]
  readonly next_cursor: string | null
  readonly coverage: Readonly<Record<string, unknown>>
  readonly integrity: string
  readonly ordering: string
}

export function TaskAuditPanel({ client, taskId }: { readonly client: LensApiClient; readonly taskId: string }) {
  const [source, setSource] = useState<AuditSource>('core')
  const [executorId, setExecutorId] = useState('remote')
  const executors = useExecutors(client)
  return <section className="operation-card" aria-label="Task audit">
    <header><div><h3>Task audit</h3><p>Model transport and file access evidence · partial coverage</p></div></header>
    <Alert color="yellow" title="Not a complete enterprise audit">
      Employee identity is not authenticated. Exports are not recorded. Local hash chains are not externally anchored.
      An empty page does not prove no activity occurred.
    </Alert>
    <label><span>Audit source</span><NativeSelect aria-label="Audit source" value={source} onChange={event => setSource(event.target.value as AuditSource)}>
      <option value="core">Core · model transport</option><option value="executor">Executor · file access</option>
    </NativeSelect></label>
    {source === 'executor' && <NativeSelect aria-label="Executor audit location" value={executorId} onChange={event => setExecutorId(event.target.value)} data={(executors.data?.data.items ?? []).map(item => ({ label: item.name, value: item.executor_id }))} />}
    <AuditSourcePage key={`${client.scopeKey}:${taskId}:${source}:${executorId}`} client={client} taskId={taskId} source={source} executorId={executorId} />
  </section>
}

function AuditSourcePage({ client, taskId, source, executorId }: { readonly client: LensApiClient; readonly taskId: string; readonly source: AuditSource; readonly executorId: string }) {
  const [cursors, setCursors] = useState<readonly (string | undefined)[]>([undefined])
  const cursor = cursors[cursors.length - 1]
  const access = useOperationQuery<ClientAccess>(client, 'ACCESS-01')
  const allowed = access.data?.data.permissions.includes('runtime.manage') === true
  const audit = useOperationQuery<AuditPage>(client, 'TASK-AUDIT-01', { task_id: taskId }, {
    source, ...(source === 'executor' ? { executor_id: executorId } : {}), limit: 50, ...(cursor === undefined ? {} : { cursor })
  }, taskId.length > 0 && allowed)
  const data = audit.data?.data
  const refresh = (): void => {
    setCursors([undefined])
    if (cursor === undefined) void audit.refetch()
  }
  return <div className="operation-stack">
    <p>{source === 'executor'
      ? 'Executor-observed RPC events for the requesting declared Core client only. Search is not per-file read coverage.'
      : 'Core-reported model transport. Response headers do not prove stream completion or headquarters gateway receipt.'}</p>
    <div className="action-row">
      <Button variant="default" onClick={refresh} disabled={audit.isFetching || !allowed}>Refresh from first page</Button>
      <span>Page {cursors.length} · sources are paged independently</span>
    </div>
    {access.error !== null && <ErrorDetail error={normalizeError(access.error)} />}
    {access.data !== undefined && !allowed && <Alert color="yellow">Audit access requires runtime management permission.</Alert>}
    {(access.isFetching || audit.isFetching) && <p role="status">Loading audit…</p>}
    {audit.error !== null && <><ErrorDetail error={normalizeError(audit.error)} /><p>Audit history is unavailable, not empty. For stale cursors, refresh from the first page. Older servers may not support this endpoint.</p></>}
    {data !== undefined && audit.error === null && allowed && <>
      <AuditCoverage page={data} />
      <ul className="record-list task-audit-events" aria-label="Audit events">
        {data.items.map((event, index) => <AuditEvent key={`${text(event.segment_id)}:${text(event.sequence)}:${index}`} event={event} />)}
      </ul>
      {data.items.length === 0 && <p>No matching records returned for this source and page. Coverage remains partial.</p>}
      <div className="action-row">
        <Button variant="default" disabled={cursors.length === 1 || audit.isFetching} onClick={() => setCursors(previous => previous.slice(0, -1))}>Previous page</Button>
        <Button variant="default" disabled={data.next_cursor === null || audit.isFetching} onClick={() => {
          const next = data.next_cursor
          if (next !== null) setCursors(previous => [...previous, next])
        }}>Next page</Button>
      </div>
    </>}
  </div>
}

function AuditCoverage({ page }: { readonly page: AuditPage }) {
  return <div>
    {page.coverage.incomplete_tail === true && <Alert color="yellow">An incomplete log tail was excluded. It may represent an in-progress write or interrupted operation.</Alert>}
    <p>Ordering: {page.ordering}. This is not global chronological order. Concurrent appends may require refreshing from page one.</p>
    <details><summary>Coverage and integrity</summary><JsonView value={{ coverage: page.coverage, integrity: page.integrity }} label="Audit coverage" /></details>
  </div>
}

export function AuditEvent({ event }: { readonly event: Readonly<Record<string, unknown>> }) {
  const evidence = object(event.evidence)
  const context = object(event.client_reported_context ?? event.context)
  const denied = event.event_type === 'resource_denied' || event.event_type === 'rpc_rejected'
  return <li>
    <strong>{text(event.event_type)}{denied ? ' · denied' : ''}</strong>
    <span>{text(event.recorded_at)} · {text(event.source)}</span>
    {event.rpc !== undefined && <code>{text(event.rpc)}</code>}
    {event.requested_path != null && <span>Requested path: {text(event.requested_path)}</span>}
    {event.reason_code !== undefined && <span>Reason: {text(event.reason_code)}</span>}
    {event.provider_id !== undefined && <span>Provider: {text(event.provider_id)} · Model: {text(event.model_id)}</span>}
    {event.outcome !== undefined && <span>Outcome: {text(event.outcome)}</span>}
    {Object.keys(context).length > 0 && <span>Call: {text(context.call_id ?? context.callId)} · Attempt: {text(context.attemptId)}</span>}
    {Object.keys(evidence).length > 0 && <dl className="fact-grid">
      <div><dt>Evidence ID</dt><dd>{text(evidence.evidence_id)}</dd></div>
      <div><dt>Returned payload SHA-256</dt><dd><code>{text(evidence.content_sha256)}</code></dd></div>
      <div><dt>Scope / bytes</dt><dd>{text(evidence.scope)} / {text(evidence.returned_bytes)}</dd></div>
      <div><dt>Range</dt><dd>{text(evidence.offset)}–{text(evidence.next_offset)}{evidence.scope === 'directory_listing' ? ' (entry positions)' : ' (bytes)'}</dd></div>
      <div><dt>Returned range complete</dt><dd>{evidence.complete === true ? 'Yes — not an immutable whole-document version' : 'No'}</dd></div>
    </dl>}
    {event.body_sha256 !== undefined && <span>HTTP body SHA-256: <code>{text(event.body_sha256)}</code></span>}
    <details><summary>Event metadata</summary><JsonView value={event} label="Audit event metadata" /></details>
  </li>
}

function text(value: unknown): string { return typeof value === 'string' || typeof value === 'number' ? String(value) : '—' }
function object(value: unknown): Readonly<Record<string, unknown>> { return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {} }
