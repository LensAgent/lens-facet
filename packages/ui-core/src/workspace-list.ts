import { ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { Page, TaskSummary, WorkspaceSummary } from '@lens/contracts-types'
import { connectionStore, queryKeys } from '@lens/domain'
import { useQuery } from '@tanstack/react-query'
import { useStore } from 'zustand'

const ACTIVE_PAGE = { limit: 100, archive: 'active' as const }

export function useWorkspaceList(client: LensApiClient) {
  const phase = useStore(connectionStore, (state) => state.phase)
  return useQuery({
    queryKey: queryKeys.route(client.identity.clientId, 'WS-01', {}, ACTIVE_PAGE),
    queryFn: async ({ signal }) => client.request<Page<WorkspaceSummary>>({
      route: requireRoute('WS-01'),
      query: ACTIVE_PAGE,
      signal
    }),
    enabled: phase === 'synced',
    meta: { readRoute: '/api/v1/workspaces' }
  })
}

export function useWorkspaceTasks(client: LensApiClient, workspaceId: string | null) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const query = workspaceId === null ? {} : ACTIVE_PAGE
  return useQuery({
    queryKey: queryKeys.route(client.identity.clientId, 'WS-07', { workspace_id: workspaceId ?? '' }, query),
    queryFn: async ({ signal }) => {
      if (workspaceId === null) throw new Error('No Workspace is selected.')
      return client.request<Page<TaskSummary>>({
        route: requireRoute('WS-07'),
        path: { workspace_id: workspaceId },
        query: ACTIVE_PAGE,
        signal
      })
    },
    enabled: phase === 'synced' && workspaceId !== null,
    meta: workspaceId === null ? {} : { readRoute: `/api/v1/workspaces/${workspaceId}/tasks` }
  })
}

function requireRoute(id: string) {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return route
}
