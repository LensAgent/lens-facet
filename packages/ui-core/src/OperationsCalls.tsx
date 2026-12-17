import { requireRoute, type LensApiClient } from '@lens/api-client'
import { normalizeError } from './operation-errors.js'
import type {
  BatchReadResponse,
  CallDetail,
  CallSummary,
  CapabilityCatalogEntry,
  ConfigOptions,
  Page,
  ResultDocument,
  ShellCatalog,
  WorkspaceSummary
} from '@lens/contracts-types'
import { ActionIcon, Button, NativeSelect, SegmentedControl, Textarea, TextInput, Tooltip } from '@mantine/core'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, Download, Play, RefreshCw, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Disclosure, EmptyState, LoadingState } from './presentation.js'
import { ErrorDetail } from './RouteRunner.js'
import { ResizableSplit } from './ResizableSplit.js'
import {
  Fact,
  QueryCard,
  SelectionList,
  compactId,
  downloadArtifact,
  fieldText,
  parseIdList,
  useOperationQuery
} from './OperationsPrimitives.js'
import { useCapabilityCatalog } from './capability-catalog.js'
import { TerminalSession } from './TerminalSession.js'
import { useDirectCall } from './direct-call.js'
import { TurnFileHistory } from './MessageEffects.js'

type CallFilter = 'ALL' | CallSummary['state']
type SourceFilter = 'ALL' | CallSummary['source']

const CALL_STATES: readonly CallFilter[] = ['ALL', 'WAITING', 'QUEUED', 'RUNNING', 'TERMINAL']
const CALL_SOURCES: readonly SourceFilter[] = ['ALL', 'user', 'llm']

export function OperationsCalls({
  client,
  agentId,
  workspaceId,
  workspaces,
  onWorkspaceSelected
}: {
  readonly client: LensApiClient
  readonly agentId: string | null
  readonly workspaceId: string | null
  readonly workspaces: readonly WorkspaceSummary[]
  readonly onWorkspaceSelected: (workspaceId: string) => void
}) {
  const queryClient = useQueryClient()
  const [source, setSource] = useState<SourceFilter>('ALL')
  const [state, setState] = useState<CallFilter>('ALL')
  const [selectedCallId, setSelectedCallId] = useState<string | null>(null)
  const [answerText, setAnswerText] = useState('{}')
  const [batchText, setBatchText] = useState('')

  const filter = {
    limit: 100,
    ...(source === 'ALL' ? {} : { source }),
    ...(state === 'ALL' ? {} : { state })
  }
  const callsQuery = useOperationQuery<Page<CallSummary>>(client, 'CALL-01', {}, filter)
  const calls = callsQuery.data?.data.items ?? []
  const activeId = calls.some((call) => call.call_id === selectedCallId) ? selectedCallId : (calls[0]?.call_id ?? null)

  useEffect(() => {
    setAnswerText('{}')
  }, [activeId])

  const detailQuery = useOperationQuery<CallDetail>(client, 'CALL-03', { call_id: activeId ?? '' }, {}, activeId !== null)
  const detail = detailQuery.data?.data ?? null
  const summary = detail?.summary ?? calls.find((call) => call.call_id === activeId) ?? null
  const resultQuery = useOperationQuery<ResultDocument>(
    client,
    'RES-01',
    { result_id: detail?.result_id ?? '' },
    {},
    detail?.result_id !== null && detail?.result_id !== undefined
  )

  const action = useMutation({
    mutationFn: async ({ routeId, body }: { readonly body: Record<string, unknown>; readonly routeId: string }) => {
      return client.request({
        route: requireRoute(routeId),
        path: { call_id: summary?.call_id ?? '' },
        body
      })
    },
    onSuccess: () => void queryClient.invalidateQueries()
  })

  let parsedAnswer: Record<string, unknown> | null = null
  let answerError: string | null = null
  try {
    const value: unknown = JSON.parse(answerText)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError('The answer must be an object.')
    parsedAnswer = value as Record<string, unknown>
  } catch (error) {
    answerError = error instanceof Error ? error.message : 'Invalid JSON.'
  }

  return (
    <ResizableSplit className="operations-panel operations-panel--split" initialSize={336} maxSize={544} minSize={288} storageKey="operations-calls">
      <section className="operation-card operation-card--wide">
        <header>
          <div><h3>Call queue</h3><p>Global policy reviews, user inputs, execution states and terminal outcomes.</p></div>
        </header>
        <div className="operation-toolbar">
          <label><span>Source</span>
            <NativeSelect value={source} onChange={(event) => setSource(event.target.value as SourceFilter)}>
              {CALL_SOURCES.map((item) => <option key={item} value={item}>{item}</option>)}
            </NativeSelect>
          </label>
          <label><span>State</span>
            <NativeSelect value={state} onChange={(event) => setState(event.target.value as CallFilter)}>
              {CALL_STATES.map((item) => <option key={item} value={item}>{item}</option>)}
            </NativeSelect>
          </label>
          <span className="settings-note">{calls.length} loaded</span>
        </div>
        {callsQuery.isPending && <LoadingState>Loading calls…</LoadingState>}
        {callsQuery.error !== null && <ErrorDetail error={normalizeError(callsQuery.error)} />}
        {!callsQuery.isPending && calls.length === 0 && callsQuery.error === null && (
          <EmptyState>No Calls match this filter.</EmptyState>
        )}
        <SelectionList
          emptyLabel=""
          getId={(item) => item.call_id}
          getTitle={(item) => item.requested_capability}
          items={calls}
          onSelect={setSelectedCallId}
          selectedId={activeId}
          title="Calls"
        />
      </section>

      <div className="operation-stack">
        {summary?.workspace_id != null && ['edit_file', 'patch_file'].includes(summary.capability_id ?? '') &&
          <TurnFileHistory key={summary.call_id} client={client} workspaceId={summary.workspace_id} callIds={[summary.call_id]} disabled={false} />}
        <QueryCard query={detailQuery} subtitle={activeId === null ? 'Select a Call.' : compactId(activeId)} title="Call inspector">
          {(value) => (
            <>
              {summary !== null && (
                <dl className="fact-grid">
                  <Fact label="State" value={summary.state} />
                  <Fact label="Wait reason" value={summary.wait_reason ?? '—'} />
                  <Fact label="Outcome" value={summary.outcome ?? (summary.outcome_unknown ? 'UNKNOWN' : '—')} />
                  <Fact label="Policy" value={summary.policy_value ?? '—'} />
                  <Fact label="Effect" value={summary.effect_scope ?? '—'} />
                  <Fact label="Revision" value={String(summary.revision)} />
                  <Fact label="Step" value={compactId(summary.step_id ?? '—')} />
                  <Fact label="Parent" value={compactId(summary.parent_call_id ?? '—')} />
                  <Fact label="Workspace" value={compactId(summary.workspace_id ?? '—')} />
                </dl>
              )}

              {summary?.capability_id === 'terminal_command_run' && typeof value.arguments?.command === 'string' &&
                (summary.state === 'RUNNING' || (summary.state === 'TERMINAL' && value.arguments.interactive === true)) &&
                <TerminalSession key={summary.call_id} client={client} detail={value} />}
              <div className="action-row">
                {summary?.state === 'WAITING' && summary.wait_reason === 'policy_review' && (
                  <>
                    <Button variant="filled" disabled={action.isPending} onClick={() => action.mutate({ routeId: 'CALL-04', body: { expected_revision: summary.revision } })}>
                      <Check size={15} /> Approve
                    </Button>
                    <Button color="red" variant="light" disabled={action.isPending} onClick={() => action.mutate({ routeId: 'CALL-05', body: { expected_revision: summary.revision } })}>
                      <X size={15} /> Reject
                    </Button>
                  </>
                )}
                {summary !== null && summary.state !== 'TERMINAL' && (
                  <Button variant="default" disabled={action.isPending} onClick={() => action.mutate({ routeId: 'CALL-06', body: { expected_revision: summary.revision } })}>
                    Cancel
                  </Button>
                )}
              </div>

              {summary?.state === 'WAITING' && summary.wait_reason === 'user_input' && (
                <form className="inline-form" onSubmit={(event) => {
                  event.preventDefault()
                  if (parsedAnswer === null) return
                  action.mutate({ routeId: 'CALL-07', body: { expected_revision: summary.revision, answer: parsedAnswer } })
                }}>
                  <label>
                    <span>Structured answer</span>
                    <Textarea onChange={(event) => setAnswerText(event.target.value)} spellCheck={false} value={answerText} />
                  </label>
                  {answerError !== null && <p className="settings-note">{answerError}</p>}
                  <div className="action-row">
                    <Button variant="filled" disabled={answerError !== null || action.isPending || parsedAnswer === null} type="submit">
                      Submit answer
                    </Button>
                  </div>
                </form>
              )}

              {action.error !== null && <ErrorDetail error={normalizeError(action.error)} />}
              {action.isSuccess && <p className="settings-note">Call action accepted.</p>}
              <Disclosure label="Raw response">
                <pre className="operation-data">{JSON.stringify(value, null, 2)}</pre>
              </Disclosure>
            </>
          )}
        </QueryCard>

        {detail?.result_id !== null && detail?.result_id !== undefined && (
          <QueryCard query={resultQuery} subtitle={fieldText(detail.result_id)} title="Result">
            {(result) => (
              <>
                {typeof result.text === 'string' && result.text.length > 0 && <pre className="operation-text">{result.text}</pre>}
                {result.artifact_ids.length > 0 && (
                  <div className="action-row">
                    {result.artifact_ids.map((artifactId) => (
                      <Button
                        variant="default"
                        key={artifactId}
                        type="button"
                        onClick={() => void downloadArtifact(client, artifactId)}
                      >
                        <Download size={14} /> Download Artifact
                      </Button>
                    ))}
                  </div>
                )}
                {result.structured !== null && (
                  <Disclosure defaultOpen label="Structured content">
                    <pre className="operation-data">{JSON.stringify(result.structured, null, 2)}</pre>
                  </Disclosure>
                )}
              </>
            )}
          </QueryCard>
        )}

        <DirectCallForm
          agentId={agentId}
          client={client}
          onWorkspaceSelected={onWorkspaceSelected}
          workspaceId={workspaceId}
          workspaces={workspaces}
        />

        <section className="operation-card operation-card--wide">
          <header><div><h3>Batch Call read</h3><p>CORE-08 preserves request order and returns revision-bearing details.</p></div></header>
          <label><span>Call IDs (one per line)</span>
            <Textarea onChange={(event) => setBatchText(event.target.value)} rows={4} value={batchText} />
          </label>
        </section>
        {parseIdList(batchText).length > 0 && <CallBatch client={client} ids={parseIdList(batchText)} />}
      </div>
    </ResizableSplit>
  )
}

function CallBatch({ client, ids }: { readonly client: LensApiClient; readonly ids: readonly string[] }) {
  const query = useOperationQuery<BatchReadResponse<CallDetail>>(client, 'CORE-08', {}, { call_ids: ids }, true)
  return (
    <QueryCard query={query} subtitle={`${ids.length} requested`} title="CORE-08 response">
      {(value) => (
        <>
          <p className="settings-note">{value.items.length} found · {value.missing_ids.length} missing · state {value.state_revision}</p>
          <pre className="operation-data">{JSON.stringify(value.items.map((item) => item.summary), null, 2)}</pre>
        </>
      )}
    </QueryCard>
  )
}

function DirectCallForm({
  client,
  agentId,
  workspaceId,
  workspaces,
  onWorkspaceSelected
}: {
  readonly client: LensApiClient
  readonly agentId: string | null
  readonly workspaceId: string | null
  readonly workspaces: readonly WorkspaceSummary[]
  readonly onWorkspaceSelected: (workspaceId: string) => void
}) {
  const queryClient = useQueryClient()
  const catalog = useCapabilityCatalog(client)
  const capabilities = catalog.data?.data.items ?? []
  const [capabilityId, setCapabilityId] = useState('')
  const [argumentsText, setArgumentsText] = useState('{}')
  const [commandMode, setCommandMode] = useState<'direct' | 'shell'>('direct')
  const [shellSelection, setShellSelection] = useState<{ readonly projectId: string; readonly workspaceId: string; readonly executablePath: string } | null>(null)
  const [interactive, setInteractive] = useState(false)
  const [script, setScript] = useState('')
  const [cwd, setCwd] = useState('')
  const directCall = useDirectCall(client)
  const options = useOperationQuery<ConfigOptions>(client, 'CORE-15')
  const shellAvailable = capabilityId === 'terminal_command_run' && options.data?.data.shell_discovery_supported === true
  const shellMode = shellAvailable && commandMode === 'shell'
  const projectId = workspaces.find(workspace => workspace.workspace_id === workspaceId)?.project_id ?? ''
  const shellQuery = useOperationQuery<unknown>(client, 'WSP-06', { project_id: projectId, workspace_id: workspaceId ?? '' }, {}, shellMode)
  const shellCatalog = shellQuery.data === undefined ? null : parseShellCatalog(shellQuery.data.data)
  const selectedShell = shellSelection?.projectId === projectId && shellSelection.workspaceId === workspaceId
    ? shellCatalog?.shells.find(shell => shell.executable === shellSelection.executablePath) ?? null
    : null

  let parsedArguments: Record<string, unknown> | null = null
  let argumentsError: string | null = null
  try {
    const value: unknown = JSON.parse(argumentsText)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError('Arguments must be an object.')
    parsedArguments = value as Record<string, unknown>
  } catch (error) {
    argumentsError = error instanceof Error ? error.message : 'Invalid JSON.'
  }
  const callArguments = shellMode
    ? selectedShell !== null && script.trim().length > 0 && !shellQuery.isFetching && shellQuery.error === null
      ? { shell_executable_path: selectedShell.executable, command: script, ...(interactive ? { interactive: true } : {}), ...(cwd.length > 0 ? { cwd } : {}) }
      : null
    : parsedArguments

  return (
    <section className="operation-card operation-card--wide">
      <header>
        <div><h3><Play size={15} /> Direct Call</h3><p>{agentId === null ? 'Open a session and select an Agent to run a direct Call.' : <>Agent <code>{agentId}</code></>}</p></div>
      </header>
      {catalog.isPending && <LoadingState>Loading Capability catalog…</LoadingState>}
      {catalog.error !== null && <ErrorDetail error={normalizeError(catalog.error)} />}
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault()
          if (callArguments === null || capabilityId.length === 0 || agentId === null || workspaceId === null) return
          directCall.mutate(
            { arguments: callArguments, capabilityId, workspaceId, agentId },
            { onSuccess: () => void queryClient.invalidateQueries() }
          )
        }}
      >
        <label>
          <span>Workspace</span>
          <NativeSelect
            disabled={directCall.isPending || workspaces.length === 0}
            onChange={(event) => {
              if (event.target.value.length > 0) {
                setShellSelection(null)
                onWorkspaceSelected(event.target.value)
              }
            }}
            required
            value={workspaceId ?? ''}
          >
            {workspaces.length === 0 && <option value="">No Workspaces available</option>}
            {workspaces.map((workspace) => (
              <option key={workspace.workspace_id} value={workspace.workspace_id}>
                {workspace.name}{workspace.is_default ? ' (default)' : ''}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label>
          <span>Capability</span>
          <NativeSelect onChange={(event) => setCapabilityId(event.target.value)} required value={capabilityId}>
            <option value="">Select a Capability</option>
            {capabilities.map((item: CapabilityCatalogEntry) => (
              <option key={item.capability_id} value={item.capability_id}>{item.name}</option>
            ))}
          </NativeSelect>
        </label>
        {shellAvailable && (
          <SegmentedControl
            aria-label="Command mode"
            data={[{ value: 'direct', label: 'Direct arguments' }, { value: 'shell', label: 'Shell script' }]}
            onChange={(value) => setCommandMode(value as 'direct' | 'shell')}
            value={commandMode}
          />
        )}
        {shellMode ? (
          <>
            <label>
              <span>Shell</span>
              <NativeSelect
                disabled={shellQuery.isFetching || shellCatalog === null}
                onChange={(event) => setShellSelection(workspaceId === null ? null : { projectId, workspaceId, executablePath: event.target.value })}
                required
                value={selectedShell?.executable ?? ''}
              >
                <option value="">Select a Shell</option>
                {shellCatalog?.shells.map(shell => <option key={shell.executable} value={shell.executable}>{shell.kind}: {shell.executable}</option>)}
              </NativeSelect>
            </label>
            <div className="action-row">
              <Tooltip label="Refresh Shells"><ActionIcon aria-label="Refresh Shells" disabled={shellQuery.isFetching || projectId.length === 0 || workspaceId === null} onClick={() => void shellQuery.refetch()} type="button" variant="default"><RefreshCw size={15} /></ActionIcon></Tooltip>
            </div>
            {shellQuery.isFetching && <LoadingState>Loading Shells…</LoadingState>}
            {shellQuery.error !== null && <ErrorDetail error={normalizeError(shellQuery.error)} />}
            {shellQuery.data !== undefined && shellCatalog === null && <p className="settings-note">The Shell catalog is invalid.</p>}
            {shellCatalog?.truncated === true && <p className="settings-note">The Shell catalog is incomplete.</p>}
            {shellCatalog !== null && shellCatalog.shells.length === 0 && <p className="settings-note">No Shells found on this Workspace Executor.</p>}
            <label><input type="checkbox" checked={interactive} onChange={event => setInteractive(event.target.checked)} /> Keep stdin open for interaction</label>
            <label><span>Script</span><Textarea onChange={(event) => setScript(event.target.value)} rows={5} spellCheck={false} value={script} /></label>
            <label><span>Working directory (optional)</span><TextInput onChange={(event) => setCwd(event.target.value)} value={cwd} /></label>
          </>
        ) : (
          <>
            <label>
              <span>Arguments</span>
              <Textarea onChange={(event) => setArgumentsText(event.target.value)} rows={5} spellCheck={false} value={argumentsText} />
            </label>
            {argumentsError !== null && <p className="settings-note">{argumentsError}</p>}
          </>
        )}
        <div className="action-row">
          <Button variant="filled" disabled={directCall.isPending || callArguments === null || capabilityId.length === 0 || agentId === null || workspaceId === null} type="submit">
            {directCall.isPending ? 'Calling…' : 'Run direct Call'}
          </Button>
        </div>
      </form>
      {directCall.error !== null && <ErrorDetail error={normalizeError(directCall.error)} />}
      {directCall.data !== undefined && (
        <pre className="operation-data">{JSON.stringify(directCall.data, null, 2)}</pre>
      )}
    </section>
  )
}

function parseShellCatalog(value: unknown): ShellCatalog | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const catalog = value as Record<string, unknown>
  if (!Array.isArray(catalog.shells) || catalog.shells.length > 32 || typeof catalog.truncated !== 'boolean') return null
  for (const shell of catalog.shells as unknown[]) {
    if (typeof shell !== 'object' || shell === null || Array.isArray(shell)) return null
    const entry = shell as Record<string, unknown>
    if (typeof entry.kind !== 'string' || !['powershell', 'windows-powershell', 'bash', 'sh', 'custom'].includes(entry.kind)
      || typeof entry.executable !== 'string'
      || entry.executable.length === 0 || entry.executable.length > 4096 || entry.executable.includes('\0')) return null
  }
  return value as ShellCatalog
}
