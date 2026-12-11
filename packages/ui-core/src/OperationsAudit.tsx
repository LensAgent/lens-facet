import type { LensApiClient } from '@lens/api-client'
import { normalizeError } from './operation-errors.js'
import type { Page, TaskSummary } from '@lens/contracts-types'
import { useEffect, useState } from 'react'
import { SelectionList, useOperationQuery } from './OperationsPrimitives.js'
import { ResizableSplit } from './ResizableSplit.js'
import { ErrorDetail } from './RouteRunner.js'
import { TaskAuditPanel } from './TaskAuditPanel.js'
import { EmptyState } from './presentation.js'

export function OperationsAudit({ client, defaultTaskId = '' }: {
  readonly client: LensApiClient
  readonly defaultTaskId?: string
}) {
  const [selectedTaskId, setSelectedTaskId] = useState(defaultTaskId)
  const tasksQuery = useOperationQuery<Page<TaskSummary>>(client, 'TASK-01', {}, { limit: 100, archive: 'all' }, true)
  const activeTaskId = selectedTaskId || tasksQuery.data?.data.items[0]?.task_id || ''
  useEffect(() => setSelectedTaskId(defaultTaskId), [defaultTaskId])

  return (
    <ResizableSplit className="operations-panel operations-panel--split" initialSize={336} maxSize={544} minSize={288} storageKey="operations-audit">
      <section className="operation-card operation-card--wide">
        <header><div><h3>Audit</h3><p>Select a Task in the current Project to inspect its audit records.</p></div></header>
        {tasksQuery.error !== null && <ErrorDetail error={normalizeError(tasksQuery.error)} />}
        <SelectionList
          title="Tasks"
          emptyLabel={tasksQuery.isPending ? 'Loading Tasks…' : 'No Tasks in this Project.'}
          getId={(item) => item.task_id}
          getTitle={(item) => `${item.title}${item.archived_at === null ? '' : ' · archived'}`}
          items={tasksQuery.data?.data.items ?? []}
          onSelect={setSelectedTaskId}
          selectedId={activeTaskId}
        />
      </section>
      <div className="operation-stack">
        {activeTaskId.length > 0
          ? <TaskAuditPanel key={activeTaskId} client={client} taskId={activeTaskId} />
          : <EmptyState>Select a Task to inspect its audit records.</EmptyState>}
      </div>
    </ResizableSplit>
  )
}
