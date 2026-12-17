import { LensApiError, requireRoute, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import { normalizeError } from './operation-errors.js'
import type { TurnEffect, TurnEffects } from '@lens/contracts-types'
import { ActionIcon, Alert, Badge, Button, Group, Modal, Tooltip } from '@mantine/core'
import { useInfiniteQuery, useMutation } from '@tanstack/react-query'
import { ClipboardList, Eye, RefreshCw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { message, useMessages, type Messages } from './messages.js'
import { compactId } from './OperationsPrimitives.js'
import { ErrorDetail } from './RouteRunner.js'
import { diffLines } from 'diff'

export function MessageEffects({ client, agentId, turnGroupId }: {
  readonly client: LensApiClient
  readonly agentId: string
  readonly turnGroupId: string
}) {
  const [open, setOpen] = useState(false)
  const t = useMessages()
  const route = ROUTE_BY_ID.get('CTX-17')!
  const path = { agent_id: agentId, turn_group_id: turnGroupId }
  const query = useInfiniteQuery({
    queryKey: ['turn-effects', client.scopeKey, agentId, turnGroupId],
    queryFn: async ({ pageParam, signal }) => parseEffects((await client.request<unknown>({ route, path,
      query: { limit: 50, ...(pageParam === undefined ? {} : { cursor: pageParam }) }, signal })).data, turnGroupId),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: page => page.next_cursor ?? undefined,
    enabled: open
  })
  const pages = query.data?.pages ?? []
  const first = pages[0]
  const items = pages.flatMap(page => page.items)
  const fileGroups = new Map<string, string[]>()
  for (const item of items) {
    if (item.classification !== 'file_candidate') continue
    const group = fileGroups.get(item.workspace_id) ?? []
    group.push(item.call_id)
    fileGroups.set(item.workspace_id, group)
  }
  return <>
    <Tooltip label={t.turnEffects}>
      <ActionIcon aria-label={t.turnEffects} size="sm" variant="subtle" onClick={() => setOpen(true)}><ClipboardList size={15} /></ActionIcon>
    </Tooltip>
    <Modal opened={open} onClose={() => setOpen(false)} title={t.turnEffects}>
      {query.isPending && <p role="status">{t.turnEffectsLoading}</p>}
      {query.error !== null && <><ErrorDetail error={normalizeError(query.error)} />
        <Button size="compact-sm" variant="default" leftSection={<RefreshCw size={14} />} onClick={() => void query.refetch()}>{t.turnEffectsRefresh}</Button></>}
      {first !== undefined && <>
        <Group justify="flex-end"><Tooltip label={t.turnEffectsRefresh}><ActionIcon aria-label={t.turnEffectsRefresh} size="sm" variant="subtle"
          disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw size={14} /></ActionIcon></Tooltip></Group>
        {first.active_run && <Alert color="yellow">{t.turnEffectsActive}</Alert>}
        {first.inventory === 'unlinked_context' && <Alert color="yellow">{t.turnEffectsUnlinked}</Alert>}
        <p className="settings-note">{t.turnEffectsBoundary}</p>
        {items.length === 0 && first.inventory === 'recorded_calls' && <p>{t.turnEffectsNone}</p>}
        <ul>{items.map(item => <li key={item.call_id}>
          <Badge size="sm" variant="light">{classification(item.classification, t)}</Badge>{' '}
          <strong>{item.capability_id}</strong>{' '}<small>{compactId(item.call_id)} · {message(t.effectWorkspace, { id: compactId(item.workspace_id) })}</small>
        </li>)}</ul>
        {query.hasNextPage && <Button size="compact-sm" variant="subtle" loading={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}>{t.showMore}</Button>}
        {!query.hasNextPage && query.error === null && [...fileGroups].map(([workspaceId, callIds]) => <TurnFileHistory
          key={`${workspaceId}:${callIds.join(',')}`} client={client} workspaceId={workspaceId} callIds={callIds} disabled={query.isFetching} />)}
      </>}
    </Modal>
  </>
}

export function TurnFileHistory({ client, workspaceId, callIds, disabled }: {
  readonly client: LensApiClient
  readonly workspaceId: string
  readonly callIds: readonly string[]
  readonly disabled: boolean
}) {
  const t = useMessages()
  const workspace = message(t.effectWorkspace, { id: compactId(workspaceId) })
  const preview = useMutation({ mutationFn: () => readHistory(client, callIds) })
  return <section>
    <h4>{workspace}</h4>
    <Button size="compact-sm" variant="default" leftSection={<Eye size={14} />} aria-label={message(t.turnFileHistoryFor, { workspace })}
      disabled={disabled} loading={preview.isPending} onClick={() => preview.mutate()}>{t.turnFileHistory}</Button>
    {preview.error !== null && <ErrorDetail error={normalizeError(preview.error)} />}
    {preview.data !== undefined && <>
      <ul>{preview.data.calls.map(call => <li key={call.call_id}>
        {compactId(call.call_id)} · {call.found ? call.status : t.turnFileMissing}
        {call.paths.map(path => <HistoryFile key={path} client={client} callId={call.call_id} path={path} />)}
      </li>)}</ul>
    </>}
  </section>
}

function HistoryFile({ client, callId, path }: { readonly client: LensApiClient; readonly callId: string; readonly path: string }) {
  const file = useMutation({ mutationFn: () => readHistory(client, [callId], path) })
  return <div className="file-history__diff">
    <Button size="compact-sm" variant="subtle" loading={file.isPending} onClick={() => file.mutate()}>{path}</Button>
    {file.error !== null && <ErrorDetail error={normalizeError(file.error)} />}
    {file.data?.preview != null && <FileHistoryDiff preview={file.data.preview} />}
  </div>
}

export interface HistoryPreview {
  readonly calls: readonly { readonly call_id: string; readonly found: boolean; readonly status: string; readonly paths: readonly string[] }[]
  readonly preview?: FilePreview | null
}

interface FilePreview {
  readonly path: string
  readonly before_hash: string
  readonly after_hash: string
  readonly before_text: string
  readonly after_text: string
  readonly before_exists: boolean
  readonly after_exists: boolean
  readonly binary: boolean
  readonly truncated: boolean
}
function FileHistoryDiff({ preview }: { readonly preview: FilePreview }) {
  const changes = useMemo(() => preview.binary ? undefined : diffLines(preview.before_text, preview.after_text, { timeout: 100, maxEditLength: 2000 }), [preview])
  return <>
    <p>Before: {preview.before_exists ? preview.before_hash : 'absent'} | After: {preview.after_exists ? preview.after_hash : 'absent'}</p>
    {preview.binary ? <p>Binary content cannot be displayed.</p> : <>
      {preview.truncated && <p>Text preview is truncated; the full file is not shown.</p>}
      {changes === undefined ? <><p>The difference is too large to calculate. Text excerpts follow.</p>
        <div className="file-history__excerpts"><div><h5>Before</h5><pre>{preview.before_text}</pre></div>
          <div><h5>After</h5><pre>{preview.after_text}</pre></div></div></>
        : changes.length === 0 ? <p>No text differences.</p>
          : <><p><span className="file-history__removed">Before, removed</span> | <span className="file-history__added">After, added</span></p>
            <pre aria-label="File differences">{changes.map((change, index) => <span key={index}
              className={change.added ? 'file-history__added' : change.removed ? 'file-history__removed' : undefined}>
              {change.value}{index < changes.length - 1 && !change.value.endsWith('\n') ? '\n' : ''}</span>)}</pre></>}
    </>}
  </>
}

export async function readHistory(client: LensApiClient, callIds: readonly string[], previewPath?: string): Promise<HistoryPreview> {
  const value = (await client.request<unknown>({ route: requireRoute('CALL-08'), body: { call_ids: callIds,
    ...(previewPath === undefined ? {} : { preview_path: previewPath }) } })).data
  if (!isRecord(value) || !Array.isArray(value.calls)
    || value.calls.length !== new Set(callIds).size
    || !value.calls.every(call => isRecord(call) && typeof call.call_id === 'string' && callIds.includes(call.call_id)
      && typeof call.found === 'boolean' && typeof call.status === 'string' && Array.isArray(call.paths)
      && call.paths.every((path: unknown) => typeof path === 'string'))) {
    throw new LensApiError({ code: 'CLIENT_RESPONSE_INVALID', message: 'The file-history preview is incomplete.' })
  }
  if (new Set(value.calls.map(call => (call as { call_id: string }).call_id)).size !== new Set(callIds).size) {
    throw new LensApiError({ code: 'CLIENT_RESPONSE_INVALID', message: 'The file-history preview contains duplicate Calls.' })
  }
  if (previewPath !== undefined && value.preview == null) throw new LensApiError({ code: 'CLIENT_RESPONSE_INVALID', message: 'The recorded file contents are missing.' })
  if (value.preview != null && (!isRecord(value.preview) || typeof value.preview.path !== 'string' || value.preview.path !== previewPath
    || typeof value.preview.before_hash !== 'string' || typeof value.preview.after_hash !== 'string'
    || typeof value.preview.before_text !== 'string' || typeof value.preview.after_text !== 'string'
    || typeof value.preview.binary !== 'boolean' || typeof value.preview.truncated !== 'boolean'
    || typeof value.preview.before_exists !== 'boolean' || typeof value.preview.after_exists !== 'boolean'
    || new TextEncoder().encode(value.preview.before_text).length + new TextEncoder().encode(value.preview.after_text).length > 256 * 1024
    || (value.preview.binary && (value.preview.before_text !== '' || value.preview.after_text !== '')))) {
    throw new LensApiError({ code: 'CLIENT_RESPONSE_INVALID', message: 'The file-content preview is invalid.' })
  }
  return value as unknown as HistoryPreview
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function classification(value: TurnEffect['classification'], t: Messages): string {
  switch (value) {
    case 'pending': return t.effectPending
    case 'unknown': return t.effectUnknown
    case 'coordinator': return t.effectCoordinator
    case 'file_candidate': return t.effectFileCandidate
    case 'other_effect': return t.effectOther
  }
}

function parseEffects(value: unknown, turnGroupId: string): TurnEffects {
  if (!record(value) || value.turn_group_id !== turnGroupId || typeof value.group_state !== 'string' || typeof value.group_kind !== 'string'
    || !revision(value.context_revision) || typeof value.active_run !== 'boolean'
    || !['recorded_calls', 'unlinked_context'].includes(String(value.inventory)) || !Array.isArray(value.items)
    || !(value.next_cursor === null || typeof value.next_cursor === 'string' && value.next_cursor.length > 0)
    || !revision(value.collection_revision) || !value.items.every(effect)) {
    throw new LensApiError({ code: 'CLIENT_RESPONSE_INVALID', message: 'The recorded turn effects are incomplete.' })
  }
  return value as unknown as TurnEffects
}

function effect(value: unknown): boolean {
  return record(value) && typeof value.call_id === 'string' && value.call_id.length > 0
    && typeof value.workspace_id === 'string' && value.workspace_id.length > 0
    && typeof value.capability_id === 'string' && typeof value.effect === 'string' && typeof value.state === 'string'
    && (value.outcome === null || typeof value.outcome === 'string') && typeof value.outcome_unknown === 'boolean'
    && (value.parent_call_id === null || typeof value.parent_call_id === 'string') && revision(value.revision) && revision(value.step_ordinal)
    && ['pending', 'unknown', 'coordinator', 'file_candidate', 'other_effect'].includes(String(value.classification))
}

function revision(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 }
function record(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value) }
