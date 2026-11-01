import { LensApiError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { TurnEffect, TurnEffects } from '@lens/contracts-types'
import { ActionIcon, Alert, Badge, Button, Group, Modal, Tooltip } from '@mantine/core'
import { useInfiniteQuery } from '@tanstack/react-query'
import { ClipboardList, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { message, useMessages, type Messages } from './messages.js'
import { compactId, normalizeError } from './OperationsPrimitives.js'
import { ErrorDetail } from './RouteRunner.js'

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
      </>}
    </Modal>
  </>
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
