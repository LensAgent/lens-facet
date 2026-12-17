import { requireRoute, type LensApiClient } from '@lens/api-client'
import {
  ACTIVE_RUN_STATUSES,
  type AgentDetail,
  type BatchReadResponse,
  type CallSummary,
  type ConfigOptions,
  type ContextItemSummary,
  type MessageDocument,
  type Page,
  type RunDetail,
  type RunSummary,
  type SessionDetail,
  type StepOutputSnapshot
} from '@lens/contracts-types'
import { queryKeys } from '@lens/domain'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { batchMessageIds, CHAT_CONTEXT_PAGE_SIZE, isChatMessage, orderContextPagesAscending } from './chat-history.js'

const WAITING_CALL_QUERY = { state: 'WAITING', limit: 50 } as const

export function useChatData(client: LensApiClient, agentId: string, identity: string, synced: boolean) {
  const agentQuery = useQuery({
    queryKey: queryKeys.route(identity, 'AG-01', { agent_id: agentId }, {}),
    queryFn: async ({ signal }) => client.request<AgentDetail>({ route: requireRoute('AG-01'), path: { agent_id: agentId }, signal }),
    enabled: synced,
    meta: { readRoute: `/api/v1/agents/${agentId}` }
  })
  const agentDetail = agentQuery.data?.data ?? null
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
  const activeRun = agentQuery.data?.data.active_run ?? null
  const recentRunsQuery = useQuery({
    queryKey: queryKeys.route(identity, 'HIST-01', { agent_id: agentId }, { limit: 10 }),
    queryFn: async ({ signal }) => client.request<Page<RunSummary>>({
      route: requireRoute('HIST-01'), path: { agent_id: agentId }, query: { limit: 10 }, signal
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
  const contextQuery = useInfiniteQuery({
    queryKey: queryKeys.route(identity, 'CTX-01', { agent_id: agentId }, { limit: CHAT_CONTEXT_PAGE_SIZE, direction: 'backward' }),
    queryFn: async ({ pageParam, signal }) => client.request<Page<ContextItemSummary>>({
      route: requireRoute('CTX-01'), path: { agent_id: agentId },
      query: { limit: CHAT_CONTEXT_PAGE_SIZE, direction: 'backward', ...(pageParam === undefined ? {} : { cursor: pageParam }) }, signal
    }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.data.next_cursor ?? undefined,
    enabled: synced,
    meta: { readRoute: `/api/v1/agents/${agentId}/context` }
  })
  const messageItems = useMemo(
    () => orderContextPagesAscending((contextQuery.data?.pages ?? []).map(page => page.data))
      .filter(isChatMessage),
    [contextQuery.data]
  )
  const messageIdBatches = useMemo(() => batchMessageIds(messageItems.map(item => item.source_id)), [messageItems])
  const messageIds = useMemo(() => messageIdBatches.flat(), [messageIdBatches])
  const messagesQuery = useQuery({
    queryKey: queryKeys.route(identity, 'CORE-06', {}, { message_ids: messageIds }),
    queryFn: async ({ signal }) => {
      const messages: MessageDocument[] = []
      for (const batch of messageIdBatches) {
        const response = await client.request<BatchReadResponse<MessageDocument>>({ route: requireRoute('CORE-06'), body: { message_ids: batch }, signal })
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
  const waitingCallsQuery = useQuery({
    queryKey: queryKeys.route(identity, 'CALL-01', {}, WAITING_CALL_QUERY),
    queryFn: async ({ signal }) => {
      // Calls are paged by project. Other Agents can fill the first page.
      const route = requireRoute('CALL-01')
      const { data } = await client.request<Page<CallSummary>>({ route, query: WAITING_CALL_QUERY, signal })
      const items = [...data.items]
      let cursor = data.next_cursor
      while (cursor) {
        const page = await client.request<Page<CallSummary>>({ route, query: { ...WAITING_CALL_QUERY, cursor }, signal })
        items.push(...page.data.items)
        cursor = page.data.next_cursor
      }
      return { data: { items } }
    },
    enabled: synced,
    meta: { readRoute: '/api/v1/calls' }
  })
  const waitingCalls = (waitingCallsQuery.data?.data.items ?? []).filter(call => call.agent_id === agentId)
  const messagesPending = messageIds.length > 0 && (messagesQuery.isPending || messagesQuery.isPlaceholderData)
  const sideQuestionsSupported = configOptionsQuery.data?.data.side_questions_supported === true
  const turnEffectsSupported = configOptionsQuery.data?.data.turn_effects_supported === true
  return { agentQuery, agentDetail, session, models, sideQuestionsSupported, turnEffectsSupported, activeRun, recentRunsQuery, trackedRun, runIsActive, runDetailQuery,
    activeStepId, stepOutputQuery, stepOutput, contextQuery, messageItems, messageIds, messagesQuery, messageById, waitingCalls, waitingCallsQuery, messagesPending }
}
