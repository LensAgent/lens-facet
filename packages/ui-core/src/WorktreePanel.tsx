import { LensApiError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { CallDetail, CallSummary, ProjectSummary, ResultDocument, WorkspaceSummary } from '@lens/contracts-types'
import { queryKeys } from '@lens/domain'
import { Alert, Button, Code, Group, NativeSelect, Stack, Text, TextInput } from '@mantine/core'
import { useMutation, useQuery } from '@tanstack/react-query'
import { GitBranch, RefreshCw, Square } from 'lucide-react'
import { useRef, useState } from 'react'
import { normalizeError } from './OperationsPrimitives.js'
import { ErrorDetail } from './RouteRunner.js'
import { RegisteredWorktrees } from './RegisteredWorktrees.js'

interface WorktreeRequest {
  readonly key: string
  readonly source: string
  readonly destination: string
  readonly executor: string
  readonly sourceRoot: number
  readonly destinationRoot: number
  readonly directory: string
  readonly branch: string
  readonly callId: string | null
  readonly projectAttempted: boolean
}

interface WorktreeResult {
  readonly path: string
  readonly branch: string
  readonly commit: string
}

export function WorktreePanel({ client, projectId, sourceWorkspaceId, workspaces, onProjectCreated }: {
  readonly client: LensApiClient
  readonly projectId: string
  readonly sourceWorkspaceId: string
  readonly workspaces: readonly WorkspaceSummary[]
  readonly onProjectCreated: (projectId: string) => void
}) {
  const storageKey = 'lens-facet.worktree:' + client.scopeKey + ':' + projectId
  const [saved] = useState(() => readRequest(storageKey))
  const [pending, setPending] = useState<WorktreeRequest | null>(saved.request)
  const [storageError, setStorageError] = useState<string | null>(saved.error)
  const [destinationId, setDestinationId] = useState(sourceWorkspaceId)
  const [sourceRoot, setSourceRoot] = useState('0')
  const [destinationRoot, setDestinationRoot] = useState('0')
  const [directory, setDirectory] = useState('')
  const [branch, setBranch] = useState('')
  const [projectName, setProjectName] = useState('')
  const submitting = useRef(false)
  const source = workspaces.find(workspace => workspace.workspace_id === sourceWorkspaceId)
  const destinations = workspaces.filter(workspace => source?.executor_id !== undefined && workspace.executor_id === source.executor_id)
  const destination = destinations.find(workspace => workspace.workspace_id === destinationId)

  const save = (request: WorktreeRequest): boolean => {
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(request))
      setPending(request)
      setStorageError(null)
      return true
    } catch {
      setStorageError('Browser session storage is unavailable. Keep this view open and inspect the Call before another attempt.')
      return false
    }
  }

  const createCall = useMutation({
    mutationFn: async (request: WorktreeRequest) => {
      const response = await client.request<CallSummary>({ route: route('CALL-02'), idempotencyKey: request.key, body: {
        capability_id: 'git_worktree_create', workspace_id: request.source, arguments: {
          target_workspace_id: request.destination, source_root_index: request.sourceRoot,
          target_root_index: request.destinationRoot, target_name: request.directory, branch: request.branch
        }
      } })
      if (typeof response.data.call_id !== 'string' || response.data.call_id.length === 0) {
        throw new LensApiError({ code: 'CLIENT_RESPONSE_INVALID', message: 'The created Call was not identified.' })
      }
      return response.data.call_id
    },
    onSuccess: (callId, request) => {
      const updated = { ...request, callId }
      if (!save(updated)) setPending(updated)
    },
    onSettled: () => { submitting.current = false }
  })
  const callId = pending?.callId ?? null
  const detail = useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'CALL-03', { call_id: callId ?? '' }, {}),
    queryFn: ({ signal }) => client.request<CallDetail>({ route: route('CALL-03'), path: { call_id: callId ?? '' }, signal }),
    enabled: callId !== null,
    refetchInterval: query => query.state.status === 'error' || query.state.data?.data.summary.state === 'TERMINAL' ? false : 1500
  })
  const summary = detail.data?.data.summary
  const resultId = summary?.outcome === 'success' ? detail.data?.data.result_id ?? null : null
  const result = useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'RES-01', { result_id: resultId ?? '' }, {}),
    queryFn: async ({ signal }) => {
      const response = await client.request<ResultDocument>({ route: route('RES-01'), path: { result_id: resultId ?? '' }, signal })
      const value = record(response.data.structured)
      if (value === null || typeof value.path !== 'string' || value.path.length === 0 || value.branch !== pending?.branch
        || typeof value.commit !== 'string' || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(value.commit)) {
        throw new LensApiError({ code: 'CLIENT_RESPONSE_INVALID', message: 'The Worktree result could not be verified.' })
      }
      return { path: value.path, branch: value.branch, commit: value.commit } as WorktreeResult
    },
    enabled: resultId !== null
  })
  const cancel = useMutation({
    mutationFn: () => client.request({ route: route('CALL-06'), path: { call_id: callId ?? '' }, body: { expected_revision: summary?.revision } }),
    onSettled: () => void detail.refetch()
  })
  const createProject = useMutation({
    mutationFn: async () => {
      if (pending === null || pending.callId === null || result.data === undefined) throw new Error('The Worktree result is unavailable.')
      const response = await client.request<ProjectSummary>({ route: route('PRJ-02'), body: {
        name: projectName.trim(), workspace_paths: [result.data.path], executor_id: pending.executor,
        create_if_missing: false, worktree_call_id: pending.callId
      } })
      if (typeof response.data.project_id !== 'string' || response.data.project_id.length === 0) {
        throw new LensApiError({ code: 'CLIENT_RESPONSE_INVALID', message: 'The created Project was not identified.' })
      }
      return response
    },
    onSuccess: response => {
      try { window.sessionStorage.removeItem(storageKey) } catch { /* The Project is already created. */ }
      onProjectCreated(response.data.project_id)
    }
  })

  const submit = (request: WorktreeRequest): void => {
    if (submitting.current) return
    submitting.current = true
    createCall.mutate(request)
  }
  const start = (): void => {
    if (source?.executor_id === undefined || destination === undefined) return
    const request: WorktreeRequest = {
      key: crypto.randomUUID(), source: sourceWorkspaceId, destination: destination.workspace_id, executor: source.executor_id,
      sourceRoot: Number(sourceRoot), destinationRoot: Number(destinationRoot), directory: directory.trim(), branch: branch.trim(),
      callId: null, projectAttempted: false
    }
    if (save(request)) submit(request)
  }
  const clear = (): void => {
    try { window.sessionStorage.removeItem(storageKey) } catch {
      setStorageError('Browser session storage is unavailable; tracking could not be cleared.')
      return
    }
    setPending(null)
    setStorageError(null)
    createCall.reset()
    createProject.reset()
  }
  const startProject = (): void => {
    if (pending === null || !save({ ...pending, projectAttempted: true })) return
    createProject.mutate()
  }

  return <Stack className="project-modal__list-pane workspace-manager" gap="sm">
    <h3>Create Git Worktree</h3>
    {storageError !== null && <Alert color="red">{storageError}</Alert>}
    {storageError !== null && pending === null && <Group><Button variant="subtle" onClick={clear}>Discard saved tracking</Button></Group>}
    {pending === null && <>
      <Text size="sm">Source: {source?.name ?? 'Workspace'}</Text>
      <NativeSelect label="Source root" value={sourceRoot} data={(source?.paths ?? []).map((path, index) => ({ value: String(index), label: path }))}
        onChange={event => setSourceRoot(event.currentTarget.value)} />
      <NativeSelect label="Destination Workspace" value={destination?.workspace_id ?? ''}
        data={destinations.map(workspace => ({ value: workspace.workspace_id, label: workspace.name }))}
        onChange={event => { setDestinationId(event.currentTarget.value); setDestinationRoot('0') }} />
      <NativeSelect label="Destination root" value={destinationRoot} data={(destination?.paths ?? []).map((path, index) => ({ value: String(index), label: path }))}
        onChange={event => setDestinationRoot(event.currentTarget.value)} />
      <TextInput label="New directory name" value={directory} onChange={event => setDirectory(event.currentTarget.value)} />
      <TextInput label="New branch" value={branch} onChange={event => setBranch(event.currentTarget.value)} />
      <Group><Button leftSection={<GitBranch size={15} />} onClick={start} disabled={storageError !== null || source?.paths.length === 0
        || destination === undefined || destination.paths.length === 0 || !directory.trim() || !branch.trim()}>Create Worktree</Button></Group>
    </>}
    {pending !== null && <>
      <Text size="sm">Branch: <Code>{pending.branch}</Code> | Directory: <Code>{pending.directory}</Code></Text>
      {callId === null && <>
        <Alert color="yellow">The Call response has not been confirmed. Resume uses the same request identity.</Alert>
        <Group><Button variant="default" loading={createCall.isPending} onClick={() => submit(pending)}>Resume request</Button>
          <Button variant="subtle" disabled={createCall.isPending} onClick={clear}>Discard tracking</Button></Group>
      </>}
      {createCall.error !== null && <ErrorDetail error={normalizeError(createCall.error)} />}
      {callId !== null && <>
        <Text size="sm" role="status">Call: {summary?.state ?? 'loading'}{summary?.outcome == null ? '' : ' | ' + summary.outcome}</Text>
        {summary?.error_code != null && <Text size="sm">{summary.error_code}</Text>}
        {summary?.outcome_unknown === true && <Alert color="yellow">The final outcome is unknown. Inspect the destination and branch before another attempt.</Alert>}
        {detail.error !== null && <><ErrorDetail error={normalizeError(detail.error)} />
          <Button variant="subtle" leftSection={<RefreshCw size={14} />} onClick={() => void detail.refetch()}>Refresh Call</Button></>}
        {summary !== undefined && summary.state !== 'TERMINAL' && <Group><Button variant="default" leftSection={<Square size={14} />}
          loading={cancel.isPending} onClick={() => cancel.mutate()}>Cancel Call</Button></Group>}
        {cancel.error !== null && <ErrorDetail error={normalizeError(cancel.error)} />}
        {summary?.state === 'TERMINAL' && summary.outcome !== 'success' && <Group><Button variant="subtle" onClick={clear}>New Worktree</Button></Group>}
        {summary?.outcome === 'success' && resultId === null && <Alert color="red">The completed Call has no Result.</Alert>}
        {result.error !== null && <ErrorDetail error={normalizeError(result.error)} />}
        {result.data !== undefined && <>
          <Text size="sm">Worktree: <Code>{result.data.path}</Code></Text>
          <Text size="sm">Commit: <Code>{result.data.commit}</Code></Text>
          <TextInput label="Derived Project name" value={projectName} disabled={pending.projectAttempted || createProject.isPending}
            onChange={event => setProjectName(event.currentTarget.value)} />
          {pending.projectAttempted && <Alert color="yellow">The Project creation response is unconfirmed. Check the Project list before retrying.</Alert>}
          {createProject.error !== null && <ErrorDetail error={normalizeError(createProject.error)} />}
          <Group>
            {!pending.projectAttempted && <Button loading={createProject.isPending} disabled={!projectName.trim()} onClick={startProject}>Create and open Project</Button>}
            {pending.projectAttempted && !createProject.isPending && <Button variant="default" onClick={() => save({ ...pending, projectAttempted: false })}>I checked the Project list</Button>}
            <Button variant="subtle" disabled={createProject.isPending} onClick={clear}>New Worktree</Button>
          </Group>
        </>}
      </>}
    </>}
    {pending === null && <RegisteredWorktrees client={client} projectId={projectId} onProjectCreated={onProjectCreated} />}
  </Stack>
}

function route(id: string) {
  const value = ROUTE_BY_ID.get(id)
  if (value === undefined) throw new Error('Missing Route: ' + id)
  return value
}

function record(value: unknown): Readonly<Record<string, unknown>> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Readonly<Record<string, unknown>> : null
}

function readRequest(key: string): { request: WorktreeRequest | null; error: string | null } {
  try {
    const raw = window.sessionStorage.getItem(key)
    if (raw === null) return { request: null, error: null }
    const value = record(JSON.parse(raw))
    if (value === null || typeof value.key !== 'string' || typeof value.source !== 'string' || typeof value.destination !== 'string'
      || typeof value.executor !== 'string' || !Number.isSafeInteger(value.sourceRoot) || !Number.isSafeInteger(value.destinationRoot)
      || typeof value.directory !== 'string' || typeof value.branch !== 'string' || !(value.callId === null || typeof value.callId === 'string')
      || typeof value.projectAttempted !== 'boolean') throw new Error('Invalid saved request.')
    return { request: value as unknown as WorktreeRequest, error: null }
  } catch {
    return { request: null, error: 'The saved Worktree request is unavailable. Inspect Calls before starting another operation.' }
  }
}
