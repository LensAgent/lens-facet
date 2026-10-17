import type { LensApiClient } from '@lens/api-client'
import type { AgentSummary, Page, TaskDetail, TaskSummary } from '@lens/contracts-types'
import { Button, Input, NativeSelect } from '@mantine/core'
import { Archive, ArchiveRestore, Pencil, Plus, Save, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { EmptyState } from './presentation.js'
import {
  compactId,
  fieldText,
  normalizeError,
  QueryCard,
  SelectionList,
  useOperationMutation,
  useOperationQuery
} from './OperationsPrimitives.js'
import { ErrorDetail } from './RouteRunner.js'
import { ResizableSplit } from './ResizableSplit.js'
import { TaskAuditPanel } from './TaskAuditPanel.js'

type ArchiveFilter = 'active' | 'archived' | 'all'

export function OperationsTasks({
  client,
  defaultTaskId = ''
}: {
  readonly client: LensApiClient
  readonly defaultTaskId?: string
}) {
  const [archive, setArchive] = useState<ArchiveFilter>('active')
  const [selectedTaskId, setSelectedTaskId] = useState(defaultTaskId)
  const [title, setTitle] = useState('')
  const [editedTitle, setEditedTitle] = useState('')
  const [purgeAfter, setPurgeAfter] = useState('')

  const tasksQuery = useOperationQuery<Page<TaskSummary>>(
    client,
    'TASK-01',
    {},
    { limit: 100, archive },
    true
  )
  const activeTaskId = selectedTaskId || tasksQuery.data?.data.items[0]?.task_id || ''
  const detailQuery = useOperationQuery<TaskDetail>(client, 'TASK-03', { task_id: activeTaskId }, {}, activeTaskId.length > 0)
  const agentsQuery = useOperationQuery<Page<AgentSummary>>(
    client,
    'TASK-04',
    { task_id: activeTaskId },
    { limit: 100 },
    activeTaskId.length > 0
  )
  const action = useOperationMutation(client)
  const detail = detailQuery.data?.data.task
  const revision = detail?.revision ?? null

  useEffect(() => setSelectedTaskId(defaultTaskId), [defaultTaskId])
  useEffect(() => {
    if (detail !== undefined) setEditedTitle(detail.title)
  }, [detail?.task_id, detail?.revision])

  const runAction = (routeId: string, destructive = false): void => {
    if (revision === null || activeTaskId.length === 0) return
    if (destructive && window.confirm(`Purge Task ${activeTaskId}? This cannot be undone.`) !== true) return
    if (routeId === 'TASK-08') {
      action.mutate({ routeId, path: { task_id: activeTaskId }, query: { expected_revision: String(revision) } })
      return
    }
    if (routeId === 'TASK-07') {
      action.mutate({ routeId, path: { task_id: activeTaskId }, body: { expected_revision: revision } })
      return
    }
    action.mutate({
      routeId,
      path: { task_id: activeTaskId },
      body: { expected_revision: revision, ...(purgeAfter.trim().length === 0 ? {} : { purge_after: purgeAfter.trim() }) }
    })
  }

  return (
    <ResizableSplit className="operations-panel operations-panel--split" initialSize={336} maxSize={544} minSize={288} storageKey="operations-tasks">
      <section className="operation-card operation-card--wide">
        <header>
          <div>
            <h3>Tasks</h3>
            <p>Create, inspect and move Tasks through their explicit lifecycle.</p>
          </div>
        </header>
        <form className="inline-form" onSubmit={(event) => {
          event.preventDefault()
          if (title.trim().length === 0) return
          action.mutate(
            { routeId: 'TASK-02', body: { title: title.trim() } },
            { onSuccess: () => setTitle('') }
          )
        }}>
          <label><span>New Task title</span><Input onChange={(event) => setTitle(event.target.value)} value={title} /></label>
          <Button variant="filled" disabled={action.isPending || title.trim().length === 0} type="submit">
            <Plus size={14} /> Create
          </Button>
        </form>
        <div className="operation-toolbar">
          <label><span>Lifecycle</span>
            <NativeSelect onChange={(event) => setArchive(event.target.value as ArchiveFilter)} value={archive}>
              <option value="active">Active</option>
              <option value="archived">Archived</option>
              <option value="all">All</option>
            </NativeSelect>
          </label>
        </div>
        {tasksQuery.error !== null && <ErrorDetail error={normalizeError(tasksQuery.error)} />}
        <SelectionList
          emptyLabel={tasksQuery.isPending ? 'Loading Tasks…' : 'No Tasks match this filter.'}
          getId={(item) => item.task_id}
          getTitle={(item) => `${item.title}${item.archived_at === null ? '' : ' · archived'}`}
          items={tasksQuery.data?.data.items ?? []}
          onSelect={setSelectedTaskId}
          selectedId={activeTaskId}
          title="Tasks"
        />
      </section>

      <div className="operation-stack">
        {activeTaskId.length > 0 && <TaskAuditPanel client={client} taskId={activeTaskId} />}
        <QueryCard query={detailQuery} subtitle={compactId(activeTaskId)} title="Task lifecycle">
          {(value) => (
            <>
              <dl className="fact-grid">
                <Fact label="Revision" value={String(value.task.revision)} />
                <Fact label="Root Agents" value={String(value.root_agent_count)} />
                <Fact label="All Agents" value={String(value.total_agent_count)} />
                <Fact label="Active Runs" value={String(value.active_run_count)} />
                <Fact label="Archived" value={value.task.archived_at === null ? 'No' : new Date(value.task.archived_at).toLocaleString()} />
              </dl>
              <form className="inline-form" onSubmit={(event) => {
                event.preventDefault()
                const nextTitle = editedTitle.trim()
                if (nextTitle.length === 0 || action.isPending) return
                action.mutate({
                  routeId: 'CORE-24',
                  path: { task_id: activeTaskId },
                  body: { title: nextTitle, expected_revision: value.task.revision }
                })
              }}>
                <label><span>Task title</span><Input onChange={(event) => setEditedTitle(event.target.value)} value={editedTitle} /></label>
                <Button disabled={action.isPending || editedTitle.trim().length === 0 || value.task.archived_at !== null} leftSection={<Save size={14} />} type="submit">
                  <Pencil size={14} /> Update title
                </Button>
              </form>
              <label><span>Purge after (optional RFC3339 UTC)</span>
                <Input onChange={(event) => setPurgeAfter(event.target.value)} placeholder="2026-09-30T00:00:00Z" value={purgeAfter} />
              </label>
              <div className="action-row">
                <Button variant="default" disabled={revision === null || action.isPending || value.task.archived_at !== null} onClick={() => runAction('TASK-06')} type="button">
                  <Archive size={14} /> Archive
                </Button>
                <Button variant="default" disabled={revision === null || action.isPending || value.task.archived_at === null} onClick={() => runAction('TASK-07')} type="button">
                  <ArchiveRestore size={14} /> Restore
                </Button>
                <Button color="red" variant="light" disabled={revision === null || action.isPending} onClick={() => runAction('TASK-08', true)} type="button">
                  <Trash2 size={14} /> Purge
                </Button>
              </div>
              {action.error !== null && <ErrorDetail error={normalizeError(action.error)} />}
            </>
          )}
        </QueryCard>

        <QueryCard query={agentsQuery} subtitle={`${agentsQuery.data?.data.items?.length ?? 0} loaded`} title="Task Agents">
          {(page) => (
            <ul className="record-list">
              {page.items.map((agent) => (
                <li key={agent.agent_id}>
                  <strong>{agent.name}</strong>
                  <span>{fieldText(agent.model_reference)}</span>
                  <code>{compactId(agent.agent_id)}</code>
                </li>
              ))}
              {page.items.length === 0 && <li><EmptyState compact>No Agents in this Task.</EmptyState></li>}
            </ul>
          )}
        </QueryCard>
      </div>
    </ResizableSplit>
  )
}

function Fact({ label, value }: { readonly label: string; readonly value: string }) {
  return <div><dt>{label}</dt><dd>{value}</dd></div>
}
