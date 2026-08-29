import { LensApiError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import {
  ACTIVE_RUN_STATUSES,
  type AgentDetail,
  type AgentSummary,
  type BatchReadResponse,
  type CallSummary,
  type CompactionResponse,
  type ConfigOptions,
  type ContextItemSummary,
  type EnqueueMessageResponse,
  type MessageDocument,
  type Page,
  type RunDetail,
  type RunSummary,
  type StepOutputSnapshot
} from '@lens/contracts-types'
import { connectionStore, queryKeys, streamBufferStore, type StreamBufferSnapshot } from '@lens/domain'
import { ActionIcon, Badge, Button, Code, Loader, Textarea, Tooltip } from '@mantine/core'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, Ban, CircleAlert, RotateCcw, Wrench } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type UIEvent } from 'react'
import { useStore } from 'zustand'
import { batchMessageIds, CHAT_CONTEXT_PAGE_SIZE, orderContextPagesAscending } from './chat-history.js'
import { isNearBottom } from './chat-scroll.js'
import { getDraft, setDraft } from './draft-store.js'
import { usePreferences, shouldSubmitOnEnter } from './local-preferences.js'
import { Disclosure, EmptyState, LoadingState } from './presentation.js'
import { runFailurePresentation } from './run-failure.js'
import { latestRun } from './run-history.js'
import { ErrorDetail } from './RouteRunner.js'
import { PolicyModeControl } from './PolicyModeControl.js'
import { agentPolicyPatchBody, policyModeItems } from './policy-mode.js'
import { slashMenuBlocksSubmit, useSlashCommand, type SlashCategoryConfig, type SlashTopCommandConfig } from './slash-command.js'
import { SlashMenu } from './SlashMenu.js'
import { useTaskList } from './task-list.js'
import { CallUserPrompt } from './CallUserPrompt.js'
import { CallDisclosure } from './CallDisclosure.js'
import { callUiStateStore } from './call-ui-state.js'

export type CallActionRoute = 'CALL-06' | 'CALL-07'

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
 * History window (2026-08-24): the Context list is read `direction: 'backward'`
 * (`CHAT_CONTEXT_PAGE_SIZE` items per page), so the newest messages always load;
 * "Load earlier messages" follows `next_cursor` further into the past and keeps the
 * reader's scroll anchor instead of jumping. New incoming messages and live output
 * stick the view to the bottom only while the reader is already near it
 * (`chat-scroll.ts`).
 *
 * "/" command menu (2026-08-17): `/agent` switches which Agent/Subagent in this Task
 * the view is showing (there is no "current model" to switch here — `model_reference`
 * has no edit Route once an Agent exists, see `AgentsPanel.tsx`). `/provider` is a
 * navigation shortcut to Settings → Models. `/task` (renamed from `/session`
 * 2026-08-22 — see design doc §6.18 on the real "Task" vs. "Session" naming
 * collision this sitewide wording change is meant to resolve) switches to a
 * different Task.
 * `/mode` updates only the currently viewed, idle Agent through `CORE-25`; it
 * submits the Agent revision and raw Policy preset name, then waits for AG-01 to
 * confirm the persisted value before the composer can send another message.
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
  onOpenModelSettings
}: {
  readonly client: LensApiClient
  readonly agentId: string
  readonly agents: readonly AgentSummary[]
  readonly onSwitchAgent: (agentId: string) => void
  readonly onSwitchSession: (projectId: string, taskId: string) => void
  readonly onOpenModelSettings: () => void
}) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const queryClient = useQueryClient()
  const synced = phase === 'synced'
  const identity = client.scopeKey

  const agentQuery = useQuery({
    queryKey: queryKeys.route(identity, 'AG-01', { agent_id: agentId }, {}),
    queryFn: async ({ signal }) => client.request<AgentDetail>({ route: requireRoute('AG-01'), path: { agent_id: agentId }, signal }),
    enabled: synced,
    meta: { readRoute: `/api/v1/agents/${agentId}` }
  })

  const activeRun = agentQuery.data?.data.active_run ?? null
  const configOptionsQuery = useQuery({
    queryKey: queryKeys.route(identity, 'CORE-15', {}, {}),
    queryFn: async ({ signal }) => client.request<ConfigOptions>({ route: requireRoute('CORE-15'), signal }),
    enabled: synced,
    meta: { readRoute: '/api/v1/config/options' }
  })
  const agentModel = agentQuery.data?.data.agent.model_reference ?? null
  const agentModelOption = configOptionsQuery.data?.data.models.find((option) => option.model_reference === agentModel)
  const providerCredentialMissing = agentModelOption?.credential_status === 'missing'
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
  const trackedRun = activeRun ?? latestRun(recentRuns)
  const trackedRunId = trackedRun?.run_id ?? null
  const runIsActive = activeRun !== null && ACTIVE_RUN_STATUSES.includes(activeRun.status)

  const runDetailQuery = useQuery({
    queryKey: queryKeys.route(identity, 'CORE-02', { run_id: trackedRunId ?? '' }, {}),
    queryFn: async ({ signal }) => {
      if (trackedRunId === null) throw new Error('No tracked Run.')
      return client.request<RunDetail>({ route: requireRoute('CORE-02'), path: { run_id: trackedRunId }, signal })
    },
    enabled: synced && trackedRunId !== null,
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

  const stepOutput = activeStepId === null ? null : (stepOutputQuery.data?.data ?? null)
  const bufferKey = stepOutput?.attempt_id === null || stepOutput?.attempt_id === undefined
    ? null
    : `${stepOutput.step_id}:${stepOutput.attempt_id}`
  const liveBuffer = useStreamBuffer(bufferKey)
  const liveText = liveBuffer !== null && liveBuffer.version > 0 ? liveBuffer.text : (stepOutput?.text ?? '')
  const showStreamingIndicator = runIsActive

  const contextQuery = useInfiniteQuery({
    queryKey: queryKeys.route(identity, 'CTX-01', { agent_id: agentId }, { limit: CHAT_CONTEXT_PAGE_SIZE, direction: 'backward' }),
    queryFn: async ({ pageParam, signal }) => client.request<Page<ContextItemSummary>>({
      route: requireRoute('CTX-01'),
      path: { agent_id: agentId },
      query: {
        limit: CHAT_CONTEXT_PAGE_SIZE,
        direction: 'backward',
        ...(pageParam === undefined ? {} : { cursor: pageParam })
      },
      signal
    }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.data.next_cursor ?? undefined,
    enabled: synced,
    meta: { readRoute: `/api/v1/agents/${agentId}/context` }
  })

  const messageItems = useMemo(
    () => orderContextPagesAscending((contextQuery.data?.pages ?? []).map((page) => page.data))
      .filter((item) => item.kind === 'message' && item.visible),
    [contextQuery.data]
  )
  const messageIdBatches = useMemo(() => batchMessageIds(messageItems.map((item) => item.source_id)), [messageItems])
  const messageIds = useMemo(() => messageIdBatches.flat(), [messageIdBatches])

  const messagesQuery = useQuery({
    queryKey: queryKeys.route(identity, 'CORE-06', {}, { message_ids: messageIds }),
    queryFn: async ({ signal }) => {
      const messages: MessageDocument[] = []
      for (const batch of messageIdBatches) {
        const response = await client.request<BatchReadResponse<MessageDocument>>({
          route: requireRoute('CORE-06'),
          body: { message_ids: batch },
          signal
        })
        messages.push(...response.data.items)
      }
      return messages
    },
    enabled: synced && messageIds.length > 0
  })

  const messageById = useMemo(() => {
    const map = new Map<string, MessageDocument>()
    for (const message of messagesQuery.data ?? []) map.set(message.message_id, message)
    return map
  }, [messagesQuery.data])
  const messagesPending = messageIds.length > 0 && messagesQuery.isPending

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

  const policyPresets = configOptionsQuery.data?.data.policy_presets ?? []
  const currentAgent = agentQuery.data?.data.agent ?? null
  const policyChange = useMutation({
    mutationFn: async (policyPreset: string): Promise<AgentSummary> => {
      if (currentAgent === null) throw new Error('The Agent has not loaded yet.')
      const response = await client.request<AgentSummary>({
        route: requireRoute('CORE-25'),
        path: { agent_id: currentAgent.agent_id },
        body: agentPolicyPatchBody(currentAgent.revision, policyPreset)
      })
      return response.data
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.route(identity, 'AG-01', { agent_id: agentId }, {})
      })
    }
  })
  const modeSwitchDisabled = !synced || currentAgent === null || configOptionsQuery.isPending
    || runIsActive || policyChange.isPending

  const topCommands = useMemo<readonly SlashTopCommandConfig[]>(() => [
    { id: 'agent', label: '/agent', description: 'Switch which Agent/Subagent you are talking to' },
    { id: 'mode', label: '/mode', description: 'Choose how this Agent can act' },
    { id: 'task', label: '/task', description: 'Switch to a different task' },
    { id: 'compact', label: '/compact', description: 'Summarize older messages to free up context', action: () => compact.mutate() }
  ], [compact])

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
      id: 'mode',
      label: 'Choose a mode',
      items: modeSwitchDisabled ? [] : policyModeItems(policyPresets),
      onPick: (item) => policyChange.mutate(item.id)
    },
    {
      id: 'task',
      label: 'Switch task',
      items: (taskListQuery.data?.data.items ?? []).map((task) => ({ id: task.task_id, label: task.title })),
      onPick: (item) => {
        const task = taskListQuery.data?.data.items.find((candidate) => candidate.task_id === item.id)
        if (task !== undefined) onSwitchSession(task.project_id, task.task_id)
      }
    }
  ], [agents, agentId, modeSwitchDisabled, onSwitchAgent, policyChange, policyPresets, taskListQuery.data, onSwitchSession])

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

  const messagesRef = useRef<HTMLDivElement | null>(null)
  const stickToBottomRef = useRef(true)
  const prependAnchorRef = useRef<{ readonly pageCount: number; readonly scrollHeight: number; readonly scrollTop: number } | null>(null)

  const handleMessagesScroll = (event: UIEvent<HTMLDivElement>): void => {
    const element = event.currentTarget
    stickToBottomRef.current = isNearBottom(element.scrollTop, element.clientHeight, element.scrollHeight)
  }

  const loadEarlierMessages = (): void => {
    const element = messagesRef.current
    stickToBottomRef.current = false
    if (element !== null) {
      prependAnchorRef.current = {
        pageCount: contextQuery.data?.pages.length ?? 0,
        scrollHeight: element.scrollHeight,
        scrollTop: element.scrollTop
      }
    }
    void contextQuery.fetchNextPage().then((result) => {
      if (result.isError) prependAnchorRef.current = null
    })
  }

  // Scroll management: a prepended older page keeps the reader's viewport anchor
  // (page-count guard so a concurrent stream tick can't consume the anchor);
  // otherwise the view sticks to the bottom only while the reader is near it.
  // Plain `scrollTop` writes are instant, so reduced-motion needs no extra branch.
  useLayoutEffect(() => {
    const element = messagesRef.current
    if (element === null) return
    const anchor = prependAnchorRef.current
    if (anchor !== null) {
      const pageCount = contextQuery.data?.pages.length ?? 0
      if (pageCount > anchor.pageCount && !messagesPending) {
        prependAnchorRef.current = null
        element.scrollTop = Math.max(0, element.scrollHeight - anchor.scrollHeight + anchor.scrollTop)
      }
      return
    }
    if (stickToBottomRef.current) element.scrollTop = element.scrollHeight
  }, [messageItems, messageById, messagesPending, liveText, showStreamingIndicator, contextQuery.data])

  const loadError = firstError(
    agentQuery.error,
    configOptionsQuery.error,
    recentRunsQuery.error,
    runDetailQuery.error,
    stepOutputQuery.error,
    contextQuery.error,
    messagesQuery.error
  )
  const disabled = !synced || configOptionsQuery.isPending || providerCredentialMissing || policyChange.isPending
    || send.isPending || text.trim().length === 0 || slashMenuBlocksSubmit(slash.isOpen, slash.items.length)
  return (
    <div className="chat-view">
      <RunStatusBar
        isPending={runAction.isPending}
        onCancel={() => {
          if (activeRun === null) return
          runAction.mutate({
            routeId: 'AG-03',
            body: { run_id: activeRun.run_id, expected_revision: activeRun.revision }
          })
        }}
        run={trackedRun}
      />
      <div ref={messagesRef} className="chat-view__messages" aria-live="polite" onScroll={handleMessagesScroll}>
        {contextQuery.isPending && <LoadingState>Loading messages…</LoadingState>}
        {contextQuery.hasNextPage && (
          <div className="chat-history-top">
            <Button
              loading={contextQuery.isFetchingNextPage}
              onClick={loadEarlierMessages}
              size="compact-xs"
              variant="subtle"
            >
              Load earlier messages
            </Button>
          </div>
        )}
        {!contextQuery.isPending && messageItems.length === 0 && !showStreamingIndicator && (
          <EmptyState>No messages yet.</EmptyState>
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
            <span className="chat-message__role"><Loader size="xs" /> Assistant</span>
            <p>{liveText.length === 0 ? 'Thinking…' : liveText}</p>
            {liveBuffer?.thinking !== undefined && liveBuffer.thinking.length > 0 && (
              <Disclosure label="Thinking">
                <p>{liveBuffer.thinking}</p>
              </Disclosure>
            )}
          </div>
        )}
      </div>

      {loadError !== null && <ErrorDetail error={loadError} />}
      {trackedRun?.status === 'FAILED' && (
        <RunFailureNotice
          code={trackedRun.error_code ?? runDetailQuery.data?.data.error?.code ?? 'MODEL_STREAM_FAILED'}
          message={runDetailQuery.data?.data.error?.message ?? 'The model response could not be completed.'}
          modelReference={agentModel}
          onOpenModelSettings={onOpenModelSettings}
          onRetry={() => runAction.mutate({
            routeId: 'AG-04',
            body: { failed_run_id: trackedRun.run_id, expected_failed_run_revision: trackedRun.revision }
          })}
          providerCredentialMissing={providerCredentialMissing}
          retryPending={runAction.isPending}
          runId={trackedRun.run_id}
        />
      )}
      {providerCredentialMissing && trackedRun?.status !== 'FAILED' && (
        <ModelCredentialNotice onOpenModelSettings={onOpenModelSettings} />
      )}
      {send.error !== null && <ErrorDetail error={normalizeError(send.error)} />}
      {compact.error !== null && <ErrorDetail error={normalizeError(compact.error)} />}
      {runAction.error !== null && <ErrorDetail error={normalizeError(runAction.error)} />}
      {policyChange.error !== null && <ErrorDetail error={normalizeError(policyChange.error)} />}
      {compact.isPending && <LoadingState>Compacting context…</LoadingState>}
      {compact.isSuccess && (
        <EmptyState>
          {compact.data.changed ? 'Context compacted — older messages were summarized.' : 'Nothing to compact — context already fits.'}
        </EmptyState>
      )}

      <div className="composer-wrap composer-wrap--chat">
        <div className="composer-mode-row">
          <PolicyModeControl
            disabled={modeSwitchDisabled}
            pending={policyChange.isPending}
            presets={policyPresets}
            value={currentAgent?.policy_preset ?? null}
            onChange={(policyPreset) => policyChange.mutate(policyPreset)}
          />
        </div>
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
          <Textarea
            className="composer__field"
            minRows={2}
            placeholder={synced ? 'Message Lens' : 'Waiting for connection…'}
            value={text}
            disabled={!synced || send.isPending || policyChange.isPending}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (slash.onKeyDown({
                key: event.key,
                isComposing: event.nativeEvent.isComposing,
                keyCode: event.nativeEvent.keyCode,
                preventDefault: () => event.preventDefault()
              })) return
              if (shouldSubmitOnEnter({
                key: event.key,
                shiftKey: event.shiftKey,
                metaKey: event.metaKey,
                ctrlKey: event.ctrlKey,
                isComposing: event.nativeEvent.isComposing,
                keyCode: event.nativeEvent.keyCode
              }, enterBehavior)) {
                event.preventDefault()
                if (!disabled) send.mutate()
              }
            }}
          />
          <Tooltip label="Send message">
            <ActionIcon aria-label="Send message" disabled={disabled} loading={send.isPending} onClick={() => send.mutate()}>
              <ArrowUp size={18} />
            </ActionIcon>
          </Tooltip>
        </div>
      </div>
    </div>
  )
}

function RunStatusBar({
  isPending,
  onCancel,
  run
}: {
  readonly isPending: boolean
  readonly onCancel: () => void
  readonly run: RunSummary | null
}) {
  if (run === null) return null
  const active = ACTIVE_RUN_STATUSES.includes(run.status)
  if (!active) return null
  const statusClass = `run-status--${run.status.toLowerCase()}`
  return (
    <div className="run-status-bar">
      <div className="run-status-bar__identity">
        <span className={`run-status ${statusClass}`} aria-hidden="true" />
        <strong>{run.status === 'READY' ? 'Starting...' : run.status === 'WAITING' ? 'Waiting for input' : 'Working...'}</strong>
      </div>
      <div className="run-status-bar__actions">
        {active && (
          <Button color="red" disabled={isPending} leftSection={<Ban size={14} />} onClick={onCancel} variant="subtle">Stop</Button>
        )}
      </div>
    </div>
  )
}

function ModelCredentialNotice({ onOpenModelSettings }: { readonly onOpenModelSettings: () => void }) {
  return (
    <section className="run-failure-notice" role="alert">
      <CircleAlert size={18} />
      <div className="run-failure-notice__content">
        <strong>Model unavailable</strong>
        <p>Lens Core is missing the credential required by this Agent's model Provider.</p>
        <div className="run-failure-notice__actions">
          <Button leftSection={<Wrench size={14} />} onClick={onOpenModelSettings} size="xs" variant="light">Open model settings</Button>
        </div>
      </div>
    </section>
  )
}

function RunFailureNotice({
  code,
  message,
  modelReference,
  providerCredentialMissing,
  retryPending,
  runId,
  onOpenModelSettings,
  onRetry
}: {
  readonly code: string
  readonly message: string
  readonly modelReference: string | null
  readonly providerCredentialMissing: boolean
  readonly retryPending: boolean
  readonly runId: string
  readonly onOpenModelSettings: () => void
  readonly onRetry: () => void
}) {
  const presentation = runFailurePresentation(code, providerCredentialMissing)
  return (
    <section className="run-failure-notice" role="alert">
      <CircleAlert size={18} />
      <div className="run-failure-notice__content">
        <strong>{presentation.title}</strong>
        <p>{presentation.message}</p>
        <div className="run-failure-notice__actions">
          <Button leftSection={<Wrench size={14} />} onClick={onOpenModelSettings} size="xs" variant="light">Open model settings</Button>
          {presentation.retryable && (
            <Button disabled={providerCredentialMissing} leftSection={<RotateCcw size={14} />} loading={retryPending} onClick={onRetry} size="xs">Retry</Button>
          )}
        </div>
        <Disclosure label="Technical details">
          <div className="run-failure-notice__details">
            <span>Error</span><Code>{code}</Code>
            <span>Run</span><Code>{runId}</Code>
            {modelReference !== null && <><span>Model</span><Code>{modelReference}</Code></>}
            <span>Server message</span><span>{message}</span>
          </div>
        </Disclosure>
      </div>
    </section>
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
  const waitingForReview = call.state === 'WAITING' && call.wait_reason === 'policy_review'
  const waitingForUser = call.state === 'WAITING' && call.wait_reason === 'user_input'
  const terminal = call.state === 'TERMINAL'
  const outcomeLabel = call.outcome_unknown ? 'Outcome unknown' : (call.outcome ?? 'No outcome yet')
  useEffect(() => {
    if (terminal) callUiStateStore.clear(call.call_id)
  }, [call.call_id, terminal])

  return (
    <article className={`call-timeline-item call-timeline-item--${call.state.toLowerCase()}`}>
      <header className="call-timeline-item__header">
        <div className="call-timeline-item__title">
          <Wrench size={15} />
          <strong>{call.requested_capability}</strong>
          <Badge color={call.state === 'TERMINAL' ? (call.outcome === 'success' ? 'green' : 'yellow') : 'blue'} variant="light">
            {call.state}
          </Badge>
        </div>
      </header>
      <p className="call-timeline-item__summary">
        {waitingForReview ? 'Automatic policy review is in progress.' : waitingForUser ? 'This action is waiting for your answer.' : `${call.source === 'llm' ? 'Agent' : 'User'} call · ${outcomeLabel}`}
      </p>
      <dl className="call-timeline-item__facts">
        <div><dt>Policy</dt><dd>{call.policy_value ?? '—'}</dd></div>
        <div><dt>Effect</dt><dd>{call.effect_scope ?? '—'}</dd></div>
      </dl>
      {waitingForUser && (
        <CallUserPrompt
          actionPending={actionPending}
          callId={call.call_id}
          prompt={call.user_prompt}
          onAnswer={(answer) => onAction('CALL-07', { expected_revision: call.revision, answer })}
        />
      )}
      {!terminal && !waitingForReview && !waitingForUser && (
        <Button color="red" disabled={actionPending} leftSection={<Ban size={14} />} onClick={() => onAction('CALL-06', { expected_revision: call.revision })} variant="subtle">Cancel call</Button>
      )}
      {terminal && call.error_code !== null && <p className="call-timeline-item__error"><CircleAlert size={14} /> This call failed.</p>}
      {terminal && call.outcome_unknown && <p className="call-timeline-item__error"><CircleAlert size={14} /> The final side effect outcome is unknown.</p>}
      <CallDisclosure callId={call.call_id} disclosureId="facts" label="Technical details">
        <dl className="technical-details__facts">
          <div><dt>Call</dt><dd><Code>{call.call_id}</Code></dd></div>
          <div><dt>Revision</dt><dd>{call.revision}</dd></div>
          <div><dt>Step</dt><dd><Code>{call.step_id ?? 'Not assigned'}</Code></dd></div>
          <div><dt>Attempt</dt><dd><Code>{call.attempt_id ?? 'Not assigned'}</Code></dd></div>
          {call.error_code !== null && <div><dt>Error</dt><dd><Code>{call.error_code}</Code></dd></div>}
        </dl>
      </CallDisclosure>
    </article>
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
