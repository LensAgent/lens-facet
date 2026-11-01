import { LensApiError, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import { AgentPlanPanel } from './AgentPlanPanel.js'
import {
  ACTIVE_RUN_STATUSES,
  type AgentDetail,
  type SessionDetail,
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
import { connectionStore, queryKeys, settledStreamOutput, streamBufferStore, type StreamBufferSnapshot } from '@lens/domain'
import { ActionIcon, Badge, Button, Code, Loader, Menu, Textarea, Tooltip, UnstyledButton, VisuallyHidden } from '@mantine/core'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, Ban, Check, ChevronDown, CircleAlert, RotateCcw, Wrench, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type UIEvent } from 'react'
import { useStore } from 'zustand'
import { batchMessageIds, CHAT_CONTEXT_PAGE_SIZE, orderContextPagesAscending } from './chat-history.js'
import { isNearBottom } from './chat-scroll.js'
import { captureMessageAnchor, CHAT_WINDOW_SHIFT, CHAT_WINDOW_SIZE, messageWindow, restoreMessageAnchor, type MessageScrollAnchor } from './chat-window.js'
import { getDraft, setDraft } from './draft-store.js'
import { usePreferences, shouldSubmitOnEnter } from './local-preferences.js'
import { compactId } from './OperationsPrimitives.js'
import { Disclosure, EmptyState, LoadingState } from './presentation.js'
import { Markdown } from './Markdown.js'
import { ErrorDetail } from './RouteRunner.js'
import { MessageExecutionDetails, messageSourceStep } from './MessageExecutionDetails.js'
import { MessageFork } from './MessageFork.js'
import { RecoveryGuidance } from './recovery-guidance.js'
import { slashMenuBlocksSubmit, useSlashCommand, type SlashCategoryConfig, type SlashTopCommandConfig } from './slash-command.js'
import { SlashMenu } from './SlashMenu.js'
import { sessionTitleOnFirstMessage } from './session-title.js'
import { useTaskList } from './task-list.js'
import { WebActivityView } from './WebActivity.js'

export type CallActionRoute = 'CALL-04' | 'CALL-05' | 'CALL-06' | 'CALL-07'

/** Every Call the reader has to act on. Filtered to the open Agent client-side; CALL-01 is Project-scoped. */
const WAITING_CALL_QUERY = { state: 'WAITING', limit: 50 } as const

/**
 * Approve, reject, cancel or answer a Call. Lives beside `CallTimelineItem` because the Chat view and
 * the side panel render the same waiting Call and must act on it the same way.
 */
export function useCallAction(client: LensApiClient) {
  const queryClient = useQueryClient()
  return useMutation({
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
}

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
  onSwitchSession
}: {
  readonly client: LensApiClient
  readonly agentId: string
  readonly agents: readonly AgentSummary[]
  readonly onSwitchAgent: (agentId: string) => void
  readonly onSwitchSession: (projectId: string, taskId: string) => void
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

  const agentDetail = agentQuery.data?.data ?? null

  // A Session created from the rail is called "New session", because at that point there is nothing to
  // name it after. The first message is what gives it a subject, so it is read here to rename the Session
  // once -- see `sessionTitleOnFirstMessage` for why the rule reads the current title rather than counting
  // messages.
  const sessionId = agentDetail?.agent.aggregate_session_id ?? null
  const sessionQuery = useQuery({
    queryKey: queryKeys.route(identity, 'SES-03', { session_id: sessionId ?? '' }, {}),
    queryFn: async ({ signal }) => {
      if (sessionId === null) throw new Error('No Session is selected.')
      return client.request<SessionDetail>({ route: requireRoute('SES-03'), path: { session_id: sessionId }, signal })
    },
    enabled: synced && sessionId !== null,
    meta: sessionId === null ? {} : { readRoute: `/api/v1/sessions/${sessionId}` }
  })
  const session = sessionQuery.data?.data.session ?? null

  const configOptionsQuery = useQuery({
    queryKey: queryKeys.route(identity, 'CORE-15', {}, {}),
    queryFn: async ({ signal }) => client.request<ConfigOptions>({ route: requireRoute('CORE-15'), signal }),
    enabled: synced,
    meta: { readRoute: '/api/v1/config/options' }
  })
  const models = configOptionsQuery.data?.data.models ?? []
  const agentModel = agentDetail?.agent.model_reference ?? null
  const agentEffort = agentDetail?.agent.model_reasoning_effort ?? null
  const efforts = models.find((option) => option.model_reference === agentModel)?.allowed_reasoning_efforts ?? []
  const changeModel = useMutation({
    mutationFn: async (patch: { readonly model_reference?: string; readonly model_reasoning_effort?: string }) => {
      if (agentDetail === null) throw new Error('The Agent is not loaded.')
      return client.request({
        route: requireRoute('CORE-25'),
        path: { agent_id: agentId },
        body: { ...patch, expected_revision: Number(agentDetail.agent.revision) }
      })
    },
    onSuccess: () => { void queryClient.invalidateQueries() }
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
    enabled: synced && trackedRunId !== null,
    meta: trackedRunId === null ? {} : { readRoute: `/api/v1/runs/${trackedRunId}` }
  })

  const activeStepId = trackedRunId === null ? null : (runDetailQuery.data?.data.active_step_id ?? null)
  const [lastStep, setLastStep] = useState<{ readonly agentId: string; readonly stepId: string } | null>(null)
  useEffect(() => {
    if (activeStepId !== null) setLastStep({ agentId, stepId: activeStepId })
  }, [agentId, activeStepId])
  // Keep observing the last Step until the final message has arrived, even when Run
  // completion removes active_step_id before Context/message queries have refreshed.
  const outputStepId = activeStepId ?? (lastStep?.agentId === agentId ? lastStep.stepId : null)

  const stepOutputQuery = useQuery({
    queryKey: queryKeys.route(identity, 'CORE-04', { step_id: outputStepId ?? '' }, {}),
    queryFn: async ({ signal }) => {
      if (outputStepId === null) throw new Error('No tracked Step.')
      return client.request<StepOutputSnapshot>({ route: requireRoute('CORE-04'), path: { step_id: outputStepId }, signal })
    },
    enabled: synced && outputStepId !== null,
    meta: outputStepId === null ? {} : { readRoute: `/api/v1/steps/${outputStepId}/output` }
  })

  const stepOutput = outputStepId === null ? null : (stepOutputQuery.data?.data ?? null)
  const bufferKey = stepOutput?.attempt_id === null || stepOutput?.attempt_id === undefined
    ? null
    : `${stepOutput.step_id}:${stepOutput.attempt_id}`
  const liveBuffer = useStreamBuffer(bufferKey)
  const committedOutput = stepOutput?.source === 'assistant_message'
  const liveText = committedOutput ? stepOutput.text : liveBuffer !== null && liveBuffer.version > 0 ? liveBuffer.text : (stepOutput?.text ?? '')
  const liveThinking = liveBuffer?.thinking ?? stepOutput?.thinking ?? ''
  const liveWeb = committedOutput ? stepOutput.web : liveBuffer?.web ?? stepOutput?.web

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
  const [historyWindow, setHistoryWindow] = useState<{ readonly agentId: string; readonly firstId: string | null; readonly showAll: boolean }>({ agentId, firstId: null, showAll: false })
  const firstWindowId = historyWindow.agentId === agentId ? historyWindow.firstId : null
  const showAllMessages = historyWindow.agentId === agentId && historyWindow.showAll
  const visibleMessages = useMemo(() => messageWindow(messageItems, firstWindowId, showAllMessages), [messageItems, firstWindowId, showAllMessages])
  const showingLatest = !visibleMessages.later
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
    enabled: synced && messageIds.length > 0,
    placeholderData: previous => previous
  })

  const messageById = useMemo(() => {
    const map = new Map<string, MessageDocument>()
    for (const message of messagesQuery.data ?? []) map.set(message.message_id, message)
    return map
  }, [messagesQuery.data])
  const canonicalOutputVisible = stepOutput?.assistant_message_id != null && messageById.has(stepOutput.assistant_message_id)
    && messageItems.some((item) => item.source_id === stepOutput.assistant_message_id)
  const failedOutput = stepOutput?.attempt_state === 'TERMINAL' && stepOutput.attempt_outcome != null && stepOutput.attempt_outcome !== 'success'
  const showStreamingIndicator = !canonicalOutputVisible && !failedOutput && (runIsActive || liveText.length > 0 || liveThinking.length > 0 || (liveWeb?.searches.length ?? 0) > 0)
  useEffect(() => {
    if (stepOutput === null || bufferKey === null || !settledStreamOutput(stepOutput)) return
    streamBufferStore.acknowledge(stepOutput)
    if (canonicalOutputVisible || failedOutput) streamBufferStore.release(bufferKey)
  }, [stepOutput, bufferKey, canonicalOutputVisible, failedOutput])

  // A Call that cannot proceed without the reader belongs in the conversation, because the conversation
  // is where they are looking. Policy-gated Capabilities -- `ask_user` among them, under any preset that
  // does not grant it outright -- park a Call in WAITING until it is approved, and the Chat rendered a
  // "Thinking..." spinner over the top of it. The prompt existed and was answerable, just three tabs
  // away in Calls, so a Run that was waiting on one click looked indistinguishable from a hung model.
  const waitingCallsQuery = useQuery({
    queryKey: queryKeys.route(identity, 'CALL-01', {}, WAITING_CALL_QUERY),
    queryFn: async ({ signal }) => client.request<Page<CallSummary>>({
      route: requireRoute('CALL-01'),
      query: WAITING_CALL_QUERY,
      signal
    }),
    enabled: synced,
    meta: { readRoute: '/api/v1/calls' }
  })
  const callAction = useCallAction(client)
  const waitingCalls = (waitingCallsQuery.data?.data.items ?? []).filter((call) => call.agent_id === agentId)
  const messagesPending = messageIds.length > 0 && (messagesQuery.isPending || messagesQuery.isPlaceholderData)

  const replyCursor = useRef<{
    readonly identity: string
    readonly agentId: string
    tailId: string | null
    readonly seen: Set<string>
    readonly pending: Set<string>
  } | null>(null)
  const [replyAnnouncement, setReplyAnnouncement] = useState<{ readonly identity: string; readonly agentId: string; readonly id: string; readonly text: string } | null>(null)
  useEffect(() => {
    if (!contextQuery.isSuccess) return
    const tailId = messageItems.at(-1)?.context_item_id ?? null
    const cursor = replyCursor.current
    // Establish a baseline before message hydration: initial history and older
    // pages must not become announcements when their bodies finish loading.
    if (cursor?.identity !== identity || cursor.agentId !== agentId) {
      replyCursor.current = { identity, agentId, tailId, seen: new Set(messageIds), pending: new Set() }
      setReplyAnnouncement(null)
      return
    }
    const previousTail = cursor.tailId === null ? -1 : messageItems.findIndex(item => item.context_item_id === cursor.tailId)
    if (cursor.tailId !== null && previousTail < 0) {
      // Compaction, editing or visibility changes can replace/reorder Context.
      // Without the previous tail, rebuild the baseline instead of reading history.
      replyCursor.current = { identity, agentId, tailId, seen: new Set(messageIds), pending: new Set() }
      setReplyAnnouncement(null)
      return
    }
    for (const item of messageItems.slice(previousTail + 1)) {
      if (!cursor.seen.has(item.source_id)) cursor.pending.add(item.source_id)
    }
    for (const id of messageIds) cursor.seen.add(id)
    cursor.tailId = tailId
    if (messagesPending || !messagesQuery.isSuccess) return
    const replies: MessageDocument[] = []
    for (const id of cursor.pending) {
      if (!messageIds.includes(id)) { cursor.pending.delete(id); continue }
      const message = messageById.get(id)
      if (message === undefined) continue
      cursor.pending.delete(id)
      if (message.role === 'assistant') replies.push(message)
    }
    const latest = replies.at(-1)
    if (latest !== undefined) {
      setReplyAnnouncement({ identity, agentId, id: latest.message_id,
        text: `${replies.length === 1 ? 'New assistant reply.' : `${replies.length} new assistant replies. Latest reply:`} ${latest.body_text}` })
    }
  }, [identity, agentId, contextQuery.isSuccess, messageItems, messageIds, messageById, messagesPending, messagesQuery.isSuccess])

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

  const topCommands = useMemo<readonly SlashTopCommandConfig[]>(() => [
    { id: 'agent', label: '/agent', description: 'Switch which Agent/Subagent you are talking to' },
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
      id: 'task',
      label: 'Switch task',
      items: (taskListQuery.data?.data.items ?? []).map((task) => ({ id: task.task_id, label: task.title })),
      onPick: (item) => {
        const task = taskListQuery.data?.data.items?.find((candidate) => candidate.task_id === item.id)
        if (task !== undefined) onSwitchSession(task.project_id, task.task_id)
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
      // After the message, never before: the title is cosmetic and the message is the point, so a failed
      // rename must not cost the reader their message. A lost CAS race means someone else already named
      // the Session, which is the outcome this wanted anyway.
      const title = session === null ? null : sessionTitleOnFirstMessage(session.title, trimmed)
      if (title !== null && session !== null) {
        try {
          await client.request({
            route: requireRoute('SES-04'),
            path: { session_id: session.session_id },
            body: { title, expected_revision: session.revision }
          })
        } catch {
          // Left as it was. The Session still works, and the rail's rename can still fix the name.
        }
      }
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
  const prependAnchorRef = useRef<{ readonly pageCount: number; readonly waitForPage: boolean; readonly anchor: MessageScrollAnchor | null; readonly direction: 'older' | 'newer' } | null>(null)

  useLayoutEffect(() => {
    setHistoryWindow({ agentId, firstId: null, showAll: false })
    prependAnchorRef.current = null
    stickToBottomRef.current = true
  }, [agentId])

  const handleMessagesScroll = (event: UIEvent<HTMLDivElement>): void => {
    const element = event.currentTarget
    const nearBottom = isNearBottom(element.scrollTop, element.clientHeight, element.scrollHeight)
    stickToBottomRef.current = nearBottom && showingLatest
    if (!showAllMessages) {
      const firstId = stickToBottomRef.current ? null : visibleMessages.items[0]?.context_item_id ?? null
      if (firstId !== firstWindowId) setHistoryWindow({ agentId, firstId, showAll: false })
    }
  }

  const rememberWindowAnchor = (direction: 'older' | 'newer', waitForPage = false): void => {
    stickToBottomRef.current = false
    const element = messagesRef.current
    prependAnchorRef.current = { pageCount: contextQuery.data?.pages?.length ?? 0, waitForPage,
      anchor: element === null ? null : captureMessageAnchor(element), direction }
  }

  const loadEarlierMessages = (): void => {
    if (visibleMessages.earlier) {
      rememberWindowAnchor('older')
      const start = Math.max(0, visibleMessages.start - CHAT_WINDOW_SHIFT)
      setHistoryWindow({ agentId, firstId: messageItems[start]?.context_item_id ?? null, showAll: false })
      return
    }
    if (!contextQuery.hasNextPage) return
    rememberWindowAnchor('older', true)
    const previousFirst = visibleMessages.items[0]?.context_item_id
    void contextQuery.fetchNextPage().then((result) => {
      if (result.isError) { prependAnchorRef.current = null; return }
      if (showAllMessages) return
      const items = orderContextPagesAscending((result.data?.pages ?? []).map(page => page.data))
        .filter(item => item.kind === 'message' && item.visible)
      const oldStart = items.findIndex(item => item.context_item_id === previousFirst)
      const firstId = items[Math.max(0, oldStart - CHAT_WINDOW_SHIFT)]?.context_item_id ?? null
      setHistoryWindow(previous => previous.agentId === agentId ? { agentId, firstId, showAll: false } : previous)
    })
  }

  const loadNewerMessages = (): void => {
    rememberWindowAnchor('newer')
    const start = Math.min(visibleMessages.start + CHAT_WINDOW_SHIFT, Math.max(0, messageItems.length - CHAT_WINDOW_SIZE))
    setHistoryWindow({ agentId, firstId: messageItems[start]?.context_item_id ?? null, showAll: false })
  }

  const showRecentMessages = (): void => {
    prependAnchorRef.current = null
    stickToBottomRef.current = true
    setHistoryWindow({ agentId, firstId: null, showAll: false })
    messagesRef.current?.focus({ preventScroll: true })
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
      const pageCount = contextQuery.data?.pages?.length ?? 0
      if ((!anchor.waitForPage || pageCount > anchor.pageCount) && !messagesPending) {
        prependAnchorRef.current = null
        if (!restoreMessageAnchor(element, anchor.anchor)) element.scrollTop = anchor.direction === 'older' ? 0 : element.scrollHeight
        element.focus({ preventScroll: true })
      }
      return
    }
    if (stickToBottomRef.current) element.scrollTop = element.scrollHeight
  }, [messageItems, visibleMessages, messageById, messagesPending, liveText, showStreamingIndicator, contextQuery.data])

  const loadError = firstError(
    agentQuery.error,
    recentRunsQuery.error,
    runDetailQuery.error,
    stepOutputQuery.error,
    contextQuery.error,
    messagesQuery.error
  )
  const disabled = !synced || send.isPending || text.trim().length === 0 || slashMenuBlocksSubmit(slash.isOpen, slash.items.length)
  return (
    <div className="chat-view">
      <VisuallyHidden role="status" aria-live="polite" aria-atomic="true" aria-label="New assistant replies">
        {replyAnnouncement?.identity === identity && replyAnnouncement.agentId === agentId
          && <span key={replyAnnouncement.id}>{replyAnnouncement.text}</span>}
      </VisuallyHidden>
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
      <div ref={messagesRef} className="chat-view__messages" role="region" aria-label="Conversation messages" tabIndex={0} onScroll={handleMessagesScroll}>
        {contextQuery.isPending && <LoadingState>Loading messages…</LoadingState>}
        {(contextQuery.hasNextPage || messageItems.length > CHAT_WINDOW_SIZE) && (
          <nav className="chat-history-top" aria-label="Message history">
            <Button
              loading={contextQuery.isFetchingNextPage}
              disabled={!visibleMessages.earlier && !contextQuery.hasNextPage}
              onClick={loadEarlierMessages}
              size="compact-xs"
              variant="subtle"
            >
              {visibleMessages.earlier ? 'Earlier messages' : 'Load earlier messages'}
            </Button>
            {messageItems.length > CHAT_WINDOW_SIZE && <Button size="compact-xs" variant="subtle" onClick={() => {
              if (showAllMessages) { showRecentMessages(); return }
              rememberWindowAnchor('older')
              setHistoryWindow({ agentId, firstId: null, showAll: true })
            }}>{showAllMessages ? 'Show recent messages' : 'Show all loaded messages'}</Button>}
            <span role="status">Showing {visibleMessages.start + 1}–{visibleMessages.end} of {messageItems.length} loaded messages</span>
          </nav>
        )}
        {!contextQuery.isPending && messageItems.length === 0 && !showStreamingIndicator && (
          <EmptyState>No messages yet.</EmptyState>
        )}
        {visibleMessages.items.map((item, index) => {
          const message = messageById.get(item.source_id)
          const body = message?.body_text ?? ''
          return (
            <div key={item.context_item_id} data-context-item-id={item.context_item_id} role="article"
              aria-label={`${roleLabel(message?.role)}, message ${visibleMessages.start + index + 1} of ${messageItems.length}`}
              className={`chat-message chat-message--${message?.role ?? 'unknown'}`}>
              <span className="chat-message__role">{roleLabel(message?.role)}</span>
              {/* Only the model writes Markdown. A reader's own text is shown as they typed it: rendering
                  it would eat the asterisks and underscores out of whatever they pasted. */}
              {message?.role === 'assistant' && body.length > 0
                ? <Markdown source={body} />
                : <p className="chat-message__text">{body.length > 0 ? body : '…'}</p>}
              <WebActivityView activity={message?.web} />
              {message?.role === 'assistant' && <MessageExecutionDetails client={client} stepId={messageSourceStep(message)} />}
              {message !== undefined && agentDetail !== null && <MessageFork client={client} agent={agentDetail.agent} item={item} />}
            </div>
          )
        })}
        {visibleMessages.later && <nav className="chat-history-top" aria-label="Newer message history">
          <Button size="compact-xs" variant="subtle" onClick={loadNewerMessages}>Newer messages</Button>
          <Button size="compact-xs" variant="subtle" onClick={showRecentMessages}>Latest messages</Button>
          <span>{messageItems.length - visibleMessages.end} newer messages</span>
        </nav>}
        {/* Before the streaming indicator: a waiting Call is the reason nothing is streaming. */}
        {showingLatest && waitingCalls.map((call) => (
          <CallTimelineItem
            actionPending={callAction.isPending}
            call={call}
            key={call.call_id}
            onAction={(routeId, body) => callAction.mutate({ routeId, callId: call.call_id, body })}
          />
        ))}
        {callAction.error !== null && <ErrorDetail error={normalizeError(callAction.error)} />}
        {showingLatest && showStreamingIndicator && waitingCalls.length === 0 && (
          <div className="chat-message chat-message--assistant chat-message--streaming" aria-live="polite">
            <span className="chat-message__role"><Loader size="xs" /> Assistant</span>
            {/* Reasoning is shown while it is the only thing happening, and folded away the moment the
                answer starts: it is how the reader knows the model is working rather than wedged, and it
                is not what they came to read once there is an answer. It is never persisted -- the Server
                streams `thinking` deltas but only saves `text` -- so this is the one chance to see it. */}
            {liveThinking.length > 0 && liveText.length === 0 && (
              <div className="chat-thinking chat-thinking--live">
                <span className="chat-thinking__label">Thinking</span>
                <p>{liveThinking}</p>
              </div>
            )}
            {liveThinking.length > 0 && liveText.length > 0 && (
              <Disclosure label="Thought before answering">
                <p className="chat-thinking__text">{liveThinking}</p>
              </Disclosure>
            )}
            {liveText.length === 0 && liveThinking.length === 0 && <p className="chat-message__pending">Thinking…</p>}
            {liveText.length > 0 && <Markdown source={liveText} />}
            <WebActivityView activity={liveWeb} />
            <MessageExecutionDetails client={client} stepId={activeStepId} streaming />
          </div>
        )}
        {/* Last in the conversation, so it sits under whatever the Agent is currently saying rather than
            above the history. The todo is a single current-state row -- `todo` replaces it outright --
            so there is no earlier version to place chronologically; the only honest position is the end. */}
        {showingLatest && <AgentPlanPanel agentId={agentId} client={client} enabled={synced} running={runIsActive} />}
      </div>

      {loadError !== null && <ErrorDetail error={loadError} />}
      {/* Only worth a banner when the message says more than the code already shown above it. */}
      {runDetailQuery.data?.data.error != null
        && runDetailQuery.data.data.error.message !== runDetailQuery.data.data.error.code
        && (
          <div className="run-error">
            <CircleAlert size={14} />
            <span>{runDetailQuery.data.data.error.message}</span>
          </div>
        )}
      {send.error !== null && <ErrorDetail error={normalizeError(send.error)} />}
      {compact.error !== null && <ErrorDetail error={normalizeError(compact.error)} />}
      {runAction.error !== null && <ErrorDetail error={normalizeError(runAction.error)} />}
      {compact.isPending && <LoadingState>Compacting context…</LoadingState>}
      {compact.isSuccess && (
        <EmptyState>
          {compact.data.changed ? 'Context compacted — older messages were summarized.' : 'Nothing to compact — context already fits.'}
        </EmptyState>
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
          <Textarea
            className="composer__field"
            minRows={2}
            placeholder={synced ? 'Message Lens' : 'Waiting for connection…'}
            value={text}
            disabled={!synced || send.isPending}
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
          <div className="composer__bar">
            <Menu position="top-start" withinPortal>
              <Menu.Target>
                <UnstyledButton
                  aria-label="Model for this Agent"
                  className="composer__chip"
                  disabled={changeModel.isPending || agentDetail === null}
                >
                  {agentModel ?? 'Agent model'}
                  {agentEffort !== null && <span className="composer__effort">{agentEffort}</span>}
                  <ChevronDown size={13} />
                </UnstyledButton>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Label>Model for this Agent</Menu.Label>
                {models.map((option) => (
                  <Menu.Item
                    key={option.model_reference}
                    onClick={() => changeModel.mutate({ model_reference: option.model_reference })}
                  >
                    {option.model_reference}
                  </Menu.Item>
                ))}
                {efforts.length > 0 && <Menu.Divider />}
                {efforts.length > 0 && <Menu.Label>Reasoning effort</Menu.Label>}
                {efforts.map((effort) => (
                  <Menu.Item key={effort} onClick={() => changeModel.mutate({ model_reasoning_effort: effort })}>
                    {effort}
                  </Menu.Item>
                ))}
              </Menu.Dropdown>
            </Menu>
            <div className="composer__bar-end">
              <Tooltip label="Send message">
                <ActionIcon
                  aria-label="Send message"
                  className="composer__send"
                  disabled={disabled}
                  loading={send.isPending}
                  onClick={() => send.mutate()}
                  radius="xl"
                  size="lg"
                >
                  <ArrowUp size={18} />
                </ActionIcon>
              </Tooltip>
            </div>
          </div>
        </div>
        {changeModel.error !== null && <ErrorDetail error={normalizeError(changeModel.error)} />}
      </div>
    </div>
  )
}

/**
 * Reports a Run only while there is something to report.
 *
 * A finished Run that succeeded says nothing the transcript does not already show: its reply is on
 * screen, and the bar then carried only a status word, a Run id and a Context revision -- two
 * identifiers and a restatement. It is worth a row while the Run is active (progress, and Stop), or
 * when it failed (the code, and Retry). The identifiers follow the Session header's details toggle,
 * since they answer the same diagnostic question.
 */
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
  const detailsVisible = usePreferences().sessionDetailsVisible
  if (run === null) return null
  const active = ACTIVE_RUN_STATUSES.includes(run.status)
  const failed = run.status === 'FAILED'
  const notable = active || failed || run.error_code !== null || run.tool_continuation_pending
  if (!notable) return null

  return (
    <div className="run-status-bar">
      <div className="run-status-bar__identity">
        <span className={`run-status run-status--${run.status.toLowerCase()}`} aria-hidden="true" />
        <strong>{run.status}</strong>
        {detailsVisible && <Code title={run.run_id}>{compactId(run.run_id)}</Code>}
      </div>
      <div className="run-status-bar__facts">
        {detailsVisible && <span>Context {contextRevision === null ? '—' : contextRevision}</span>}
        {run.tool_continuation_pending && <span>Tool continuation</span>}
        {run.error_code !== null && <span className="run-status-bar__error">{run.error_code}</span>}
        <RecoveryGuidance code={run.error_code} />
      </div>
      <div className="run-status-bar__actions">
        {active && (
          <Button color="red" disabled={isPending} leftSection={<Ban size={14} />} onClick={onCancel} variant="subtle">Stop</Button>
        )}
        {failed && (
          <Button disabled={isPending} leftSection={<RotateCcw size={14} />} onClick={onRetry} variant="subtle">Retry</Button>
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
  const prompt = promptOf(call.user_prompt)
  const options = promptOptions(prompt)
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
          <Badge color={call.state === 'TERMINAL' ? (call.outcome === 'success' ? 'green' : 'yellow') : 'blue'} variant="light">
            {call.state}
          </Badge>
        </div>
        <Code title={call.call_id}>{compactId(call.call_id)}</Code>
      </header>
      <p className="call-timeline-item__summary">
        {waitingForReview
          ? 'This action is waiting for your approval.'
          : waitingForUser
            ? prompt?.question ?? 'This action is waiting for a structured answer.'
            : `${call.source === 'llm' ? 'Agent' : 'User'} call · ${outcomeLabel}`}
      </p>
      <dl className="call-timeline-item__facts">
        <div><dt>Policy</dt><dd>{call.policy_value ?? '—'}</dd></div>
        <div><dt>Effect</dt><dd>{call.effect_scope ?? '—'}</dd></div>
        <div><dt>Revision</dt><dd>{call.revision}</dd></div>
      </dl>
      {waitingForReview && (
        <div className="action-row">
          <Button disabled={actionPending} leftSection={<Check size={14} />} onClick={() => onAction('CALL-04', { expected_revision: call.revision })}>Approve</Button>
          <Button color="red" disabled={actionPending} leftSection={<X size={14} />} onClick={() => onAction('CALL-05', { expected_revision: call.revision })} variant="light">Reject</Button>
        </div>
      )}
      {/* An option prompt is answered by choosing an option. Every `ask`-policy Capability parks here --
          the Server records a `policy_approval` prompt with `wait_reason: user_input`, not
          `policy_review` -- so this was the branch a reader actually met, and it asked them to hand-write
          `{"decision":"approve"}` to let a Call through. The Server accepts an option's bare `value` for
          `policy_approval` and `question` prompts alike, which is what these buttons send. */}
      {waitingForUser && options.length > 0 && (
        <div className="action-row">
          {options.map((option) => (
            <Button
              {...(option.value === 'reject' ? { color: 'red' as const } : {})}
              disabled={actionPending}
              key={option.value}
              leftSection={option.value === 'reject' ? <X size={14} /> : <Check size={14} />}
              onClick={() => onAction('CALL-07', { expected_revision: call.revision, answer: option.value })}
              variant={option.value === 'reject' ? 'light' : 'filled'}
            >
              {option.label}
            </Button>
          ))}
        </div>
      )}
      {waitingForUser && (options.length === 0 || prompt?.allow_freeform === true) && (
        <form className="call-timeline-item__answer" onSubmit={(event) => {
          event.preventDefault()
          if (parsedAnswer === null) return
          onAction('CALL-07', { expected_revision: call.revision, answer: parsedAnswer })
        }}>
          <Textarea label="Structured answer" onChange={(event) => setAnswer(event.target.value)} spellCheck={false} value={answer} />
          {parsedAnswer === null && <p className="settings-note">Enter a JSON object.</p>}
          <Button disabled={actionPending || parsedAnswer === null} leftSection={<Check size={14} />} type="submit">Submit answer</Button>
        </form>
      )}
      {!terminal && !waitingForReview && !waitingForUser && (
        <Button color="red" disabled={actionPending} leftSection={<Ban size={14} />} onClick={() => onAction('CALL-06', { expected_revision: call.revision })} variant="subtle">Cancel call</Button>
      )}
      {terminal && call.error_code !== null && <p className="call-timeline-item__error"><CircleAlert size={14} /> {call.error_code}</p>}
      {terminal && <RecoveryGuidance code={call.error_code} />}
      {terminal && call.outcome_unknown && <p className="call-timeline-item__error"><CircleAlert size={14} /> The final side effect outcome is unknown.</p>}
      <Disclosure label="Call facts">
        <code>step {call.step_id ?? '—'} · attempt {call.attempt_id ?? '—'}</code>
      </Disclosure>
    </article>
  )
}

interface CallPrompt {
  readonly question?: string
  readonly allow_freeform?: boolean
  readonly options?: readonly unknown[]
}

function promptOf(value: unknown): CallPrompt | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as CallPrompt : null
}

/** The `{ label, value }` pairs a prompt offers. `value` is what the Server validates the answer against. */
function promptOptions(prompt: CallPrompt | null): readonly { readonly label: string; readonly value: string }[] {
  if (prompt === null || !Array.isArray(prompt.options)) return []
  const options: { readonly label: string; readonly value: string }[] = []
  for (const entry of prompt.options) {
    if (typeof entry !== 'object' || entry === null) continue
    const { label, value } = entry as { readonly label?: unknown; readonly value?: unknown }
    if (typeof value === 'string') options.push({ label: typeof label === 'string' ? label : value, value })
  }
  return options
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
