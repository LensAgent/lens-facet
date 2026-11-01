import { ROUTE_BY_ID, LensApiError, type ApiResponse, type LensApiClient, type RouteDefinition } from '@lens/api-client'
import { connectionStore, queryKeys } from '@lens/domain'
import { ActionIcon, Tooltip, UnstyledButton } from '@mantine/core'
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import type { ReactNode } from 'react'
import { useStore } from 'zustand'
import { EmptyState, LoadingState } from './presentation.js'
import { ErrorDetail } from './RouteRunner.js'
import { message, useMessages } from './messages.js'

export function requireRoute(id: string): RouteDefinition {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return route
}

export function normalizeError(error: unknown): LensApiError {
  if (error instanceof LensApiError) return error
  return new LensApiError({ message: error instanceof Error ? error.message : 'The operation failed.' })
}

export function useOperationQuery<T>(
  client: LensApiClient,
  routeId: string,
  path: Readonly<Record<string, string>> = {},
  query: Readonly<Record<string, unknown>> = {},
  enabled = true
): UseQueryResult<ApiResponse<T>, Error> {
  const phase = useStore(connectionStore, (state) => state.phase)
  const route = requireRoute(routeId)
  const readRoute = route.path.replace(/:([A-Za-z_][A-Za-z0-9_]*)/gu, (_, key: string) => path[key] ?? `:${key}`)
  return useQuery({
    queryKey: queryKeys.route(client.scopeKey, routeId, path, query),
    queryFn: async ({ signal }) => client.request<T>({ route, path, query, signal }),
    enabled: phase === 'synced' && enabled && Object.values(path).every((value) => value.trim().length > 0),
    meta: { readRoute }
  })
}

export function useOperationMutation(client: LensApiClient) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: {
      readonly body?: unknown
      readonly idempotencyKey?: string
      readonly path?: Readonly<Record<string, string>>
      readonly query?: Readonly<Record<string, unknown>>
      readonly routeId: string
    }) => client.request({
      route: requireRoute(input.routeId),
      path: input.path ?? {},
      ...(input.body === undefined ? {} : { body: input.body }),
      ...(input.idempotencyKey === undefined ? {} : { idempotencyKey: input.idempotencyKey }),
      ...(input.query === undefined ? {} : { query: input.query })
    }),
    onSuccess: () => void queryClient.invalidateQueries()
  })
}

export function QueryCard<T>({
  children,
  query,
  subtitle,
  title
}: {
  readonly children?: (data: T) => ReactNode
  readonly query: UseQueryResult<ApiResponse<T>, Error>
  readonly subtitle?: string | undefined
  readonly title: string
}) {
  const t = useMessages()
  const refreshLabel = message(t.refreshNamed, { name: title })
  return (
    <section className="operation-card">
      <header>
        <div>
          <h3>{title}</h3>
          {subtitle !== undefined && <p>{subtitle}</p>}
        </div>
        <Tooltip label={refreshLabel}>
          <ActionIcon aria-label={refreshLabel} loading={query.isFetching} onClick={() => void query.refetch()} variant="subtle">
            <RefreshCw size={14} />
          </ActionIcon>
        </Tooltip>
      </header>
      {query.isPending && <LoadingState>{t.loading}</LoadingState>}
      {query.error !== null && <ErrorDetail error={normalizeError(query.error)} />}
      {query.data !== undefined && (
        children === undefined
          ? <pre className="operation-data">{JSON.stringify(query.data.data, null, 2)}</pre>
          : children(query.data.data)
      )}
      {!query.isPending && query.error === null && query.data === undefined && <EmptyState>{t.idle}</EmptyState>}
    </section>
  )
}

export function SelectionList<T>({
  emptyLabel,
  getId,
  getTitle,
  items,
  onSelect,
  selectedId,
  title
}: {
  readonly emptyLabel: string
  readonly getId: (item: T) => string
  readonly getTitle: (item: T) => string
  readonly items: readonly T[]
  readonly onSelect: (id: string) => void
  readonly selectedId: string | null
  readonly title: string
}) {
  return (
    <div className="selection-list" role="listbox" aria-label={title}>
      {items.length === 0 && <EmptyState>{emptyLabel}</EmptyState>}
      {items.map((item) => {
        const id = getId(item)
        return (
          <UnstyledButton
            aria-selected={id === selectedId}
            className={id === selectedId ? 'selection-list__item is-active' : 'selection-list__item'}
            key={id}
            role="option"
            type="button"
            onClick={() => onSelect(id)}
          >
            <strong>{getTitle(item)}</strong>
            <code>{compactId(id)}</code>
          </UnstyledButton>
        )
      })}
    </div>
  )
}

export function fieldText(value: unknown): string {
  return typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value)
}

export function parseIdList(value: string): readonly string[] {
  return value.split(/[,\n]/u).map((item) => item.trim()).filter(Boolean)
}

export function parseJsonObject(value: string, label: string): Readonly<Record<string, unknown>> {
  if (value.trim().length === 0) return {}
  const parsed: unknown = JSON.parse(value)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new TypeError(`${label} must be a JSON object.`)
  }
  return parsed as Readonly<Record<string, unknown>>
}

export async function downloadArtifact(
  client: LensApiClient,
  artifactId: string
): Promise<void> {
  const artifact = await client.artifact({ route: requireRoute('ART-01'), path: { artifact_id: artifactId } })
  const url = URL.createObjectURL(artifact.blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = artifactId
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 5_000)
}

export function compactId(value: string, maximum = 22): string {
  if (value.length <= maximum) return value
  return `${value.slice(0, maximum - 7)}…${value.slice(-6)}`
}
