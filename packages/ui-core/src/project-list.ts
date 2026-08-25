import { ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { Page, TaskSummary, ProjectSummary, WorkspaceSummary } from '@lens/contracts-types'
import { connectionStore, queryKeys } from '@lens/domain'
import { useQuery } from '@tanstack/react-query'
import { useStore } from 'zustand'

const ACTIVE_PAGE = { limit: 100, archive: 'active' as const }

export function useProjectList(client: LensApiClient) {
  const phase = useStore(connectionStore, (state) => state.phase)
  return useQuery({
    queryKey: queryKeys.route(client.identity.clientId, 'PRJ-01', {}, ACTIVE_PAGE),
    queryFn: async ({ signal }) => client.request<Page<ProjectSummary>>({
      route: requireRoute('PRJ-01'),
      query: ACTIVE_PAGE,
      signal
    }),
    enabled: phase === 'synced',
    meta: { readRoute: '/api/v1/projects' }
  })
}

export function useProjectTasks(client: LensApiClient, projectId: string | null) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const query = projectId === null ? {} : ACTIVE_PAGE
  return useQuery({
    queryKey: queryKeys.route(client.identity.clientId, 'PRJ-07', { project_id: projectId ?? '' }, query),
    queryFn: async ({ signal }) => {
      if (projectId === null) throw new Error('No Project is selected.')
      return client.request<Page<TaskSummary>>({
        route: requireRoute('PRJ-07'),
        path: { project_id: projectId },
        query: ACTIVE_PAGE,
        signal
      })
    },
    enabled: phase === 'synced' && projectId !== null,
    meta: projectId === null ? {} : { readRoute: `/api/v1/projects/${projectId}/tasks` }
  })
}

export function useProjectWorkspaces(client: LensApiClient, projectId: string | null) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const query = projectId === null ? {} : ACTIVE_PAGE
  return useQuery({
    queryKey: queryKeys.route(client.identity.clientId, 'WSP-01', { project_id: projectId ?? '' }, query),
    queryFn: async ({ signal }) => {
      if (projectId === null) throw new Error('No Project is selected.')
      return client.request<Page<WorkspaceSummary>>({
        route: requireRoute('WSP-01'),
        path: { project_id: projectId },
        query: ACTIVE_PAGE,
        signal
      })
    },
    enabled: phase === 'synced' && projectId !== null,
    meta: projectId === null ? {} : { readRoute: `/api/v1/projects/${projectId}/workspaces` }
  })
}

function requireRoute(id: string) {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return route
}
