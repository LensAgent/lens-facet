import { LensApiError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import {
  ACTIVE_RUN_STATUSES,
  type AgentDetail,
  type AgentSummary,
  type BatchReadResponse,
  type CallSummary,
  type CompactionResponse,
  type ContextItemSummary,
  type EnqueueMessageResponse,
  type MessageDocument,
  type Page,
  type RunDetail,
  type RunSummary,
  type StepOutputSnapshot
} from '@lens/contracts-types'
import { connectionStore, queryKeys, streamBufferStore, type StreamBufferSnapshot } from '@lens/domain'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, Ban, Check, CircleAlert, Loader2, RotateCcw, Wrench, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useStore } from 'zustand'
import { getDraft, setDraft } from './draft-store.js'
import { usePreferences, shouldSubmitOnEnter } from './local-preferences.js'
import { compactId } from './OperationsPrimitives.js'
import { ErrorDetail } from './RouteRunner.js'
import { useSlashCommand, type SlashCategoryConfig, type SlashTopCommandConfig } from './slash-command.js'
import { SlashMenu } from './SlashMenu.js'
import { useTaskList } from './task-list.js'

interface RunTimelineResponse {
  readonly run: Readonly<Record<string, unknown>>
  readonly steps: Page<Readonly<Record<string, unknown>>>
  readonly current_attempts: readonly Readonly<Record<string, unknown>>[]
  readonly calls: Page<CallSummary> | null
  readonly state_revision: string
}

export type CallActionRoute = 'CALL-04' | 'CALL-05' | 'CALL-06' | 'CALL-07'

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
 *
 * "/" command menu (2026-08-17): `/agent` switches which Agent/Subagent in this Task
 * the view is showing (there is no "current model" to switch here — `model_reference`
 * has no edit Route once an Agent exists, see `AgentsPanel.tsx`). `/provider` is a
 * navigation shortcut to Settings → Models. `/task` (renamed from `/session`
 * 2026-08-22 — see design doc §6.18 on the real "Task" vs. "Session" naming
 * collision this sitewide wording change is meant to resolve) switches to a
 * different Task.
 * `/compact` (2026-08-17) runs a manual, synchronous full Context compaction
 * (`CTX-13 POST /api/v1/agents/:agent_id/context/compact`) using the Agent's current
 * `session.context_revision` (from `AG-01`) as the CAS token; `pivot_turn_group_id` is
 * left unset so the server picks its own default preserved recent segment (per
 * `harness-level3/store.ts#buildCompactionSource`, a byte-budget from the newest
 * TurnGroup backwards) — there is no pivot picker in this UI yet.
 *
 * Draft persistence (2026-08-21): this component fully unmounts on every Task/Agent
 * switch (`App.tsx` renders it with `key={activeAgentId}`), which would otherwise
 * silently drop an in-progress, unsent draft the moment you look at a different
 * Task — the opposite of Tasks feeling like independently-running parallel tabs you
 * can freely switch between. `text` is seeded from and written through to
 * `draft-store.ts`'s in-memory `Map` (keyed by `agentId`), so switching away and
 * back restores exactly what you were typing.
 */
export function ChatView({
  client,
  agentId,
  agents,
  onSwitchAgent,
  onSwitchSession,
  onOpenSettingsTab,
  showRuntimeDetails = true
}: {
  readonly client: LensApiClient
  readonly agentId: string
  readonly agents: readonly AgentSummary[]
  readonly onSwitchAgent: (agentId: string) => void
  readonly onSwitchSession: (workspaceId: string, taskId: string) => void
  readonly onOpenSettingsTab: (tab: 'models') => void
  readonly showRuntimeDetails?: boolean
}) {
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
  const recentRunsQuery = useQuery({
    queryKey: queryKeys.route(identity, 'HIST-01', { agent_id: agentId }, { limit: 10 }),
    queryFn: async ({ signal }) => client.request<Page<RunSummary>>({
      route: requireRoute('HIST-01'),
      path: { agent_id: agentId },
      query: { limit: 10 },
      signal
    }),
    enabled: synced,
    meta: { readRoute: `/api/v1/agents/${agentId}/runs` }
  })
  const recentRuns = recentRunsQuery.data?.data.items ?? []
  const trackedRun = activeRun ?? recentRuns[0] ?? null
  const trackedRunId = trackedRun?.run_id ?? null
  const runIsActive = activeRun !== null && ACTIVE_RUN_STATUSES.includes(activeRun.status)

  const runDetailQuery = useQuery({
    queryKey: queryKeys.route(identity, 'CORE-02', { run_id: trackedRunId ?? '' }, {}),
    queryFn: async ({ signal }) => {
      if (trackedRunId === null) throw new Error('No tracked Run.')
      return client.request<RunDetail>({ route: requireRoute('CORE-02'), path: { run_id: trackedRunId }, signal })
    },
    enabled: synced && trackedRunId !== null && showRuntimeDetails,
    meta: trackedRunId === null ? {} : { readRoute: `/api/v1/runs/${trackedRunId}` }
  })

  const activeStepId = trackedRunId === null ? null : (runDetailQuery.data?.data.active_step_id ?? null)

  const stepOutputQuery = useQuery({
    queryKey: queryKeys.route(identity, 'CORE-04', { step_id: activeStepId ?? '' }, {}),
    queryFn: async ({ signal }) => {
      if (activeStepId === null) throw new Error('No active Step.')
      return client.request<StepOutputSnapshot>({ route: requireRoute('CORE-04'), path: { step_id: activeStepId }, signal })
    },
    enabled: synced && activeStepId !== null,
    meta: activeStepId === null ? {} : { readRoute: `/api/v1/steps/${activeStepId}/output` }
  })

  const timelineQuery = useQuery({
    queryKey: queryKeys.route(identity, 'CORE-09', { run_id: trackedRunId ?? '' }, { step_limit: 50, call_limit: 100, include_calls: true }),
    queryFn: async ({ signal }) => {
      if (trackedRunId === null) throw new Error('No tracked Run.')
      return client.request<RunTimelineResponse>({
        route: requireRoute('CORE-09'),
        path: { run_id: trackedRunId },
        query: { step_limit: 50, call_limit: 100, include_calls: true },
        signal
      })
    },
    enabled: synced && trackedRunId !== null,
    meta: trackedRunId === null ? {} : { readRoute: `/api/v1/runs/${trackedRunId}/timeline` }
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
    () => (contextQuery.data?.data.items ?? []).filter((item) => item.kind === 'message' && item.visible),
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

  const [text, setTextState] = useState(() => getDraft(agentId))
  const setText = (value: string): void => {
    setTextState(value)
    setDraft(agentId, value)
  }
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const { enterBehavior } = usePreferences()
  useEffect(() => setIdempotencyKey(crypto.randomUUID()), [text])

  const taskListQuery = useTaskList(client)

  const contextRevision = agentQuery.data?.data.session.context_revision ?? null

  const compact = useMutation({
    mutationFn: async (): Promise<CompactionResponse> => {
      if (contextRevision === null) throw new Error('The Agent context has not loaded yet.')
      const response = await client.request<CompactionResponse>({
        route: requireRoute('CTX-13'),
        path: { agent_id: agentId },
        body: { expected_context_revision: contextRevision }
      })
      return response.data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries()
    }
  })

  const runAction = useMutation({
    mutationFn: async (input: {
      readonly routeId: 'AG-03' | 'AG-04'
      readonly body: Readonly<Record<string, unknown>>
    }) => client.request({
      route: requireRoute(input.routeId),
      path: { agent_id: agentId },
      body: input.body
    }),
    onSuccess: () => void queryClient.invalidateQueries()
  })

  const callAction = useMutation({
    mutationFn: async (input: {
      readonly routeId: CallActionRoute
      readonly callId: string
      readonly body: Readonly<Record<string, unknown>>
    }) => client.request({
      route: requireRoute(input.routeId),
      path: { call_id: input.callId },
      body: input.body
    }),
    onSuccess: () => void queryClient.invalidateQueries()
  })

  const topCommands = useMemo<readonly SlashTopCommandConfig[]>(() => [
    { id: 'agent', label: '/agent', description: 'Switch which Agent/Subagent you are talking to' },
    { id: 'provider', label: '/provider', description: 'Open Settings → Models to connect a provider', action: () => onOpenSettingsTab('models') },
    { id: 'task', label: '/task', description: 'Switch to a different task' },
    { id: 'compact', label: '/compact', description: 'Summarize older messages to free up context', action: () => compact.mutate() }
  ], [onOpenSettingsTab, compact])

  const categories = useMemo<readonly SlashCategoryConfig[]>(() => [
    {
      id: 'agent',
      label: 'Switch Agent',
      items: agents
        .filter((agent) => agent.agent_id !== agentId)
        .map((agent) => ({ id: agent.agent_id, label: agent.name, description: agent.is_subagent ? 'Subagent' : 'Root Agent' })),
      onPick: (item) => onSwitchAgent(item.id)
    },
    {
      id: 'task',
      label: 'Switch task',
      items: (taskListQuery.data?.data.items ?? []).map((task) => ({ id: task.task_id, label: task.title })),
      onPick: (item) => {
        const task = taskListQuery.data?.data.items.find((candidate) => candidate.task_id === item.id)
        if (task !== undefined) onSwitchSession(task.workspace_id, task.task_id)
      }
    }
  ], [agents, agentId, onSwitchAgent, taskListQuery.data, onSwitchSession])

  const slash = useSlashCommand({ message: text, setMessage: setText, topCommands, categories })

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
  const disabled = !synced || send.isPending || text.trim().length === 0 || slash.isOpen
  const timelineCalls = timelineQuery.data?.data.calls?.items ?? []
  return (
    <div className="chat-view">
      <RunStatusBar
        contextRevision={contextRevision}
        isPending={runAction.isPending}
        onCancel={() => {
          if (activeRun === null) return
          runAction.mutate({
            routeId: 'AG-03',
            body: { run_id: activeRun.run_id, expected_revision: activeRun.revision }
          })
        }}
        onRetry={() => {
          if (trackedRun === null || trackedRun.status !== 'FAILED') return
          runAction.mutate({
            routeId: 'AG-04',
            body: { failed_run_id: trackedRun.run_id, expected_failed_run_revision: trackedRun.revision }
          })
        }}
        run={trackedRun}
      />
      <div className="chat-view__messages" aria-live="polite">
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
        {showRuntimeDetails && timelineCalls.map((call) => (
          <CallTimelineItem
            actionPending={callAction.isPending}
            call={call}
            key={call.call_id}
            onAction={(routeId, body) => callAction.mutate({ routeId, callId: call.call_id, body })}
          />
        ))}
        {showStreamingIndicator && (
          <div className="chat-message chat-message--assistant chat-message--streaming">
            <span className="chat-message__role"><Loader2 size={13} className="spin" /> Assistant</span>
            <p>{liveText.length === 0 ? 'Thinking…' : liveText}</p>
            {liveBuffer?.thinking !== undefined && liveBuffer.thinking.length > 0 && (
              <details className="chat-message__thinking">
                <summary>Thinking</summary>
                <p>{liveBuffer.thinking}</p>
              </details>
            )}
          </div>
        )}
      </div>

      {loadError !== null && <ErrorDetail error={loadError} />}
      {runDetailQuery.data !== undefined && runDetailQuery.data.data.error !== null && <div className="run-error"><CircleAlert size={14} /><span>{runDetailQuery.data.data.error.message}</span></div>}
      {showRuntimeDetails && timelineQuery.error !== null && <ErrorDetail error={normalizeError(timelineQuery.error)} />}
      {send.error !== null && <ErrorDetail error={normalizeError(send.error)} />}
      {compact.error !== null && <ErrorDetail error={normalizeError(compact.error)} />}
      {runAction.error !== null && <ErrorDetail error={normalizeError(runAction.error)} />}
      {callAction.error !== null && <ErrorDetail error={normalizeError(callAction.error)} />}
      {compact.isPending && <div className="empty-state">Compacting context…</div>}
      {compact.isSuccess && (
        <div className="empty-state">
          {compact.data.changed ? 'Context compacted — older messages were summarized.' : 'Nothing to compact — context already fits.'}
        </div>
      )}

      <div className="composer-wrap composer-wrap--chat">
        {slash.isOpen && (
          <SlashMenu
            items={slash.items}
            activeIndex={slash.activeIndex}
            stageLabel={slash.stageLabel}
            onHover={slash.setActiveIndex}
            onSelect={slash.select}
          />
        )}
        <div className="composer composer--chat">
          <textarea
            className="composer__input"
            placeholder={synced ? 'Send a message… (try /)' : 'Waiting for a synchronized connection…'}
            value={text}
            disabled={!synced || send.isPending}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (slash.onKeyDown(event)) return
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
    </div>
  )
}

function RunStatusBar({
  contextRevision,
  isPending,
  onCancel,
  onRetry,
  run
}: {
  readonly contextRevision: number | null
  readonly isPending: boolean
  readonly onCancel: () => void
  readonly onRetry: () => void
  readonly run: RunSummary | null
}) {
  if (run === null) {
    return (
      <div className="run-status-bar run-status-bar--idle">
        <span className="run-status-bar__label">Ready</span>
        <span>Send a message to start a Run.</span>
      </div>
    )
  }
  const active = ACTIVE_RUN_STATUSES.includes(run.status)
  const statusClass = `run-status--${run.status.toLowerCase()}`
  return (
    <div className="run-status-bar">
      <div className="run-status-bar__identity">
        <span className={`run-status ${statusClass}`} aria-hidden="true" />
        <strong>{run.status}</strong>
        <code title={run.run_id}>{compactId(run.run_id)}</code>
      </div>
      <div className="run-status-bar__facts">
        <span>Context {contextRevision === null ? '—' : contextRevision}</span>
        {run.tool_continuation_pending && <span>Tool continuation</span>}
        {run.error_code !== null && <span className="run-status-bar__error">{run.error_code}</span>}
      </div>
      <div className="run-status-bar__actions">
        {active && (
          <button className="button button--quiet" disabled={isPending} onClick={onCancel} type="button">
            <Ban size={14} /> Stop
          </button>
        )}
        {run.status === 'FAILED' && (
          <button className="button button--quiet" disabled={isPending} onClick={onRetry} type="button">
            <RotateCcw size={14} /> Retry
          </button>
        )}
      </div>
    </div>
  )
}

export function CallTimelineItem({
  actionPending,
  call,
  onAction
}: {
  readonly actionPending: boolean
  readonly call: CallSummary
  readonly onAction: (routeId: CallActionRoute, body: Readonly<Record<string, unknown>>) => void
}) {
  const [answer, setAnswer] = useState('{}')
  const parsedAnswer = parseStructuredAnswer(answer)
  const waitingForReview = call.state === 'WAITING' && call.wait_reason === 'policy_review'
  const waitingForUser = call.state === 'WAITING' && call.wait_reason === 'user_input'
  const terminal = call.state === 'TERMINAL'
  const outcomeLabel = call.outcome_unknown ? 'Outcome unknown' : (call.outcome ?? 'No outcome yet')

  return (
    <article className={`call-timeline-item call-timeline-item--${call.state.toLowerCase()}`}>
      <header className="call-timeline-item__header">
        <div className="call-timeline-item__title">
          <Wrench size={15} />
          <strong>{call.requested_capability}</strong>
          <span className={`status-chip status-chip--${call.state === 'TERMINAL' ? (call.outcome === 'success' ? 'ok' : 'warning') : 'info'}`}>
            {call.state}
          </span>
        </div>
        <code title={call.call_id}>{compactId(call.call_id)}</code>
      </header>
      <p className="call-timeline-item__summary">
        {waitingForReview ? 'This action is waiting for your approval.' : waitingForUser ? 'This action is waiting for a structured answer.' : `${call.source === 'llm' ? 'Agent' : 'User'} call · ${outcomeLabel}`}
      </p>
      <dl className="call-timeline-item__facts">
        <div><dt>Policy</dt><dd>{call.policy_value ?? '—'}</dd></div>
        <div><dt>Effect</dt><dd>{call.effect_scope ?? '—'}</dd></div>
        <div><dt>Revision</dt><dd>{call.revision}</dd></div>
      </dl>
      {waitingForReview && (
        <div className="action-row">
          <button className="button button--primary" disabled={actionPending} onClick={() => onAction('CALL-04', { expected_revision: call.revision })} type="button">
            <Check size={14} /> Approve
          </button>
          <button className="button button--danger" disabled={actionPending} onClick={() => onAction('CALL-05', { expected_revision: call.revision })} type="button">
            <X size={14} /> Reject
          </button>
        </div>
      )}
      {waitingForUser && (
        <form className="call-timeline-item__answer" onSubmit={(event) => {
          event.preventDefault()
          if (parsedAnswer === null) return
          onAction('CALL-07', { expected_revision: call.revision, answer: parsedAnswer })
        }}>
          <label>
            <span>Structured answer</span>
            <textarea onChange={(event) => setAnswer(event.target.value)} spellCheck={false} value={answer} />
          </label>
          {parsedAnswer === null && <p className="settings-note">Enter a JSON object.</p>}
          <button className="button button--primary" disabled={actionPending || parsedAnswer === null} type="submit">
            <Check size={14} /> Submit answer
          </button>
        </form>
      )}
      {!terminal && !waitingForReview && !waitingForUser && (
        <button className="button button--quiet" disabled={actionPending} onClick={() => onAction('CALL-06', { expected_revision: call.revision })} type="button">
          <Ban size={14} /> Cancel call
        </button>
      )}
      {terminal && call.error_code !== null && <p className="call-timeline-item__error"><CircleAlert size={14} /> {call.error_code}</p>}
      {terminal && call.outcome_unknown && <p className="call-timeline-item__error"><CircleAlert size={14} /> The final side effect outcome is unknown.</p>}
      <details className="call-timeline-item__details">
        <summary>Call facts</summary>
        <code>step {call.step_id ?? '—'} · attempt {call.attempt_id ?? '—'}</code>
      </details>
    </article>
  )
}

function parseStructuredAnswer(value: string): Readonly<Record<string, unknown>> | null {
  try {
    const parsed: unknown = JSON.parse(value)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
    return parsed as Readonly<Record<string, unknown>>
  } catch {
    return null
  }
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
