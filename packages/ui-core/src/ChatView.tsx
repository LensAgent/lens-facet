import { LensApiError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import {
  ACTIVE_RUN_STATUSES,
  type AgentDetail,
  type BatchReadResponse,
  type ContextItemSummary,
  type EnqueueMessageResponse,
  type MessageDocument,
  type Page,
  type RunDetail,
  type StepOutputSnapshot
} from '@lens/contracts-types'
import { connectionStore, queryKeys, streamBufferStore, type StreamBufferSnapshot } from '@lens/domain'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, Loader2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useStore } from 'zustand'
import { usePreferences, shouldSubmitOnEnter } from './local-preferences.js'
import { ErrorDetail } from './RouteRunner.js'

/**
 * Chat / session runtime view (Phase 3 of the redesign).
 *
 * Message history comes from Context items (`CTX-01`), hydrated in batch (`CORE-06`) —
 * this is the canonical conversation timeline per Level 2 A7 Context, not a Run/Step
 * execution log. In-flight assistant output is a best-effort overlay only:
 * `CORE-04` (Step output snapshot) is the authoritative baseline; the live
 * `stream.delta` buffer (`packages/domain/src/stream-buffer.ts`) is shown on top of it
 * only while its own version counter is ahead of zero, and is dropped as soon as the
 * committed Message appears in the Context list. SSE is never treated as a source of
 * truth for the final message (`frontend-api-requirements.md` §6.2-6.3).
 */
export function ChatView({ client, agentId }: { readonly client: LensApiClient; readonly agentId: string }) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const queryClient = useQueryClient()
  const synced = phase === 'synced'
  const identity = client.identity.clientId

  const agentQuery = useQuery({
    queryKey: queryKeys.route(identity, 'AG-01', { agent_id: agentId }, {}),
    queryFn: async ({ signal }) => client.request<AgentDetail>({ route: requireRoute('AG-01'), path: { agent_id: agentId }, signal }),
    enabled: synced,
    meta: { readRoute: `/api/v1/agents/${agentId}` }
  })

  const activeRun = agentQuery.data?.data.active_run ?? null
  const runIsActive = activeRun !== null && ACTIVE_RUN_STATUSES.includes(activeRun.status)
  const activeRunId = runIsActive ? activeRun.run_id : null

  const runDetailQuery = useQuery({
    queryKey: queryKeys.route(identity, 'CORE-02', { run_id: activeRunId ?? '' }, {}),
    queryFn: async ({ signal }) => {
      if (activeRunId === null) throw new Error('No active Run.')
      return client.request<RunDetail>({ route: requireRoute('CORE-02'), path: { run_id: activeRunId }, signal })
    },
    enabled: synced && activeRunId !== null,
    meta: activeRunId === null ? {} : { readRoute: `/api/v1/runs/${activeRunId}` }
  })

  const activeStepId = activeRunId === null ? null : (runDetailQuery.data?.data.active_step_id ?? null)

  const stepOutputQuery = useQuery({
    queryKey: queryKeys.route(identity, 'CORE-04', { step_id: activeStepId ?? '' }, {}),
    queryFn: async ({ signal }) => {
      if (activeStepId === null) throw new Error('No active Step.')
      return client.request<StepOutputSnapshot>({ route: requireRoute('CORE-04'), path: { step_id: activeStepId }, signal })
    },
    enabled: synced && activeStepId !== null,
    meta: activeStepId === null ? {} : { readRoute: `/api/v1/steps/${activeStepId}/output` }
  })

  const stepOutput = activeStepId === null ? null : (stepOutputQuery.data?.data ?? null)
  const bufferKey = stepOutput?.attempt_id === null || stepOutput?.attempt_id === undefined
    ? null
    : `${stepOutput.step_id}:${stepOutput.attempt_id}`
  const liveBuffer = useStreamBuffer(bufferKey)
  const liveText = liveBuffer !== null && liveBuffer.version > 0 ? liveBuffer.text : (stepOutput?.text ?? '')
  const showStreamingIndicator = runIsActive && (stepOutput !== null || liveBuffer !== null)

  const contextQuery = useQuery({
    queryKey: queryKeys.route(identity, 'CTX-01', { agent_id: agentId }, { limit: 100, direction: 'forward' }),
    queryFn: async ({ signal }) => client.request<Page<ContextItemSummary>>({
      route: requireRoute('CTX-01'),
      path: { agent_id: agentId },
      query: { limit: 100, direction: 'forward' },
      signal
    }),
    enabled: synced,
    meta: { readRoute: `/api/v1/agents/${agentId}/context` }
  })

  const messageItems = useMemo(
    () => (contextQuery.data?.data.items ?? []).filter((item) => item.kind === 'message'),
    [contextQuery.data]
  )
  const messageIds = useMemo(() => messageItems.map((item) => item.source_id), [messageItems])

  const messagesQuery = useQuery({
    queryKey: queryKeys.route(identity, 'CORE-06', {}, { message_ids: messageIds }),
    queryFn: async ({ signal }) => client.request<BatchReadResponse<MessageDocument>>({
      route: requireRoute('CORE-06'),
      body: { message_ids: messageIds },
      signal
    }),
    enabled: synced && messageIds.length > 0
  })

  const messageById = useMemo(() => {
    const map = new Map<string, MessageDocument>()
    for (const message of messagesQuery.data?.data.items ?? []) map.set(message.message_id, message)
    return map
  }, [messagesQuery.data])

  const [text, setText] = useState('')
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const { enterBehavior } = usePreferences()
  useEffect(() => setIdempotencyKey(crypto.randomUUID()), [text])

  const send = useMutation({
    mutationFn: async (): Promise<EnqueueMessageResponse> => {
      const trimmed = text.trim()
      if (trimmed.length === 0) throw new Error('The message is empty.')
      const response = await client.request<EnqueueMessageResponse>({
        route: requireRoute('AG-02'),
        path: { agent_id: agentId },
        body: { text: trimmed },
        idempotencyKey
      })
      return response.data
    },
    onSuccess: () => {
      setText('')
      setIdempotencyKey(crypto.randomUUID())
      void queryClient.invalidateQueries()
    }
  })

  const loadError = firstError(agentQuery.error, contextQuery.error, messagesQuery.error)
  const disabled = !synced || send.isPending || text.trim().length === 0

  return (
    <div className="chat-view">
      <div className="chat-view__messages">
        {contextQuery.isPending && <div className="empty-state">Loading messages…</div>}
        {!contextQuery.isPending && messageItems.length === 0 && !showStreamingIndicator && (
          <div className="empty-state">No messages yet. Say something below to start the conversation.</div>
        )}
        {messageItems.map((item) => {
          const message = messageById.get(item.source_id)
          return (
            <div key={item.context_item_id} className={`chat-message chat-message--${message?.role ?? 'unknown'}`}>
              <span className="chat-message__role">{roleLabel(message?.role)}</span>
              <p>{message?.body_text ?? '…'}</p>
            </div>
          )
        })}
        {showStreamingIndicator && (
          <div className="chat-message chat-message--assistant chat-message--streaming">
            <span className="chat-message__role"><Loader2 size={13} className="spin" /> Assistant</span>
            <p>{liveText.length === 0 ? 'Thinking…' : liveText}</p>
          </div>
        )}
      </div>

      {loadError !== null && <ErrorDetail error={loadError} />}
      {send.error !== null && <ErrorDetail error={normalizeError(send.error)} />}

      <div className="composer composer--chat">
        <textarea
          className="composer__input"
          placeholder={synced ? 'Send a message…' : 'Waiting for a synchronized connection…'}
          value={text}
          disabled={!synced || send.isPending}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (shouldSubmitOnEnter(event, enterBehavior)) {
              event.preventDefault()
              if (!disabled) send.mutate()
            }
          }}
        />
        <button
          type="button"
          className="composer__submit"
          aria-label="Send message"
          title="Send message"
          disabled={disabled}
          onClick={() => send.mutate()}
        >
          <ArrowUp size={18} />
        </button>
      </div>
    </div>
  )
}

function useStreamBuffer(key: string | null): StreamBufferSnapshot | null {
  const subscribe = useCallback((listener: () => void) => {
    if (key === null) return () => {}
    return streamBufferStore.subscribe(key, listener)
  }, [key])
  const getSnapshot = useCallback(() => (key === null ? null : streamBufferStore.getSnapshot(key)), [key])
  return useSyncExternalStore(subscribe, getSnapshot)
}

function requireRoute(id: string) {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return route
}

function roleLabel(role: MessageDocument['role'] | undefined): string {
  if (role === undefined) return 'Loading'
  return ({ system: 'System', user: 'You', assistant: 'Assistant', tool: 'Tool' } as Record<string, string>)[role] ?? role
}

function firstError(...errors: ReadonlyArray<unknown>): LensApiError | null {
  for (const error of errors) {
    if (error !== null && error !== undefined) return normalizeError(error)
  }
  return null
}

function normalizeError(error: unknown): LensApiError {
  if (error instanceof LensApiError) return error
  return new LensApiError({ message: error instanceof Error ? error.message : 'The operation failed.' })
}
