import { LensApiError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import { normalizeError } from './operation-errors.js'
import type { TurnEffect, TurnEffects } from '@lens/contracts-types'
import { ActionIcon, Alert, Badge, Button, Group, Modal, Tooltip } from '@mantine/core'
import { useInfiniteQuery, useMutation } from '@tanstack/react-query'
import { ClipboardList, Eye, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { message, useMessages, type Messages } from './messages.js'
import { compactId } from './OperationsPrimitives.js'
import { ErrorDetail } from './RouteRunner.js'
import { readHistory } from './FileRevert.js'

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

function TurnFileHistory({ client, workspaceId, callIds, disabled }: {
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
      <p>{preview.data.revertable && preview.data.conflicts.length === 0 && preview.data.files.length > 0 ? t.turnFileReady : t.turnFileBlocked}</p>
      <p className="settings-note">{t.turnFileSnapshot}</p>
      <ul>{preview.data.calls.map(call => <li key={call.call_id}>{compactId(call.call_id)} · {call.found ? call.status : t.turnFileMissing}</li>)}</ul>
      {preview.data.files.length > 0 && <ul>{preview.data.files.map(file => <li key={file.path}>
        {file.action === 'restored' ? t.turnFileRestore : t.turnFileDelete}: {file.path}
      </li>)}</ul>}
      {preview.data.conflicts.length > 0 && <ul>{preview.data.conflicts.map((conflict, index) => <li key={`${conflict.call_id}:${conflict.path}:${index}`}>
        {conflict.path || compactId(conflict.call_id)} · {conflict.reason}
      </li>)}</ul>}
    </>}
  </section>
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
