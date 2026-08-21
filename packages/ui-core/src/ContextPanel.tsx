import { LensApiError, ROUTE_BY_ID, type LensApiClient, type RouteDefinition } from '@lens/api-client'
import type { ContextItemDetail, ContextItemSummary, MessageDocument, Page } from '@lens/contracts-types'
import { connectionStore, queryKeys } from '@lens/domain'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Lock, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useStore } from 'zustand'
import { ErrorDetail } from './RouteRunner.js'

/**
 * Context viewer/editor for a single Agent's Session.
 *
 * Per Level 2 A7 Context and `docs/design/webui-chat-redesign-plan.md` §2/§8:
 * - The item list is `CTX-01` (`ContextItemSummary`) — summaries only, in ordinal
 *   order, paged with `next_cursor`.
 * - Selecting an item reads `CORE-01` (`ContextItemDetail`) to get the authoritative
 *   `editable`/`locked` flags and `source_route` — the UI never guesses editability
 *   from `kind` itself.
 * - Only `kind: 'message'` items can ever be `editable` (plain, non-assistant,
 *   non-structured Messages per the documented CTX-02 constraint); their text comes
 *   from `MSG-01` via the item's `source_id`. Result/Artifact/Compaction items are
 *   shown read-only here — full Result/Artifact viewers are a separate, unbuilt
 *   feature.
 * - Saving uses `CTX-02` (`PATCH /api/v1/context/:context_item_id`) with
 *   `expected_revision` CAS. Conflicts (`REVISION_CONFLICT`, `CONTEXT_LOCKED`,
 *   `CONTEXT_GROUP_INVALID`) surface via the shared `ErrorDetail` component rather
 *   than being silently retried or overwritten.
 */
export function ContextPanel({ client, agentId }: { readonly client: LensApiClient; readonly agentId: string }) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const identity = client.identity.clientId
  const [cursor, setCursor] = useState<string | undefined>(undefined)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const listQuery = useQuery({
    queryKey: queryKeys.route(identity, 'CTX-01', { agent_id: agentId }, contextQuery(cursor)),
    queryFn: async ({ signal }) => client.request<Page<ContextItemSummary>>({
      route: requireRoute('CTX-01'),
      path: { agent_id: agentId },
      query: contextQuery(cursor),
      signal
    }),
    enabled: phase === 'synced',
    meta: { readRoute: `/api/v1/agents/${agentId}/context` }
  })

  const items = listQuery.data?.data.items ?? []
  const nextCursor = listQuery.data?.data.next_cursor ?? null

  return (
    <div className="context-panel">
      <div className="context-panel__list">
        {listQuery.isPending && <div className="empty-state">Loading context…</div>}
        {listQuery.error !== null && <ErrorDetail error={normalizeError(listQuery.error)} />}
        {!listQuery.isPending && listQuery.error === null && items.length === 0 && (
          <div className="empty-state">This task has no Context items yet.</div>
        )}
        <ul className="context-item-list">
          {items.map((item) => (
            <li key={item.context_item_id}>
              <button
                type="button"
                className={item.context_item_id === selectedId ? 'context-item-row is-active' : 'context-item-row'}
                onClick={() => setSelectedId(item.context_item_id)}
              >
                <span className={`event-kind event-kind--${item.kind}`}>{item.kind}</span>
                <span>#{item.ordinal}</span>
                {!item.visible && <span className="status-chip status-chip--warning">hidden</span>}
              </button>
            </li>
          ))}
        </ul>
        {nextCursor !== null && (
          <button type="button" className="button" onClick={() => setCursor(nextCursor)}>
            <RefreshCw size={14} /> Load more
          </button>
        )}
      </div>
      <div className="context-panel__detail">
        {selectedId === null
          ? <div className="empty-state">Select a Context item to view or edit it.</div>
          : <ContextItemDetailView key={selectedId} client={client} contextItemId={selectedId} />}
      </div>
    </div>
  )
}

function ContextItemDetailView({
  client,
  contextItemId
}: {
  readonly client: LensApiClient
  readonly contextItemId: string
}) {
  const identity = client.identity.clientId
  const queryClient = useQueryClient()

  const detailQuery = useQuery({
    queryKey: queryKeys.route(identity, 'CORE-01', { context_item_id: contextItemId }, {}),
    queryFn: async ({ signal }) => client.request<ContextItemDetail>({
      route: requireRoute('CORE-01'),
      path: { context_item_id: contextItemId },
      signal
    }),
    meta: { readRoute: `/api/v1/context/${contextItemId}` }
  })

  const detail = detailQuery.data?.data ?? null
  const messageId = detail !== null && detail.kind === 'message' ? detail.source_id : null

  const messageQuery = useQuery({
    queryKey: queryKeys.route(identity, 'MSG-01', { message_id: messageId ?? '' }, {}),
    queryFn: async ({ signal }) => {
      if (messageId === null) throw new Error('No Message reference.')
      return client.request<MessageDocument>({ route: requireRoute('MSG-01'), path: { message_id: messageId }, signal })
    },
    enabled: messageId !== null,
    meta: messageId === null ? {} : { readRoute: `/api/v1/messages/${messageId}` }
  })

  const message = messageQuery.data?.data ?? null
  const [draft, setDraft] = useState('')
  useEffect(() => {
    if (message !== null) setDraft(message.body_text)
  }, [message])

  const save = useMutation({
    mutationFn: async () => {
      if (detail === null) throw new Error('Context item is not loaded.')
      return client.request<ContextItemSummary>({
        route: requireRoute('CTX-02'),
        path: { context_item_id: contextItemId },
        body: { expected_revision: detail.revision, body_text: draft }
      })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries()
    }
  })

  if (detailQuery.isPending) return <div className="empty-state">Loading item…</div>
  if (detailQuery.error !== null || detail === null) {
    return <ErrorDetail error={normalizeError(detailQuery.error)} />
  }

  const dirty = message !== null && draft !== message.body_text

  return (
    <div className="context-detail">
      <header>
        <div>
          <strong>#{detail.ordinal} · {detail.kind}</strong>
          <code>{detail.context_item_id}</code>
        </div>
        <div className="context-detail__badges">
          {detail.locked && <span className="status-chip status-chip--warning"><Lock size={12} /> locked</span>}
          <span className={`status-chip status-chip--${detail.editable ? 'ok' : 'info'}`}>
            {detail.editable ? 'editable' : 'read-only'}
          </span>
        </div>
      </header>
      <dl className="context-detail__facts">
        <div><dt>Turn group</dt><dd><code>{detail.turn_group_id}</code></dd></div>
        <div><dt>Source route</dt><dd><code>{detail.source_route}</code></dd></div>
        <div><dt>Revision</dt><dd>{detail.revision}</dd></div>
        <div><dt>Visible</dt><dd>{detail.visible ? 'yes' : 'no'}</dd></div>
      </dl>

      {detail.kind === 'message' && (
        <div className="context-detail__body">
          {messageQuery.isPending && <div className="empty-state">Loading message…</div>}
          {messageQuery.error !== null && <ErrorDetail error={normalizeError(messageQuery.error)} />}
          {message !== null && (
            <>
              <div className="context-detail__body-meta">
                <span>{message.role}</span><span>{message.origin}</span>
              </div>
              {detail.editable ? (
                <>
                  <textarea
                    className="composer__input context-detail__editor"
                    value={draft}
                    disabled={save.isPending}
                    onChange={(event) => setDraft(event.target.value)}
                  />
                  <div className="action-row">
                    <button
                      type="button"
                      className="button button--primary"
                      disabled={!dirty || save.isPending}
                      onClick={() => save.mutate()}
                    >
                      {save.isPending ? 'Saving…' : 'Save'}
                    </button>
                    <button
                      type="button"
                      className="button"
                      disabled={!dirty || save.isPending}
                      onClick={() => setDraft(message.body_text)}
                    >
                      Reset
                    </button>
                  </div>
                  {save.error !== null && <ErrorDetail error={normalizeError(save.error)} />}
                  {save.isSuccess && !dirty && <p className="settings-note">Saved.</p>}
                </>
              ) : (
                <p className="context-detail__readonly-text">{message.body_text}</p>
              )}
            </>
          )}
        </div>
      )}

      {detail.kind !== 'message' && (
        <p className="settings-note">
          Only plain message Context items can be edited in this build. Result/Artifact/Compaction
          content is read-only here (dedicated Result/Artifact viewers are not yet implemented).
        </p>
      )}
    </div>
  )
}

function contextQuery(cursor: string | undefined): Readonly<Record<string, unknown>> {
  return { limit: 50, direction: 'forward', ...(cursor === undefined ? {} : { cursor }) }
}

function requireRoute(id: string): RouteDefinition {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return route
}

function normalizeError(error: unknown): LensApiError {
  if (error instanceof LensApiError) return error
  return new LensApiError({ message: error instanceof Error ? error.message : 'The operation failed.' })
}
