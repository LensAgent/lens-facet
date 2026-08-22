import { ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { AgentSummary, Page } from '@lens/contracts-types'
import { connectionStore, queryKeys } from '@lens/domain'
import { useQuery } from '@tanstack/react-query'
import { useStore } from 'zustand'

/**
 * Compatibility adapter retained for legacy Task-scoped views. The current
 * Session workbench uses `useSessionAgents` and the first-class Session routes.
 */
export function useTaskAgents(client: LensApiClient, taskId: string | null) {
  const phase = useStore(connectionStore, (state) => state.phase)
  return useQuery({
    queryKey: queryKeys.route(client.identity.clientId, 'TASK-04', { task_id: taskId ?? '' }, { limit: 10 }),
    queryFn: async ({ signal }) => {
      if (taskId === null) throw new Error('No Task is selected.')
      const route = ROUTE_BY_ID.get('TASK-04')
      if (route === undefined) throw new Error('Missing TASK-04 Route Catalog entry.')
      return client.request<Page<AgentSummary>>({ route, path: { task_id: taskId }, query: { limit: 10 }, signal })
    },
    enabled: phase === 'synced' && taskId !== null,
    meta: taskId === null ? {} : { readRoute: `/api/v1/tasks/${taskId}/agents` }
  })
}

/** First-class aggregate Session Agent tree from `SES-08`. */
export function useSessionAgents(client: LensApiClient, sessionId: string | null) {
  const phase = useStore(connectionStore, (state) => state.phase)
  return useQuery({
    queryKey: queryKeys.route(client.identity.clientId, 'SES-08', { session_id: sessionId ?? '' }, { limit: 200 }),
    queryFn: async ({ signal }) => {
      if (sessionId === null) throw new Error('No Session is selected.')
      const route = ROUTE_BY_ID.get('SES-08')
      if (route === undefined) throw new Error('Missing SES-08 Route Catalog entry.')
      return client.request<Page<AgentSummary>>({
        route,
        path: { session_id: sessionId },
        query: { limit: 200 },
        signal
      })
    },
    enabled: phase === 'synced' && sessionId !== null,
    meta: sessionId === null ? {} : { readRoute: `/api/v1/sessions/${sessionId}/agents` }
  })
}

/** First Root Agent (`parent_agent_id === null`), falling back to the first Agent at all. */
export function findRootAgent(agents: readonly AgentSummary[]): AgentSummary | null {
  return agents.find((agent) => agent.parent_agent_id === null) ?? agents[0] ?? null
}
