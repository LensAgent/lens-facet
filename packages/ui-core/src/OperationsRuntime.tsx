import { UiButton } from './controls.js'
import { ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { Page, RuntimeEvent, WireRecord } from '@lens/contracts-types'
import { useStore } from 'zustand'
import { connectionStore } from '@lens/domain'
import { AlertTriangle, Cable, Recycle } from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { QueryCard, compactId, normalizeError, useOperationQuery } from './OperationsPrimitives.js'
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

  const diagnostics = useOperationQuery<WireRecord>(client, 'CORE-19')
  const operations = useOperationQuery<WireRecord>(client, 'CORE-20')
  const storage = useOperationQuery<WireRecord>(client, 'CORE-21')
  const logs = useOperationQuery<Page<WireRecord>>(client, 'CORE-22', {}, { limit: 100 })
  const agentOps = useOperationQuery<Page<WireRecord>>(client, 'CORE-23', {}, { limit: 100 })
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
          <span className={`status-chip ${phase === 'synced' ? 'status-chip--ok' : 'status-chip--warning'}`}>{phase}</span>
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
          <span className={`status-chip ${ROUTE_BY_ID.get('MAINT-01')?.availability === 'registered' ? 'status-chip--ok' : 'status-chip--warning'}`}>required Route</span>
        </header>
        <p className="settings-note">
          MAINT-01 is a facet target contract. The current lens-core commit registers only the background
          MaintenanceController; this control will surface ROUTE_NOT_FOUND until the backend adopts the Route.
        </p>
        <div className="action-row">
          <UiButton
            variant="filled"
            disabled={maintenance.isPending}
            onClick={() => {
              if (window.confirm('Run one maintenance purge/GC cycle now?')) maintenance.mutate()
            }}
            type="button"
          >
            <Recycle size={14} /> Run one cycle
          </UiButton>
        </div>
        {maintenance.error !== null && <ErrorDetail error={normalizeError(maintenance.error)} />}
        {maintenance.data !== undefined && (
          <pre className="operation-data">{JSON.stringify(maintenance.data.data, null, 2)}</pre>
        )}
      </section>

      <section className="operation-card operation-card--wide">
        <header>
          <div><h3><AlertTriangle size={15} /> Attention queue</h3><p>Bounded SSE signals; committed facts are re-read from Routes.</p></div>
          <span className="status-chip status-chip--info">{attention.length} / 50</span>
        </header>
        {attention.length === 0 && <div className="empty-state">No attention-required events retained.</div>}
        <ul className="event-list">
          {attention.map((event) => <AttentionRow event={event} key={`${event.subscription_id}:${event.sequence}`} />)}
        </ul>
      </section>

      <QueryCard query={diagnostics} subtitle="Readiness blockers, revisions and access contract" title="Runtime diagnostics" />
      <QueryCard query={operations} subtitle="Active and unconfirmed Attempt/Call summaries" title="Runtime operations" />
      <QueryCard query={storage} subtitle="Database, Artifact and retention statistics" title="Storage" />
      <QueryCard query={logs} subtitle="Newest structured log records" title="Server logs" />
      <QueryCard query={agentOps} subtitle="Agent lifecycle operation records" title="Agent operations" />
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
