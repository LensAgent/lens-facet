import type { LensApiClient } from '@lens/api-client'
import { normalizeError } from './operation-errors.js'
import type { Page, RunStatus, WireRecord } from '@lens/contracts-types'
import { Checkbox, Input, NativeSelect } from '@mantine/core'
import { useState } from 'react'
import { Disclosure, EmptyState } from './presentation.js'
import { ErrorDetail } from './RouteRunner.js'
import { ResizableSplit } from './ResizableSplit.js'
import {
  QueryCard,
  SelectionList,
  compactId,
  fieldText,
  useOperationQuery
} from './OperationsPrimitives.js'

const RUN_STATUSES: ReadonlyArray<'ALL' | RunStatus> = [
  'ALL', 'READY', 'RUNNING', 'WAITING', 'COMPLETED', 'FAILED', 'CANCELLED', 'INTERRUPTED'
]

export function OperationsHistory({
  client,
  defaultAgentId = ''
}: {
  readonly client: LensApiClient
  readonly defaultAgentId?: string
}) {
  const [agentId, setAgentId] = useState(defaultAgentId)
  const [status, setStatus] = useState<'ALL' | RunStatus>('ALL')
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null)
  const [selectedAttemptId, setSelectedAttemptId] = useState<string | null>(null)
  const [attemptDiagnostics, setAttemptDiagnostics] = useState(false)

  const validAgent = agentId.trim().length > 0
  const runsQuery = useOperationQuery<Page<WireRecord>>(
    client, 'HIST-01',
    { agent_id: agentId.trim() },
    { limit: 100, ...(status === 'ALL' ? {} : { status }) },
    validAgent
  )
  const agentAttemptsQuery = useOperationQuery<Page<WireRecord>>(
    client, 'HIST-03', { agent_id: agentId.trim() }, { limit: 100 }, validAgent
  )

  const runs = runsQuery.data?.data.items ?? []
  const activeRunId = selectedRunId !== null && runs.some((item) => fieldText(item.run_id) === selectedRunId)
    ? selectedRunId
    : (runs[0]?.run_id !== undefined ? fieldText(runs[0].run_id) : null)

  const timelineQuery = useOperationQuery<WireRecord>(
    client, 'CORE-09', { run_id: activeRunId ?? '' },
    { step_limit: 50, call_limit: 100, include_calls: true }, activeRunId !== null
  )
  const stepsQuery = useOperationQuery<Page<WireRecord>>(
    client, 'HIST-02', { run_id: activeRunId ?? '' }, { limit: 100 }, activeRunId !== null
  )
  const steps = stepsQuery.data?.data.items ?? []
  const activeStepId = selectedStepId !== null && steps.some((item) => fieldText(item.step_id) === selectedStepId)
    ? selectedStepId
    : (steps[0]?.step_id !== undefined ? fieldText(steps[0].step_id) : null)

  const stepDetailQuery = useOperationQuery<WireRecord>(client, 'CORE-03', { step_id: activeStepId ?? '' }, {}, activeStepId !== null)
  const stepOutputQuery = useOperationQuery<WireRecord>(client, 'CORE-04', { step_id: activeStepId ?? '' }, {}, activeStepId !== null)
  const stepGoalQuery = useOperationQuery<WireRecord>(client, 'CORE-18', { step_id: activeStepId ?? '' }, {}, activeStepId !== null)
  const stepAttemptsQuery = useOperationQuery<Page<WireRecord>>(client, 'HIST-04', { step_id: activeStepId ?? '' }, { limit: 100 }, activeStepId !== null)
  const partitionsQuery = useOperationQuery<Page<WireRecord>>(client, 'HIST-05', { step_id: activeStepId ?? '' }, { limit: 100 }, activeStepId !== null)
  const stepCallsQuery = useOperationQuery<Page<CallSummaryForList>>(client, 'HIST-06', { step_id: activeStepId ?? '' }, { limit: 100 }, activeStepId !== null)

  const stepAttempts = stepAttemptsQuery.data?.data.items ?? []
  const activeAttemptId = selectedAttemptId !== null && stepAttempts.some((item) => fieldText(item.attempt_id) === selectedAttemptId)
    ? selectedAttemptId
    : (stepAttempts[0]?.attempt_id !== undefined ? fieldText(stepAttempts[0].attempt_id) : null)
  const attemptDetailQuery = useOperationQuery<WireRecord>(
    client, 'HIST-07', { attempt_id: activeAttemptId ?? '' }, { diagnostics: attemptDiagnostics }, activeAttemptId !== null
  )

  return (
    <ResizableSplit className="operations-panel operations-panel--split" initialSize={336} maxSize={544} minSize={288} storageKey="operations-history">
      <section className="operation-card operation-card--wide">
        <header>
          <div><h3>Execution history</h3><p>Trace committed Runs, Steps, Attempts, Partitions and Calls.</p></div>
        </header>
        <form className="operation-toolbar" onSubmit={(event) => event.preventDefault()}>
          <label><span>Agent ID</span>
            <Input onChange={(event) => setAgentId(event.target.value)} placeholder="agent:…" value={agentId} />
          </label>
          <label><span>Status</span>
            <NativeSelect onChange={(event) => setStatus(event.target.value as 'ALL' | RunStatus)} value={status}>
              {RUN_STATUSES.map((item) => <option key={item} value={item}>{item}</option>)}
            </NativeSelect>
          </label>
        </form>

        {!validAgent && <EmptyState>Enter an Agent ID to load history.</EmptyState>}
        {validAgent && runsQuery.error !== null && <ErrorDetail error={normalizeError(runsQuery.error)} />}
        {validAgent && !runsQuery.isPending && runs.length === 0 && runsQuery.error === null && (
          <EmptyState>This Agent has no Runs in the current page.</EmptyState>
        )}

        <h4 className="selection-heading">Runs</h4>
        <SelectionList
          emptyLabel=""
          getId={(item) => fieldText(item.run_id)}
          getTitle={(item) => `${fieldText(item.status)} · ${new Date(fieldText(item.created_at)).toLocaleString()}`}
          items={runs}
          onSelect={(id) => {
            setSelectedRunId(id)
            setSelectedStepId(null)
            setSelectedAttemptId(null)
          }}
          selectedId={activeRunId}
          title="Runs"
        />

        <h4 className="selection-heading">Steps</h4>
        <SelectionList
          emptyLabel={activeRunId === null ? 'Select a Run first.' : 'No Steps on this Run.'}
          getId={(item) => fieldText(item.step_id)}
          getTitle={(item) => `#${fieldText(item.step_ordinal)} ${fieldText(item.state)}`}
          items={steps}
          onSelect={(id) => {
            setSelectedStepId(id)
            setSelectedAttemptId(null)
          }}
          selectedId={activeStepId}
          title="Steps"
        />

        <h4 className="selection-heading">Model Attempts</h4>
        <SelectionList
          emptyLabel={activeStepId === null ? 'Select a Step first.' : 'No ModelAttempts on this Step.'}
          getId={(item) => fieldText(item.attempt_id)}
          getTitle={(item) => `#${fieldText(item.attempt_ordinal)} ${fieldText(item.state)}${item.request_snapshot_state === 'pruned' ? ' · snapshot pruned' : ''}`}
          items={stepAttempts}
          onSelect={setSelectedAttemptId}
          selectedId={activeAttemptId}
          title="Step ModelAttempts"
        />
      </section>

      <div className="operation-stack">
        <QueryCard query={timelineQuery} subtitle={compactId(activeRunId ?? '')} title="Run Timeline">
          {(value) => <pre className="operation-data">{JSON.stringify(value, null, 2)}</pre>}
        </QueryCard>

        {activeStepId !== null && (
          <>
            <QueryCard query={stepDetailQuery} subtitle={compactId(activeStepId)} title="Step detail" />
            <QueryCard query={stepOutputQuery} subtitle="Committed or partial output snapshot" title="Step output">
              {(value) => {
                const text = fieldText(value.text)
                const thinking = fieldText(value.thinking)
                return (
                  <>
                    {text.length > 0 && <pre className="operation-text">{text}</pre>}
                    {thinking.length > 0 && <Disclosure label="Thinking"><pre className="operation-text">{thinking}</pre></Disclosure>}
                    {text.length === 0 && thinking.length === 0 && <EmptyState>No output text retained.</EmptyState>}
                  </>
                )
              }}
            </QueryCard>
            <QueryCard query={stepGoalQuery} subtitle="Bounded Goal view" title="Step Goal" />
            <QueryCard query={partitionsQuery} subtitle="Execution Partitions" title="Partitions" />
            <QueryCard query={stepCallsQuery} subtitle="Calls in model order" title="Step Calls">
              {(page) => <pre className="operation-data">{JSON.stringify(page.items, null, 2)}</pre>}
            </QueryCard>
          </>
        )}

        {activeAttemptId !== null && (
          <QueryCard query={attemptDetailQuery} subtitle={`${compactId(activeAttemptId)} · diagnostics ${attemptDiagnostics ? 'on' : 'off'}`} title="ModelAttempt">
            {(value) => (
              <>
                <Checkbox checked={attemptDiagnostics} className="check-row" label="Include full diagnostics" onChange={(event) => setAttemptDiagnostics(event.target.checked)} />
                {value.request_snapshot_state === 'pruned' && <p role="status">The request snapshot was removed by the retention policy{typeof value.request_snapshot_pruned_at === 'string' ? ` on ${value.request_snapshot_pruned_at}` : ''}. Attempt metadata and usage remain available.</p>}
                <pre className="operation-data">{JSON.stringify(value, null, 2)}</pre>
              </>
            )}
          </QueryCard>
        )}

        <QueryCard query={agentAttemptsQuery} subtitle="All Agent or compaction Attempts" title="Agent attempts" />
      </div>
    </ResizableSplit>
  )
}

type CallSummaryForList = WireRecord & {
  readonly call_id: string
  readonly requested_capability: string
  readonly state: string
}
