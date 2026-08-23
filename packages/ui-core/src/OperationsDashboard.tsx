import type { LensApiClient } from '@lens/api-client'
import type { CallSummary, ConfigOptions, Page, WireRecord } from '@lens/contracts-types'
import { UnstyledButton } from '@mantine/core'
import { useStore } from 'zustand'
import { connectionStore } from '@lens/domain'
import { Activity, Boxes, Database, ListChecks } from 'lucide-react'
import type { ReactNode } from 'react'
import { useCapabilityCatalog } from './capability-catalog.js'
import { QueryCard, compactId, useOperationQuery } from './OperationsPrimitives.js'
import { EmptyState, StatusBadge } from './presentation.js'
import { useTaskList } from './task-list.js'

export function OperationsDashboard({
  client,
  onOpenTasks
}: {
  readonly client: LensApiClient
  readonly onOpenTasks: (workspaceId: string, taskId: string) => void
}) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const sequence = useStore(connectionStore, (state) => state.sequence)
  const stateRevision = useStore(connectionStore, (state) => state.stateRevision)
  const snapshot = useStore(connectionStore, (state) => state.snapshot)
  const tasks = useTaskList(client)
  const calls = useOperationQuery<Page<CallSummary>>(client, 'CALL-01', {}, { limit: 100 })
  const capabilities = useCapabilityCatalog(client)
  const options = useOperationQuery<ConfigOptions>(client, 'CORE-15')
  const operations = useOperationQuery<WireRecord>(client, 'CORE-20')
  const storage = useOperationQuery<WireRecord>(client, 'CORE-21')
  const waitingCalls = (calls.data?.data.items ?? []).filter((item) => item.state === 'WAITING')

  return (
    <div className="operations-panel">
      <section className="dashboard-hero">
        <div>
          <StatusBadge tone={phase === 'synced' ? 'success' : 'warning'}>{phase}</StatusBadge>
          <h1>Runtime control surface</h1>
          <p>{snapshot === null ? 'Waiting for the committed Snapshot.' : `Instance ${compactId(snapshot.instance_epoch)} · sequence #${sequence}`}</p>
        </div>
        <dl className="metric-row">
          <Metric icon={<ListChecks size={15} />} label="Tasks loaded" value={String(tasks.data?.data.items.length ?? 0)} />
          <Metric icon={<Activity size={15} />} label="Waiting Calls" value={String(waitingCalls.length)} />
          <Metric icon={<Boxes size={15} />} label="Capabilities" value={String(capabilities.data?.data.items.length ?? 0)} />
          <Metric icon={<Database size={15} />} label="Models" value={String(options.data?.data.models.length ?? 0)} />
        </dl>
      </section>

      <section className="operation-card operation-card--wide">
        <header><div><h3>Recent Tasks</h3><p>Select a Task to open its conversation workbench.</p></div></header>
        <div className="record-grid">
          {(tasks.data?.data.items ?? []).slice(0, 12).map((task) => (
            <UnstyledButton className="record-tile" key={task.task_id} onClick={() => onOpenTasks(task.workspace_id, task.task_id)} type="button">
              <strong>{task.title}</strong>
              <span>{task.archived_at === null ? 'Active' : `Archived ${new Date(task.archived_at).toLocaleDateString()}`}</span>
              <code>{compactId(task.task_id)}</code>
            </UnstyledButton>
          ))}
        </div>
        {(tasks.data?.data.items ?? []).length === 0 && <EmptyState>No Tasks are loaded yet.</EmptyState>}
      </section>

      <div className="operations-grid">
        <QueryCard query={calls} subtitle={`${waitingCalls.length} waiting attention`} title="Call queue" />
        <QueryCard query={operations} subtitle={compactId(stateRevision ?? '—')} title="Runtime operations" />
        <QueryCard query={storage} subtitle="Bounded storage facts" title="Storage" />
      </div>

      <section className="operation-card operation-card--wide">
        <header><div><h3>Committed Snapshot</h3><p>RT-01 is the synchronization source after subscription readiness.</p></div></header>
        <pre className="operation-data">{snapshot === null ? 'No Snapshot retained.' : JSON.stringify(snapshot, null, 2)}</pre>
      </section>
    </div>
  )
}

function Metric({ icon, label, value }: { readonly icon: ReactNode; readonly label: string; readonly value: string }) {
  return (
    <div className="metric">
      <dt>{icon} {label}</dt>
      <dd>{value}</dd>
    </div>
  )
}
