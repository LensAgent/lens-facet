import { ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type {
  Page,
  RuntimeDiagnostics,
  RuntimeOperations,
  RuntimeRecordWindow,
  RuntimeStorageStats,
  RuntimeEvent,
  TraceRecord,
  WireRecord,
  OpenApiDocument
} from '@lens/contracts-types'
import { Button } from '@mantine/core'
import { useStore } from 'zustand'
import { connectionStore } from '@lens/domain'
import { AlertTriangle, Cable, Recycle } from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { QueryCard, compactId, normalizeError, useOperationQuery } from './OperationsPrimitives.js'
import { Disclosure, EmptyState, StatusBadge } from './presentation.js'
import { ErrorDetail } from './RouteRunner.js'

export function OperationsRuntime({ client }: { readonly client: LensApiClient }) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const detail = useStore(connectionStore, (state) => state.detail)
  const sequence = useStore(connectionStore, (state) => state.sequence)
  const stateRevision = useStore(connectionStore, (state) => state.stateRevision)
  const metadataRevision = useStore(connectionStore, (state) => state.metadataRevision)
  const configDigest = useStore(connectionStore, (state) => state.configDigest)
  const pairDigest = useStore(connectionStore, (state) => state.pairDigest)
  const contractDigest = useStore(connectionStore, (state) => state.runtimeContractDigest)
  const snapshot = useStore(connectionStore, (state) => state.snapshot)
  const attention = useStore(connectionStore, (state) => state.attention)

  const diagnostics = useOperationQuery<RuntimeDiagnostics>(client, 'CORE-19')
  const operations = useOperationQuery<RuntimeOperations>(client, 'CORE-20')
  const storage = useOperationQuery<RuntimeStorageStats>(client, 'CORE-21')
  const logs = useOperationQuery<Page<WireRecord>>(client, 'CORE-22', {}, { limit: 100 })
  const agentOps = useOperationQuery<Page<WireRecord>>(client, 'CORE-23', {}, { limit: 100 })
  const openApi = useOperationQuery<OpenApiDocument>(client, 'CORE-33')
  const metrics = useOperationQuery<string>(client, 'CORE-34')
  const traces = useOperationQuery<RuntimeRecordWindow<TraceRecord>>(client, 'CORE-35', {}, { limit: 100 })
  const queryClient = useQueryClient()
  const maintenance = useMutation({
    mutationFn: async () => client.request({
      route: ROUTE_BY_ID.get('MAINT-01')!,
      body: { confirm: true }
    }),
    onSuccess: () => void queryClient.invalidateQueries()
  })

  return (
    <div className="operations-panel">
      <section className="operation-card operation-card--wide">
        <header>
          <div>
            <h3><Cable size={15} /> Connection</h3>
            <p>{detail}</p>
          </div>
          <StatusBadge tone={phase === 'synced' ? 'success' : 'warning'}>{phase}</StatusBadge>
        </header>
        <dl className="fact-grid">
          <Fact label="Sequence" value={sequence === null ? '—' : `#${sequence}`} />
          <Fact label="State revision" value={stateRevision ?? '—'} />
          <Fact label="Metadata revision" value={metadataRevision ?? '—'} />
          <Fact label="Config digest" value={compactId(configDigest ?? '—', 28)} title={configDigest ?? undefined} />
          <Fact label="Pair digest" value={compactId(pairDigest ?? '—', 28)} title={pairDigest ?? undefined} />
          <Fact label="Contract digest" value={compactId(contractDigest ?? '—', 28)} title={contractDigest ?? undefined} />
        </dl>
        {snapshot !== null && (
          <p className="settings-note">
            Snapshot generated at <time>{new Date(snapshot.generated_at).toLocaleString()}</time>; instance{' '}
            <code>{snapshot.instance_epoch}</code>.
          </p>
        )}
      </section>

      <section className="operation-card operation-card--wide">
        <header>
          <div><h3><Recycle size={15} /> Maintenance cycle</h3><p>Explicit archived Task purge followed by Artifact GC.</p></div>
          <StatusBadge tone={ROUTE_BY_ID.get('MAINT-01')?.availability === 'registered' ? 'success' : 'warning'}>required Route</StatusBadge>
        </header>
        <p className="settings-note">
          MAINT-01 is a facet target contract. The current lens-core commit registers only the background
          MaintenanceController; this control will surface ROUTE_NOT_FOUND until the backend adopts the Route.
        </p>
        <div className="action-row">
          <Button
            variant="filled"
            disabled={maintenance.isPending}
            onClick={() => {
              if (window.confirm('Run one maintenance purge/GC cycle now?')) maintenance.mutate()
            }}
            type="button"
          >
            <Recycle size={14} /> Run one cycle
          </Button>
        </div>
        {maintenance.error !== null && <ErrorDetail error={normalizeError(maintenance.error)} />}
        {maintenance.data !== undefined && (
          <pre className="operation-data">{JSON.stringify(maintenance.data.data, null, 2)}</pre>
        )}
      </section>

      <section className="operation-card operation-card--wide">
        <header>
          <div><h3><AlertTriangle size={15} /> Attention queue</h3><p>Bounded SSE signals; committed facts are re-read from Routes.</p></div>
          <StatusBadge tone="info">{attention.length} / 50</StatusBadge>
        </header>
        {attention.length === 0 && <EmptyState>No attention-required events retained.</EmptyState>}
        <ul className="event-list">
          {attention.map((event) => <AttentionRow event={event} key={`${event.subscription_id}:${event.sequence}`} />)}
        </ul>
      </section>

      <QueryCard query={diagnostics} subtitle="Readiness blockers, revisions and access contract" title="Runtime diagnostics">
        {(value) => (
          <>
            <dl className="fact-grid">
              <Fact label="Readiness" value={`${value.readiness.status}${value.readiness.blocker_code === null ? '' : ` · ${value.readiness.blocker_code}`}`} />
              <Fact label="State revision" value={value.state_revision} />
              <Fact label="Metadata revision" value={value.metadata_revision} />
              <Fact label="Pending restart" value={String(value.pending_restart.length)} />
              <Fact label="Runtime contract" value={compactId(value.runtime_contract_digest, 28)} title={value.runtime_contract_digest} />
            </dl>
            <Disclosure label="Access contract"><pre className="operation-data">{JSON.stringify(value.access_contract, null, 2)}</pre></Disclosure>
          </>
        )}
      </QueryCard>
      <QueryCard query={operations} subtitle="Active and unconfirmed Attempt/Call summaries" title="Runtime operations">
        {(value) => (
          <>
            <dl className="fact-grid">
              <Fact label="Active Attempts" value={String(value.active_attempt_ids.length)} />
              <Fact label="Active Calls" value={String(value.active_call_ids.length)} />
              <Fact label="Unconfirmed Attempts" value={String(value.unconfirmed_attempt_ids.length)} />
              <Fact label="Unconfirmed Calls" value={String(value.unconfirmed_call_ids.length)} />
            </dl>
            <Disclosure label="Scheduler and recovery"><pre className="operation-data">{JSON.stringify({ scheduler: value.scheduler, recovery: value.recovery, maintenance: value.maintenance }, null, 2)}</pre></Disclosure>
          </>
        )}
      </QueryCard>
      <QueryCard query={storage} subtitle="Database, Artifact and retention statistics" title="Storage">
        {(value) => (
          <>
            <dl className="fact-grid">
              <Fact label="Database size" value={value.database.size_bytes} />
              <Fact label="Artifact files" value={value.artifacts.file_count} />
              <Fact label="Referenced Artifacts" value={value.artifacts.referenced_count} />
              <Fact label="Artifact bytes" value={value.artifacts.bytes} />
              <Fact label="Purge mode" value={value.retention.purge_mode} />
            </dl>
            <Disclosure label="Entity counts"><pre className="operation-data">{JSON.stringify(value.database.entity_counts, null, 2)}</pre></Disclosure>
          </>
        )}
      </QueryCard>
      <QueryCard query={logs} subtitle="Newest structured log records" title="Server logs" />
      <QueryCard query={agentOps} subtitle="Agent lifecycle operation records" title="Agent operations" />
      <QueryCard query={traces} subtitle="Bounded redacted HTTP request traces" title="HTTP traces">
        {(value) => (
          <div className="runtime-trace-list">
            {value.items.length === 0 && <EmptyState compact>No HTTP traces recorded.</EmptyState>}
            {value.items.map((trace) => (
              <article className="runtime-trace-row" key={`${trace.sequence}:${trace.span_id}`}>
                <div><strong>{trace.method}</strong><code>{trace.route}</code></div>
                <div><span className={trace.status >= 400 ? 'runtime-trace-status is-error' : 'runtime-trace-status'}>{trace.status}</span><span>{trace.duration_ms} ms</span><time>{new Date(trace.ended_at).toLocaleString()}</time></div>
                {trace.error_code !== null && <em>{trace.error_code}</em>}
              </article>
            ))}
            {value.has_more && <p className="settings-note">More trace records are available after sequence {value.next_sequence ?? '—'}.</p>}
          </div>
        )}
      </QueryCard>
      <QueryCard query={metrics} subtitle="Prometheus text exposition" title="Prometheus metrics">
        {(value) => <pre className="operation-text">{value}</pre>}
      </QueryCard>
      <QueryCard query={openApi} subtitle="Generated OpenAPI 3.1 document" title="OpenAPI document">
        {(value) => <pre className="operation-data">{JSON.stringify(value, null, 2)}</pre>}
      </QueryCard>
    </div>
  )
}

function Fact({ label, title, value }: { readonly label: string; readonly title?: string | undefined; readonly value: string }) {
  return (
    <div title={title}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}

function AttentionRow({ event }: { readonly event: RuntimeEvent }) {
  if (event.kind !== 'attention.required') {
    return <li><strong>Runtime notice</strong><code>{event.kind}</code><time>{new Date(event.occurred_at).toLocaleTimeString()}</time></li>
  }
  return (
    <li>
      <strong>{event.code}</strong>
      <code>{event.entity_type}: {event.entity_id}</code>
      <time>{new Date(event.occurred_at).toLocaleTimeString()}</time>
    </li>
  )
}
