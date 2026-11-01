import { LensApiError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { CallDetail, CallSummary, WorkspaceSummary } from '@lens/contracts-types'
import { queryKeys } from '@lens/domain'
import { Button, Checkbox, Modal } from '@mantine/core'
import { useMutation, useQuery } from '@tanstack/react-query'
import { diffLines } from 'diff'
import { Eye, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { compactId, normalizeError } from './OperationsPrimitives.js'
import { ErrorDetail } from './RouteRunner.js'

export interface HistoryPreview {
  readonly revertable: boolean
  readonly calls: readonly { readonly call_id: string; readonly found: boolean; readonly status: string; readonly paths: readonly string[] }[]
  readonly conflicts: readonly { readonly call_id: string; readonly path: string; readonly reason: string }[]
  readonly files: readonly { readonly path: string; readonly action: 'restored' | 'deleted' }[]
  readonly preview?: FilePreview | null
}

interface FilePreview {
  readonly path: string
  readonly current_hash: string
  readonly target_hash: string
  readonly current_text: string
  readonly target_text: string
  readonly current_exists: boolean
  readonly target_exists: boolean
  readonly binary: boolean
  readonly truncated: boolean
}

export function FileRevert({ client, calls, workspaces }: {
  readonly client: LensApiClient
  readonly calls: readonly CallSummary[]
  readonly workspaces: readonly WorkspaceSummary[]
}) {
  const [selected, setSelected] = useState<readonly CallSummary[]>([])
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())
  const setWorkspaceBusy = useCallback((workspaceId: string, active: boolean) => setBusy(previous => {
    if (previous.has(workspaceId) === active) return previous
    const next = new Set(previous)
    if (active) next.add(workspaceId); else next.delete(workspaceId)
    return next
  }), [])
  const eligible = calls.filter(call => call.workspace_id !== null && ['edit_file', 'patch_file', 'revert_call'].includes(call.capability_id ?? ''))
  const grouped = new Map<string, CallSummary[]>()
  for (const call of selected) {
    if (call.workspace_id === null) continue
    const group = grouped.get(call.workspace_id) ?? []
    group.push(call)
    grouped.set(call.workspace_id, group)
  }
  if (eligible.length === 0 && selected.length === 0) return null
  return <section className="operation-card operation-card--wide file-revert">
    <header><h3>Revert recorded file changes</h3></header>
    <div className="file-revert__choices">
      {eligible.map(call => <Checkbox key={call.call_id} checked={selected.some(item => item.call_id === call.call_id)}
        disabled={busy.size > 0}
        label={`${call.requested_capability} · ${compactId(call.call_id)} · ${workspaces.find(item => item.workspace_id === call.workspace_id)?.name ?? 'Workspace'}`}
        onChange={event => {
          const checked = event.currentTarget.checked
          setSelected(previous => checked ? [...previous, call] : previous.filter(item => item.call_id !== call.call_id))
        }} />)}
    </div>
    {selected.length > 0 && <Button size="compact-xs" variant="subtle" disabled={busy.size > 0} onClick={() => setSelected([])}>Clear selection</Button>}
    {grouped.size > 1 && <p>Each Workspace is previewed and reverted separately.</p>}
    {[...grouped].map(([workspaceId, items]) => <RevertGroup key={`${workspaceId}:${items.map(item => item.call_id).sort().join(',')}`}
      client={client} workspaceId={workspaceId} name={workspaces.find(item => item.workspace_id === workspaceId)?.name ?? 'Workspace'}
      callIds={items.map(item => item.call_id)} setWorkspaceBusy={setWorkspaceBusy} />)}
  </section>
}

function RevertGroup({ client, workspaceId, name, callIds, setWorkspaceBusy }: {
  readonly client: LensApiClient
  readonly workspaceId: string
  readonly name: string
  readonly callIds: readonly string[]
  readonly setWorkspaceBusy: (workspaceId: string, active: boolean) => void
}) {
  const [confirmation, setConfirmation] = useState(false)
  const [created, setCreated] = useState<CallSummary | null>(null)
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const requestKey = useRef(crypto.randomUUID())
  const submitting = useRef(false)
  const preview = useMutation({ mutationFn: async () => readHistory(client, callIds) })
  const filePreview = useMutation({ mutationFn: async (path: string) => readHistory(client, callIds, path) })
  const execute = useMutation({
    mutationFn: async () => {
      const response = await client.request<unknown>({ route: route('CALL-02'), idempotencyKey: requestKey.current,
        body: { capability_id: 'revert_call', workspace_id: workspaceId, arguments: { call_ids: callIds, force: false } } })
      if (!isRecord(response.data) || typeof response.data.call_id !== 'string' || response.data.call_id.length === 0) {
        throw new LensApiError({ code: 'CLIENT_RESPONSE_INVALID', message: 'The created Call was not identified.' })
      }
      return response.data as unknown as CallSummary
    },
    onSuccess: response => { setCreated(response); setConfirmation(false) },
    onError: () => { setConfirmation(false); setWorkspaceBusy(workspaceId, false) },
    onSettled: () => { submitting.current = false }
  })
  const callId = created?.call_id ?? null
  const detail = useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'CALL-03', { call_id: callId ?? '' }, {}),
    queryFn: async ({ signal }) => client.request<CallDetail>({ route: route('CALL-03'), path: { call_id: callId ?? '' }, signal }),
    enabled: callId !== null,
    refetchInterval: query => query.state.status === 'error' || query.state.data?.data.summary.state === 'TERMINAL' ? false : 1500
  })
  const summary = detail.data?.data.summary ?? created
  const terminal = summary?.state === 'TERMINAL'
  useEffect(() => { if (terminal) setWorkspaceBusy(workspaceId, false) }, [terminal, workspaceId, setWorkspaceBusy])
  const history = useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'CALL-08', {}, { call_ids: callId === null ? [] : [callId] }),
    queryFn: async () => readHistory(client, callId === null ? [] : [callId]),
    enabled: callId !== null && terminal
  })
  const record = history.data?.calls.find(call => call.call_id === callId)
  const historyStatus = record?.found === true && ['COMMITTED', 'ABORTED', 'UNKNOWN'].includes(record.status) ? record.status : 'UNKNOWN'
  const submit = () => {
    if (submitting.current) return
    submitting.current = true
    setWorkspaceBusy(workspaceId, true)
    execute.mutate()
  }

  return <div className="file-revert__group">
    <h4>{name} · {callIds.length} Call{callIds.length === 1 ? '' : 's'}</h4>
    {created === null && <Button size="compact-sm" variant="default" loading={preview.isPending}
      onClick={() => { setSelectedPath(null); filePreview.reset(); preview.mutate() }}>Preview</Button>}
    {preview.error !== null && <ErrorDetail error={normalizeError(preview.error)} />}
    {preview.data !== undefined && created === null && <>
      <p>{preview.data.revertable ? 'Currently revertible' : 'Cannot revert with the current file state'}</p>
      {preview.data.calls.map(call => <p key={call.call_id}>{compactId(call.call_id)} · {call.found ? call.status || 'Status unknown' : 'History missing'}</p>)}
      {preview.data.files.length > 0 && <ul>{preview.data.files.map(file => <li key={file.path}>
        <span>{file.path} · {file.action}</span>{' '}
        <Button size="compact-xs" variant="subtle" leftSection={<Eye size={14} />} aria-label={`View changes: ${file.path}`}
          onClick={() => { setSelectedPath(file.path); filePreview.mutate(file.path) }}>View changes</Button>
      </li>)}</ul>}
      {selectedPath !== null && <div className="file-revert__diff">
        <h5>{selectedPath}</h5>
        {filePreview.isPending && <p role="status">Loading file preview...</p>}
        {filePreview.error !== null && <ErrorDetail error={normalizeError(filePreview.error)} />}
        {filePreview.isSuccess && (filePreview.data.preview == null
          ? <p>File preview is unavailable on this Executor.</p>
          : <FileHistoryDiff preview={filePreview.data.preview} />)}
      </div>}
      {preview.data.conflicts.length > 0 && <ul>{preview.data.conflicts.map((conflict, index) => <li key={`${conflict.call_id}:${conflict.path}:${index}`}>
        {conflict.path || compactId(conflict.call_id)} · {conflict.reason}
      </li>)}</ul>}
      <p>Preview is a snapshot. The Executor checks files again before writing. Terminal and other external effects are not included.</p>
      <Button color="red" leftSection={<RotateCcw size={14} />} disabled={!preview.data.revertable || preview.data.conflicts.length > 0 || preview.data.files.length === 0}
        onClick={() => setConfirmation(true)}>Revert files</Button>
    </>}
    {execute.error !== null && <><ErrorDetail error={normalizeError(execute.error)} />
      <p>If the response was lost, retrying this selection uses the same request key. Check Calls before changing the selection.</p></>}
    {created !== null && <div role="status">
      <p>Revert Call: {summary?.state ?? 'unknown'}{summary?.outcome == null ? '' : ` · ${summary.outcome}`}</p>
      {summary?.error_code != null && <p>{summary.error_code}</p>}
      {summary?.outcome_unknown === true && <p>The final side effect outcome is unknown.</p>}
      {detail.error !== null && <><ErrorDetail error={normalizeError(detail.error)} /><p>Unable to confirm the Call outcome.</p>
        <Button size="compact-xs" variant="subtle" onClick={() => void detail.refetch()}>Refresh Call</Button>
        <Button size="compact-xs" variant="subtle" onClick={() => setWorkspaceBusy(workspaceId, false)}>Stop tracking</Button></>}
      {terminal && <>
        <p>Executor history: {history.isPending ? 'checking' : historyStatus}</p>
        {history.error !== null && <ErrorDetail error={normalizeError(history.error)} />}
        {!history.isPending && historyStatus !== 'COMMITTED' && <p>Some files may have changed. Inspect the file state before another revert.</p>}
        <Button size="compact-xs" variant="subtle" onClick={() => void history.refetch()}>Refresh history</Button>
      </>}
    </div>}
    <Modal opened={confirmation} onClose={() => { if (!execute.isPending) setConfirmation(false) }} title={`Revert files in ${name}`}>
      <p>This writes the listed files in this Workspace. The preview may have changed; conflicts will not be forced.</p>
      <div className="action-row">
        <Button variant="default" disabled={execute.isPending} onClick={() => setConfirmation(false)}>Cancel</Button>
        <Button color="red" loading={execute.isPending} onClick={submit}>Confirm revert</Button>
      </div>
    </Modal>
  </div>
}

function FileHistoryDiff({ preview }: { readonly preview: FilePreview }) {
  const changes = useMemo(() => preview.binary ? undefined : diffLines(preview.current_text, preview.target_text, { timeout: 100, maxEditLength: 2000 }), [preview])
  return <>
    <p>Current: {preview.current_exists ? preview.current_hash : 'absent'} | Restored: {preview.target_exists ? preview.target_hash : 'absent'}</p>
    {preview.binary ? <p>Binary content cannot be displayed.</p> : <>
      {preview.truncated && <p>Text preview is truncated; the full file is not shown.</p>}
      {changes === undefined ? <><p>The difference is too large to calculate. Text excerpts follow.</p>
        <div className="file-revert__excerpts"><div><h5>Current</h5><pre>{preview.current_text}</pre></div>
          <div><h5>Restored</h5><pre>{preview.target_text}</pre></div></div></>
        : changes.length === 0 ? <p>No text differences.</p>
          : <><p><span className="file-revert__removed">Current, removed</span> | <span className="file-revert__added">Restored, added</span></p>
            <pre aria-label="File differences">{changes.map((change, index) => <span key={index}
              className={change.added ? 'file-revert__added' : change.removed ? 'file-revert__removed' : undefined}>
              {change.value}{index < changes.length - 1 && !change.value.endsWith('\n') ? '\n' : ''}</span>)}</pre></>}
    </>}
  </>
}

export async function readHistory(client: LensApiClient, callIds: readonly string[], previewPath?: string): Promise<HistoryPreview> {
  const value = (await client.request<unknown>({ route: route('CALL-08'), body: { call_ids: callIds,
    ...(previewPath === undefined ? {} : { preview_path: previewPath }) } })).data
  if (!isRecord(value) || typeof value.revertable !== 'boolean' || !Array.isArray(value.calls)
    || !Array.isArray(value.conflicts) || !Array.isArray(value.files)
    || value.calls.length !== new Set(callIds).size
    || !value.calls.every(call => isRecord(call) && typeof call.call_id === 'string' && callIds.includes(call.call_id)
      && typeof call.found === 'boolean' && typeof call.status === 'string' && Array.isArray(call.paths)
      && call.paths.every((path: unknown) => typeof path === 'string'))
    || !value.conflicts.every(conflict => isRecord(conflict) && typeof conflict.call_id === 'string' && typeof conflict.path === 'string' && typeof conflict.reason === 'string')
    || !value.files.every(file => isRecord(file) && typeof file.path === 'string' && (file.action === 'restored' || file.action === 'deleted'))) {
    throw new LensApiError({ code: 'CLIENT_RESPONSE_INVALID', message: 'The file-history preview is incomplete.' })
  }
  if (new Set(value.calls.map(call => (call as { call_id: string }).call_id)).size !== new Set(callIds).size) {
    throw new LensApiError({ code: 'CLIENT_RESPONSE_INVALID', message: 'The file-history preview contains duplicate Calls.' })
  }
  if (value.preview != null && (!isRecord(value.preview) || typeof value.preview.path !== 'string' || value.preview.path !== previewPath
    || typeof value.preview.current_hash !== 'string' || typeof value.preview.target_hash !== 'string'
    || typeof value.preview.current_text !== 'string' || typeof value.preview.target_text !== 'string'
    || typeof value.preview.binary !== 'boolean' || typeof value.preview.truncated !== 'boolean'
    || typeof value.preview.current_exists !== 'boolean' || typeof value.preview.target_exists !== 'boolean'
    || new TextEncoder().encode(value.preview.current_text).length + new TextEncoder().encode(value.preview.target_text).length > 256 * 1024
    || (value.preview.binary && (value.preview.current_text !== '' || value.preview.target_text !== '')))) {
    throw new LensApiError({ code: 'CLIENT_RESPONSE_INVALID', message: 'The file-content preview is invalid.' })
  }
  return value as unknown as HistoryPreview
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function route(id: string) {
  const value = ROUTE_BY_ID.get(id)
  if (value === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return value
}
