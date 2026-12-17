import { h } from 'vue'
import { TerminalSessionButton } from './TerminalSession.js'
import { normalizeError } from './operation-errors.js'
import ConversationReply from './ConversationReply.vue'
import { VueSurface } from './VueSurface.js'
import { message, useMessages } from './messages.js'
import { requireRoute, type LensApiError, type LensApiClient } from '@lens/api-client'
import { StopRunMenu } from './StopRunMenu.js'
import { AgentPlanPanel } from './AgentPlanPanel.js'
import {
  ACTIVE_RUN_STATUSES,
  type AgentSummary,
  type CallDetail,
  type CallSummary,
  type CompactionResponse,
  type EnqueueMessageResponse,
  type MessageDocument,
  type RunSummary,
  type SideQuestion,
  type WorkspaceSummary
} from '@lens/contracts-types'
import { connectionStore, queryKeys } from '@lens/domain'
import { Badge, Button, Code, Loader, Textarea, VisuallyHidden } from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, Check, CircleAlert, RotateCcw, Wrench, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type UIEvent } from 'react'
import { useStore } from 'zustand'
import { isChatMessage, isRuntimeSnapshot, orderContextPagesAscending } from './chat-history.js'
import { isNearBottom } from './chat-scroll.js'
import { captureMessageAnchor, CHAT_WINDOW_SHIFT, CHAT_WINDOW_SIZE, messageWindow, restoreMessageAnchor, type MessageScrollAnchor } from './chat-window.js'
import { getDraft, setDraft } from './draft-store.js'
import { usePreferences } from './local-preferences.js'
import { compactId } from './OperationsPrimitives.js'
import { Disclosure, EmptyState, LoadingState } from './presentation.js'
import { Markdown } from './Markdown.js'
import { ErrorDetail } from './RouteRunner.js'
import { MessageExecutionDetails, messageSourceStep } from './MessageExecutionDetails.js'
import { MessageFork } from './MessageFork.js'
import { MessageEffects } from './MessageEffects.js'
import { canRetryRun, RecoveryGuidance } from './recovery-guidance.js'
import { slashMenuBlocksSubmit, useSlashCommand, type SlashCategoryConfig, type SlashTopCommandConfig } from './slash-command.js'
import { SlashMenu } from './SlashMenu.js'
import { sessionTitleOnFirstMessage } from './session-title.js'
import { useTaskList } from './task-list.js'
import { WebActivityView } from './WebActivity.js'
import { useChatData } from './use-chat-data.js'
import { useChatStream } from './use-chat-stream.js'
import { SideQuestions } from './SideQuestions.js'

export type CallActionRoute = 'CALL-04' | 'CALL-05' | 'CALL-06' | 'CALL-07'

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
    onSuccess: () => queryClient.invalidateQueries()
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
  configureModel,
  sessionWaiting,
  agentId,
  agents,
  onSwitchAgent,
  onSwitchSession
}: {
  readonly client: LensApiClient
  readonly sessionWaiting: boolean
  readonly agentId: string
  readonly agents: readonly AgentSummary[]
  readonly configureModel: (model: string) => void
  readonly onSwitchAgent: (agentId: string) => void
  readonly onSwitchSession: (projectId: string, taskId: string) => void
}) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const queryClient = useQueryClient()
  const synced = phase === 'synced'
  const identity = client.scopeKey

  const { agentQuery, agentDetail, session, models, sideQuestionsSupported, turnEffectsSupported, activeRun, recentRunsQuery, trackedRun, runIsActive, runDetailQuery,
    activeStepId, stepOutputQuery, stepOutput, contextQuery, messageItems, messageIds, messagesQuery, messageById,
    waitingCalls, waitingCallsQuery, messagesPending } = useChatData(client, agentId, identity, synced)
  const agentModel = agentDetail?.agent.model_reference ?? null
  const agentEffort = agentDetail?.agent.model_reasoning_effort ?? null
  const currentModel = models.find((option) => option.model_reference === agentModel)
  const efforts = currentModel?.allowed_reasoning_efforts ?? []
  const missing = currentModel?.credential_status === 'missing'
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

  const { liveText, liveThinking, liveWeb, showStreamingIndicator } = useChatStream({
    stepOutput,
    stepOutputConfirmed: stepOutputQuery.isSuccess && !stepOutputQuery.isError,
    contextConfirmed: contextQuery.isSuccess && !contextQuery.isError,
    messagesConfirmed: messagesQuery.isSuccess && !messagesQuery.isError && !messagesQuery.isPlaceholderData,
    messageItems,
    messageById,
    runIsActive
  })

  const [historyWindow, setHistoryWindow] = useState<{ readonly agentId: string; readonly firstId: string | null; readonly showAll: boolean }>({ agentId, firstId: null, showAll: false })
  const firstWindowId = historyWindow.agentId === agentId ? historyWindow.firstId : null
  const showAllMessages = historyWindow.agentId === agentId && historyWindow.showAll
  const visibleMessages = useMemo(() => messageWindow(messageItems, firstWindowId, showAllMessages), [messageItems, firstWindowId, showAllMessages])
  const showingLatest = !visibleMessages.later

  const callAction = useCallAction(client)
  // The Calls feed is newest first. Keep the current request in place as new ones arrive.
  const approvals = waitingCalls.filter(needsApproval)
  const approval = approvals.at(-1)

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
  const [sideMode, setSideMode] = useState(false)
  const t = useMessages()
  const { enterBehavior } = usePreferences()
  useEffect(() => setIdempotencyKey(crypto.randomUUID()), [text, sideMode])
  const sidePrefix = /^\/btw(?:\s|$)/u.test(text)
  const sendingSideQuestion = sideMode || sidePrefix
  const sideUnavailable = sendingSideQuestion && !sideQuestionsSupported
  const sideText = (sideMode ? text : text.replace(/^\/btw(?:\s+|$)/u, '')).trim()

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
    { id: 'compact', label: '/compact', description: 'Summarize older messages to free up context', action: () => compact.mutate() },
    ...(sideQuestionsSupported ? [{ id: 'btw', label: '/btw', description: 'Ask a side question', action: () => setSideMode(true) }] : [])
  ], [compact, sideQuestionsSupported])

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
    mutationFn: async (): Promise<EnqueueMessageResponse | SideQuestion> => {
      const trimmed = text.trim()
      if (trimmed.length === 0) throw new Error('The message is empty.')
      if (sendingSideQuestion) {
        if (sideUnavailable) throw new Error('Side questions are unavailable on this Core.')
        if (sideText.length === 0) throw new Error('The side question is empty.')
        const response = await client.request<SideQuestion>({ route: requireRoute('SIDE-02'), path: { agent_id: agentId }, body: { text: sideText }, idempotencyKey })
        return response.data
      }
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
      runAction.reset()
      setSideMode(false)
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
        .filter(isChatMessage)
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
    waitingCallsQuery.error,
    contextQuery.error,
    messagesQuery.error
  )
  const disabled = !synced || missing || changeModel.isPending || send.isPending || sideUnavailable || (sendingSideQuestion ? sideText.length === 0 : text.trim().length === 0) || slashMenuBlocksSubmit(slash.isOpen, slash.items.length)
  return (
    <div className="chat-view">
      <VisuallyHidden role="status" aria-live="polite" aria-atomic="true" aria-label="New assistant replies">
        {replyAnnouncement?.identity === identity && replyAnnouncement.agentId === agentId
          && <span key={replyAnnouncement.id}>{replyAnnouncement.text}</span>}
      </VisuallyHidden>
      <RunStatusBar
        contextRevision={contextRevision}
        waitingForInput={sessionWaiting && activeRun !== null && activeStepId !== null
          && waitingCalls.some(call => call.wait_reason === 'user_input' && call.step_id === activeStepId)}
        isPending={runAction.isPending || (trackedRun?.status === 'FAILED' && (missing || changeModel.isPending))}
        onCancel={cancelBackground => {
          if (activeRun === null) return
          runAction.mutate({
            routeId: 'AG-03',
            body: { run_id: activeRun.run_id, expected_revision: activeRun.revision, cancel_background: cancelBackground }
          })
        }}
        onRetry={() => {
          if (trackedRun === null || !canRetryRun(trackedRun)) return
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
          if (isRuntimeSnapshot(message?.metadata)) return null
          const label = roleLabel(message?.role)
          const body = message?.body_text ?? ''
          return (
            <div key={item.context_item_id} data-context-item-id={item.context_item_id} role="article"
              aria-label={`${label}, message ${visibleMessages.start + index + 1} of ${messageItems.length}`}
              className={`chat-message chat-message--${message?.role ?? 'unknown'}`}>
              <span className="chat-message__role">{label}</span>
              {/* Only the model writes Markdown. A reader's own text is shown as they typed it: rendering
                  it would eat the asterisks and underscores out of whatever they pasted. */}
              {message?.role === 'assistant' && body.length > 0
                ? <Markdown source={body} />
                : <p className="chat-message__text">{body.length > 0 ? body : '…'}</p>}
              <WebActivityView activity={message?.web} />
              {message?.role === 'assistant' && <MessageExecutionDetails client={client} stepId={messageSourceStep(message)} />}
              {message !== undefined && agentDetail !== null && <MessageFork client={client} agent={agentDetail.agent} item={item} />}
              {message?.role === 'user' && turnEffectsSupported && typeof item.turn_group_id === 'string' && item.turn_group_id.length > 0
                && <MessageEffects client={client} agentId={agentId} turnGroupId={item.turn_group_id} />}
            </div>
          )
        })}
        {visibleMessages.later && <nav className="chat-history-top" aria-label="Newer message history">
          <Button size="compact-xs" variant="subtle" onClick={loadNewerMessages}>Newer messages</Button>
          <Button size="compact-xs" variant="subtle" onClick={showRecentMessages}>Latest messages</Button>
          <span>{messageItems.length - visibleMessages.end} newer messages</span>
        </nav>}
        {/* Before the streaming indicator: a waiting Call is the reason nothing is streaming. */}
        {showingLatest && waitingCalls.filter(call => !needsApproval(call)).map((call) => (
          <CallTimelineItem
            client={client}
            actionPending={!synced || callAction.isPending}
            call={call}
            key={call.call_id}
            onAction={(routeId, body) => callAction.mutate({ routeId, callId: call.call_id, body })}
          />
        ))}
        {callAction.error !== null && callAction.variables.callId !== approval?.call_id && <ErrorDetail error={normalizeError(callAction.error)} />}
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
        {showingLatest && <SideQuestions key={`${identity}:${agentId}`} agentId={agentId} client={client} enabled={synced && sideQuestionsSupported} />}
        {showingLatest && <AgentPlanPanel agentId={agentId} client={client} enabled={synced} running={runIsActive} />}
      </div>

      {loadError !== null && <ErrorDetail error={loadError} />}
      {missing && <div className="run-error" role="status">
        <span>{message(t.missingCredential, { model: currentModel.model_reference })}</span>
        <button type="button" className="text-action" onClick={() => configureModel(currentModel.model_reference)}>{t.configureModel}</button>
      </div>}
      {/* Only worth a banner when the message says more than the code already shown above it. */}
      {trackedRun?.status === 'FAILED' && runDetailQuery.data?.data.error != null
        && runDetailQuery.data.data.error.message !== runDetailQuery.data.data.error.code
        && (
          <div className="run-error">
            <CircleAlert size={14} />
            <span>{runDetailQuery.data.data.error.message}</span>
          </div>
        )}
      {send.error !== null && <ErrorDetail error={normalizeError(send.error)} />}
      {sideUnavailable && <p className="settings-note">Side questions are unavailable on this Core.</p>}
      {compact.error !== null && <ErrorDetail error={normalizeError(compact.error)} />}
      {runAction.error !== null && trackedRun !== null
        && (runAction.variables.body.failed_run_id ?? runAction.variables.body.run_id) === trackedRun.run_id
        && <ErrorDetail error={normalizeError(runAction.error)} />}
      {compact.isPending && <LoadingState>Compacting context…</LoadingState>}
      {compact.isSuccess && (
        <EmptyState>
          {compact.data.changed ? 'Context compacted — older messages were summarized.' : 'Nothing to compact — context already fits.'}
        </EmptyState>
      )}

      <div className="composer-wrap composer-wrap--chat">
        {approval && <section key={approval.call_id} className="composer-approval" role="dialog" aria-label={t.approvalRequest}>
          <header role="status">
            <Wrench size={15} />
            <strong>{approval.requested_capability}</strong>
            <span>{message(t.approvalCount, { count: String(approvals.length) })}</span>
          </header>
          <p>{promptOf(approval.user_prompt)?.question}</p>
          <CallApproval client={client} call={approval} pending={!synced || callAction.isPending}
            decide={answer => callAction.mutate({ routeId: 'CALL-07', callId: approval.call_id,
              body: { expected_revision: approval.revision, answer } })} />
          {callAction.error !== null && callAction.variables.callId === approval.call_id && <ErrorDetail error={normalizeError(callAction.error)} />}
        </section>}
        {slash.isOpen && (
          <SlashMenu
            items={slash.items}
            activeIndex={slash.activeIndex}
            stageLabel={slash.stageLabel}
            onHover={slash.setActiveIndex}
            onSelect={slash.select}
          />
        )}
        <VueSurface node={h(ConversationReply, {
          t, text, synced, pending: send.isPending, disabled, side: sideMode, asking: sendingSideQuestion,
          model: agentModel, models: models.map(item => item.model_reference), effort: agentEffort, efforts,
          modelLocked: changeModel.isPending || agentDetail === null, enterBehavior, slash, write: setText,
          send: () => { if (!disabled) send.mutate() }, exitSide: () => setSideMode(false),
          selectModel: value => changeModel.mutate({ model_reference: value }),
          selectEffort: value => changeModel.mutate({ model_reasoning_effort: value })
        })} />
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
  waitingForInput,
  isPending,
  onCancel,
  onRetry,
  run
}: {
  readonly contextRevision: number | null
  readonly waitingForInput: boolean
  readonly isPending: boolean
  readonly onCancel: (cancelBackground: boolean) => void
  readonly onRetry: () => void
  readonly run: RunSummary | null
}) {
  const detailsVisible = usePreferences().sessionDetailsVisible
  if (run === null) return null
  const active = ACTIVE_RUN_STATUSES.includes(run.status)
  const status = active && waitingForInput ? 'WAITING' : run.status
  const failed = run.status === 'FAILED'
  const notable = active || failed || run.error_code !== null || run.tool_continuation_pending
  if (!notable) return null

  return (
    <div className="run-status-bar">
      <div className="run-status-bar__identity">
        <span className={`run-status run-status--${status.toLowerCase()}`} aria-hidden="true" />
        <strong>{status}</strong>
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
          <StopRunMenu key={run.run_id} disabled={isPending} label="Stop" onStop={onCancel} />
        )}
        {canRetryRun(run) && (
          <Button disabled={isPending} leftSection={<RotateCcw size={14} />} onClick={onRetry} variant="subtle">Retry</Button>
        )}
      </div>
    </div>
  )
}

export function needsApproval(call: CallSummary): boolean {
  return call.state === 'WAITING' && call.wait_reason === 'user_input' && promptOf(call.user_prompt)?.kind === 'policy_approval'
}

export function CallTimelineItem({
  client,
  actionPending,
  call,
  onAction
}: {
  readonly client: LensApiClient
  readonly actionPending: boolean
  readonly call: CallSummary
  readonly onAction: (routeId: CallActionRoute, body: Readonly<Record<string, unknown>>) => void
}) {
  const [answer, setAnswer] = useState('{}')
  const t = useMessages()
  const parsedAnswer = parseStructuredAnswer(answer)
  const prompt = promptOf(call.user_prompt)
  const options = promptOptions(prompt)
  const waitingForReview = call.state === 'WAITING' && call.wait_reason === 'policy_review'
  const waitingForUser = call.state === 'WAITING' && call.wait_reason === 'user_input'
  const approval = needsApproval(call)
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
          ? t.automaticReview
          : waitingForUser
            ? prompt?.question ?? 'This action is waiting for a structured answer.'
            : `${t[`call_${call.source}`]} · ${outcomeLabel}`}
      </p>
      {approval && <CallApproval client={client} call={call} pending={actionPending} decide={decision => {
        onAction('CALL-07', { expected_revision: call.revision, answer: decision })
      }} />}
      <dl className="call-timeline-item__facts">
        {call.parent_call_id && <div><dt>{t.parentCall}</dt><dd title={call.parent_call_id}>{compactId(call.parent_call_id)}</dd></div>}
        <div><dt>Policy</dt><dd>{call.policy_value ?? '—'}</dd></div>
        <div><dt>Effect</dt><dd>{call.effect_scope ?? '—'}</dd></div>
        <div><dt>Revision</dt><dd>{call.revision}</dd></div>
      </dl>
      {waitingForUser && !approval && options.length > 0 && (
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
      {waitingForUser && !approval && (options.length === 0 || prompt?.allow_freeform === true) && (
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
      {call.capability_id === 'terminal_command_run' && (terminal || call.state === 'RUNNING') &&
        <TerminalSessionButton key={call.call_id} client={client} call={call} />}
      {terminal && call.error_code !== null && <p className="call-timeline-item__error"><CircleAlert size={14} /> {call.error_code}</p>}
      {terminal && <RecoveryGuidance code={call.error_code} />}
      {terminal && call.outcome_unknown && <p className="call-timeline-item__error"><CircleAlert size={14} /> The final side effect outcome is unknown.</p>}
      <Disclosure label="Call facts">
        <code>step {call.step_id ?? '—'} · attempt {call.attempt_id ?? '—'}</code>
      </Disclosure>
    </article>
  )
}

export function CallApproval({ client, call, pending, decide }: {
  readonly client: LensApiClient
  readonly call: CallSummary
  readonly pending: boolean
  readonly decide: (decision: 'approve' | 'reject') => void
}) {
  const t = useMessages()
  const detail = useQuery({
    queryKey: [...queryKeys.route(client.scopeKey, 'CALL-03', { call_id: call.call_id }, {}), 'approval', call.revision],
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const { data } = await client.request<CallDetail>({ route: requireRoute('CALL-03'), path: { call_id: call.call_id }, signal })
      const summary = data.summary
      if (summary.call_id !== call.call_id || summary.revision !== call.revision || summary.state !== 'WAITING' || summary.agent_id !== call.agent_id
        || summary.wait_reason !== call.wait_reason || summary.capability_id !== call.capability_id
        || summary.workspace_id !== call.workspace_id || data.arguments == null) throw new Error(t.approvalChanged)
      if (summary.capability_id !== 'terminal_command_run') return { args: data.arguments, workspace: null }
      if (!summary.workspace_id || typeof summary.project_id !== 'string') throw new Error(t.approvalChanged)
      const { data: workspace } = await client.request<WorkspaceSummary>({ route: requireRoute('WSP-03'),
        path: { project_id: summary.project_id, workspace_id: summary.workspace_id }, signal })
      if (workspace.workspace_id !== summary.workspace_id || !workspace.paths[0]) throw new Error(t.approvalChanged)
      return { args: data.arguments, workspace }
    }
  })
  const ready = detail.isSuccess && !detail.isFetching
  const workspace = detail.data?.workspace
  const cwd = detail.data?.args.cwd
  return <>
    {detail.isPending && <p role="status">{t.loadingApproval}</p>}
    {detail.isError && <div className="action-row" role="alert">
      <span>{t.approvalUnavailable}</span>
      <Button size="compact-sm" variant="subtle" leftSection={<RotateCcw size={14} />} onClick={() => void detail.refetch()}>{t.reloadApproval}</Button>
    </div>}
    {detail.isSuccess && <div className="call-approval">
      <strong>{t.approvalArguments}</strong>
      <pre aria-label={t.approvalArguments} tabIndex={0} dir="ltr">{JSON.stringify(detail.data.args)}</pre>
      {workspace && <>
        {typeof cwd === 'string' && <div>{t.approvalRoot} · {workspace.name} <code dir="ltr">{workspace.paths[0]}</code></div>}
        <div>{t.approvalCwd}{typeof cwd !== 'string' && ` · ${t.approvalRoot} · ${workspace.name}`} <code dir="ltr">{typeof cwd === 'string' ? cwd : workspace.paths[0]}</code></div>
      </>}
    </div>}
    <div className="action-row">
      <Button disabled={pending || !ready} leftSection={<Check size={14} />} onClick={() => decide('approve')}>{t.approveCall}</Button>
      <Button disabled={pending} color="red" variant="light" leftSection={<X size={14} />} onClick={() => decide('reject')}>{t.rejectCall}</Button>
    </div>
  </>
}

interface CallPrompt {
  readonly kind?: string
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
