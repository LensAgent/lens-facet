import { ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { Page, SessionSummary } from '@lens/contracts-types'
import { connectionStore, queryKeys } from '@lens/domain'
import { useQuery } from '@tanstack/react-query'
import { useStore } from 'zustand'

const ACTIVE_PAGE = { limit: 100, archive: 'active' as const }

export function useTaskSessions(client: LensApiClient, taskId: string | null) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const query = taskId === null ? {} : ACTIVE_PAGE
  return useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'SES-01', { task_id: taskId ?? '' }, query),
    queryFn: async ({ signal }) => {
      if (taskId === null) throw new Error('No Task is selected.')
      return client.request<Page<SessionSummary>>({
        route: requireRoute('SES-01'),
        path: { task_id: taskId },
        query: ACTIVE_PAGE,
        signal
      })
    },
    enabled: phase === 'synced' && taskId !== null,
    meta: taskId === null ? {} : { readRoute: `/api/v1/tasks/${taskId}/sessions` }
  })
}

/**
 * One reading of `SessionSummary.status` for every surface that shows it. The rail and the Task page
 * list the same Sessions, and two copies of this mapping is two places for a status to go stale.
 */
export function sessionStatusLabel(status: SessionSummary['status']): string {
  if (status === 'running') return 'Running'
  if (status === 'waiting') return 'Waiting'
  if (status === 'failed') return 'Failed'
  return 'Ready'
}

function requireRoute(id: string) {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return route
}
