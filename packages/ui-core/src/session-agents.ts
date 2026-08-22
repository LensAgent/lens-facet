import { ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { AgentSummary, Page } from '@lens/contracts-types'
import { connectionStore, queryKeys } from '@lens/domain'
import { useQuery } from '@tanstack/react-query'
import { useStore } from 'zustand'

/**
 * Compatibility adapter for the current backend's Task-scoped Agent list. The
 * target UI treats Sessions as first-class; until a Session collection route is
 * available, a root Agent supplies the Session navigation node and its embedded
 * runtime Session data is read from `AG-01`.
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

/** First Root Agent (`parent_agent_id === null`), falling back to the first Agent at all. */
export function findRootAgent(agents: readonly AgentSummary[]): AgentSummary | null {
  return agents.find((agent) => agent.parent_agent_id === null) ?? agents[0] ?? null
}
