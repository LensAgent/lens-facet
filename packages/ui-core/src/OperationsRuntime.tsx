import { ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type {
  Page,
  RuntimeDiagnostics,
  RuntimeRecordWindow,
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
  const operations = useOperationQuery<WireRecord>(client, 'CORE-20')
  const storage = useOperationQuery<WireRecord>(client, 'CORE-21')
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

      <QueryCard query={diagnostics} subtitle="Core authorization state and Executor revocation confirmations" title="Runtime diagnostics">
        {(value) => (
          <>
            <dl className="fact-grid">
              <Fact label="Readiness" value={value.readiness.mode} />
              <Fact label="Blockers" value={value.readiness.blockers.join(', ') || 'None'} />
              <Fact label="State revision" value={String(value.state_revision)} />
              <Fact label="Core applied authorization revision" value={value.authorization === null ? 'Unavailable' : String(value.authorization.applied_revision)} />
            </dl>
            {value.authorization === null ? <p className="settings-note">Authorization status is unavailable.</p> : <>
              <p className="settings-note">Core changes are applied at the revision above. Executor confirmation is reported separately.</p>
              <h4>Executor revocation confirmations</h4>
              {Object.keys(value.authorization.revocations).length === 0 ? <EmptyState compact>No Executor revocations recorded.</EmptyState> : (
                <ul aria-label="Executor revocation confirmations" className="event-list">
                  {Object.entries(value.authorization.revocations).flatMap(([clientId, endpoints]) => Object.entries(endpoints).map(([endpoint, status]) => (
                    <li key={`${clientId}:${endpoint}`}>
                      <strong>{endpoint}</strong><code>{clientId}</code><span>Policy revision {status.epoch}</span>
                      <StatusBadge tone={status.state === 'acknowledged' ? 'success' : 'warning'}>{status.state}</StatusBadge>
                    </li>
                  )))}
                </ul>
              )}
            </>}
            <Disclosure label="Complete diagnostics"><pre className="operation-data">{JSON.stringify(value, null, 2)}</pre></Disclosure>
          </>
        )}
      </QueryCard>
      <QueryCard query={operations} subtitle="Current active Call details" title="Runtime operations" />
      <QueryCard query={storage} subtitle="Current storage statistics" title="Storage">
        {(value) => {
          const raw = value.ingress_responses
          const retention = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw as WireRecord : null
          const rawAttempts = value.attempt_requests
          const attempts = typeof rawAttempts === 'object' && rawAttempts !== null && !Array.isArray(rawAttempts) ? rawAttempts as WireRecord : null
          return <>
            {retention !== null && <dl className="fact-grid">
              <Fact label="Idempotency response retention" value={typeof retention.retention_days === 'number' ? `${retention.retention_days} days` : 'Unavailable'} />
              <Fact label="Responses pruned" value={typeof retention.pruned === 'number' ? String(retention.pruned) : 'Unavailable'} />
              <Fact label="Last retention error" value={typeof retention.last_error === 'string' ? retention.last_error : 'None'} />
            </dl>}
            {attempts !== null && <dl className="fact-grid">
              <Fact label="Request snapshot retention" value={typeof attempts.retention_days === 'number' ? `${attempts.retention_days} days` : 'Unavailable'} />
              <Fact label="Minimum snapshots per Agent" value={typeof attempts.minimum_per_agent === 'number' ? String(attempts.minimum_per_agent) : 'Unavailable'} />
              <Fact label="Request snapshots pruned" value={typeof attempts.pruned === 'number' ? String(attempts.pruned) : 'Unavailable'} />
              <Fact label="Last snapshot retention error" value={typeof attempts.last_error === 'string' ? attempts.last_error : 'None'} />
            </dl>}
            <Disclosure label="Complete storage statistics"><pre className="operation-data">{JSON.stringify(value, null, 2)}</pre></Disclosure>
          </>
        }}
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
