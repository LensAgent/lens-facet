import { ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { AgentSummary, Page } from '@lens/contracts-types'
import { connectionStore, queryKeys } from '@lens/domain'
import { useQuery } from '@tanstack/react-query'
import { useStore } from 'zustand'

/** First-class aggregate Session Agent tree from `SES-08`. */
export function useSessionAgents(client: LensApiClient, sessionId: string | null) {
  const phase = useStore(connectionStore, (state) => state.phase)
  return useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'SES-08', { session_id: sessionId ?? '' }, { limit: 200 }),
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
    enabled: phase === 'synced' && sessionId !== null && sessionId.length > 0,
    meta: sessionId === null ? {} : { readRoute: `/api/v1/sessions/${sessionId}/agents` }
  })
}
