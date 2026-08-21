import { ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { Page, TaskSummary } from '@lens/contracts-types'
import { connectionStore, queryKeys } from '@lens/domain'
import { useQuery } from '@tanstack/react-query'
import { useStore } from 'zustand'

/**
 * `TASK-01` (active session/Task list) as a reusable hook — used by the sidebar
 * `SessionList` (App.tsx) and by the `/session` slash command in
 * `SessionComposer.tsx`/`ChatView.tsx`, so both read the same cached query instead
 * of issuing duplicate requests.
 */
export function useTaskList(client: LensApiClient) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const queryParams = { limit: 50, archive: 'active' as const }
  return useQuery({
    queryKey: queryKeys.route(client.identity.clientId, 'TASK-01', {}, queryParams),
    queryFn: async ({ signal }) => {
      const route = ROUTE_BY_ID.get('TASK-01')
      if (route === undefined) throw new Error('Missing TASK-01 Route Catalog entry.')
      return client.request<Page<TaskSummary>>({ route, query: queryParams, signal })
    },
    enabled: phase === 'synced',
    meta: { readRoute: '/api/v1/tasks' }
  })
}
