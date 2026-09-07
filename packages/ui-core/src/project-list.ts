import { ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { Page, TaskSummary, ProjectSummary, WorkspaceSummary } from '@lens/contracts-types'
import type { ProjectDetail } from '@lens/contracts-types'
import { connectionStore, queryKeys } from '@lens/domain'
import { useQuery } from '@tanstack/react-query'
import { useStore } from 'zustand'

const PAGE = { limit: 100 }
const ACTIVE_PAGE = { ...PAGE, archive: 'active' as const }

/** 02A `ProjectPageQuery.archive`. */
export type ArchiveMode = 'active' | 'archived' | 'all'

export function useProjectList(client: LensApiClient, archive: ArchiveMode = 'active') {
  const phase = useStore(connectionStore, (state) => state.phase)
  const query = { ...PAGE, archive }
  return useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'PRJ-01', {}, query),
    queryFn: async ({ signal }) => client.request<Page<ProjectSummary>>({
      route: requireRoute('PRJ-01'),
      query,
      signal
    }),
    enabled: phase === 'synced',
    meta: { readRoute: '/api/v1/projects' }
  })
}

/**
 * `PRJ-07` options for one Project, shared so that the Project's own branch of the rail and the
 * cross-Project "Recent" list resolve to the same cache entry rather than two requests.
 */
export function projectTasksQuery(client: LensApiClient, projectId: string, synced: boolean) {
  return {
    queryKey: queryKeys.route(client.scopeKey, 'PRJ-07', { project_id: projectId }, ACTIVE_PAGE),
    queryFn: async ({ signal }: { readonly signal: AbortSignal }) => client.request<Page<TaskSummary>>({
      route: requireRoute('PRJ-07'),
      path: { project_id: projectId },
      query: ACTIVE_PAGE,
      signal
    }),
    enabled: synced,
    meta: { readRoute: `/api/v1/projects/${projectId}/tasks` }
  }
}

export function useProjectTasks(client: LensApiClient, projectId: string | null) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const options = projectTasksQuery(client, projectId ?? '', phase === 'synced' && projectId !== null)
  return useQuery({
    ...options,
    queryFn: async (context) => {
      if (projectId === null) throw new Error('No Project is selected.')
      return options.queryFn(context)
    }
  })
}

/**
 * `PRJ-03`. Holds the Task/Session totals that `Page` cannot carry, so it is only worth fetching
 * when something actually shows them -- the Project card, on open.
 */
export function useProjectDetail(client: LensApiClient, projectId: string | null, enabled: boolean) {
  const phase = useStore(connectionStore, (state) => state.phase)
  return useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'PRJ-03', { project_id: projectId ?? '' }, {}),
    queryFn: async ({ signal }) => {
      if (projectId === null) throw new Error('No Project is selected.')
      return client.request<ProjectDetail>({ route: requireRoute('PRJ-03'), path: { project_id: projectId }, signal })
    },
    enabled: enabled && phase === 'synced' && projectId !== null,
    meta: projectId === null ? {} : { readRoute: `/api/v1/projects/${projectId}` }
  })
}

export function useProjectWorkspaces(client: LensApiClient, projectId: string | null) {
  const phase = useStore(connectionStore, (state) => state.phase)
  const query = projectId === null ? {} : PAGE
  return useQuery({
    queryKey: queryKeys.route(client.scopeKey, 'WSP-01', { project_id: projectId ?? '' }, query),
    queryFn: async ({ signal }) => {
      if (projectId === null) throw new Error('No Project is selected.')
      return client.request<Page<WorkspaceSummary>>({
        route: requireRoute('WSP-01'),
        path: { project_id: projectId },
        query: PAGE,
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
