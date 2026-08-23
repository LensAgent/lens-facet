import { UiButton, UiInput, UiTextarea } from './controls.js'
import {
  LensApiError,
  ROUTE_BY_ID,
  routesForArea,
  type LensApiClient,
  type RouteArea,
  type RouteDefinition
} from '@lens/api-client'
import { connectionStore, queryKeys } from '@lens/domain'
import { ActionIcon, Tooltip, UnstyledButton } from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, ChevronLeft, ChevronRight, Download, Play, RefreshCw, RotateCcw, Square } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { JsonView } from './JsonView.js'

interface ExecutionResult {
  readonly data: unknown
  readonly status: number
  readonly durationMs: number
  readonly correlationId: string | null
  readonly recoveredPageConflict?: boolean
}

export function RouteWorkbench({
  area,
  client,
  initialRouteId
}: {
  readonly area: RouteArea
  readonly client: LensApiClient
  readonly initialRouteId?: string
}) {
  const routes = routesForArea(area)
  const firstId = initialRouteId !== undefined && routes.some((item) => item.id === initialRouteId)
    ? initialRouteId
    : routes[0]?.id ?? ''
  const [selectedId, setSelectedId] = useState(firstId)
  const selected = ROUTE_BY_ID.get(selectedId) ?? routes[0]
  if (selected === undefined) return <div className="empty-state">No registered Routes in this area.</div>
  return (
    <div className="workbench">
      <aside className="route-list" aria-label={`${area} Routes`}>
        {routes.map((item) => (
          <UnstyledButton
            key={item.id}
            type="button"
            className={item.id === selected.id ? 'route-list__item is-active' : 'route-list__item'}
            onClick={() => setSelectedId(item.id)}
          >
            <span className={`method method--${item.method.toLowerCase()}`}>{item.method}</span>
            <span className="route-list__copy">
              <strong>{item.title}</strong>
              <code>{item.path}</code>
            </span>
          </UnstyledButton>
        ))}
      </aside>
      <RouteRunner key={selected.id} client={client} route={selected} />
    </div>
  )
}

export function RouteRunner({ client, route }: { readonly client: LensApiClient; readonly route: RouteDefinition }) {
  const queryClient = useQueryClient()
  const pathKeys = useMemo(() => [...route.path.matchAll(/:([A-Za-z_][A-Za-z0-9_]*)/gu)].map((match) => match[1] ?? ''), [route.path])
  const [path, setPath] = useState<Record<string, string>>(() => Object.fromEntries(pathKeys.map((key) => [key, ''])))
  const [queryText, setQueryText] = useState(() => JSON.stringify(route.queryTemplate ?? {}, null, 2))
  const [bodyText, setBodyText] = useState(() => route.bodyTemplate === undefined ? '' : JSON.stringify(route.bodyTemplate, null, 2))
  const [rangeText, setRangeText] = useState('')
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const [result, setResult] = useState<ExecutionResult | null>(null)
  const [error, setError] = useState<LensApiError | null>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const connectionPhase = useStore(connectionStore, (state) => state.phase)
  const pathSignature = JSON.stringify(path)

  useEffect(() => {
    if (route.idempotentMutation) setIdempotencyKey(crypto.randomUUID())
  }, [bodyText, pathSignature, route.idempotentMutation])

  const mutation = useMutation({
    mutationKey: ['route-runner', route.id],
    mutationFn: async (): Promise<ExecutionResult> => {
      const query = parseObject(queryText, 'Query')
      const body = bodyText.trim().length === 0 ? undefined : parseJson(bodyText, 'Body')
      const controller = new AbortController()
      controllerRef.current = controller
      if (route.response === 'artifact') {
        const artifact = await client.artifact({
          route,
          path,
          query,
          signal: controller.signal,
          ...(rangeText.trim().length === 0 ? {} : { range: rangeText.trim() })
        })
        const objectUrl = URL.createObjectURL(artifact.blob)
        const anchor = document.createElement('a')
        anchor.href = objectUrl
        anchor.download = `${path.artifact_id ?? 'artifact'}`
        anchor.click()
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 5_000)
        return {
          data: {
            byte_length: artifact.blob.size,
            media_type: artifact.mediaType,
            content_range: artifact.contentRange,
            etag: artifact.etag
          },
          status: artifact.status,
          durationMs: artifact.durationMs,
          correlationId: null
        }
      }
      try {
        const response = await client.request({
          route,
          path,
          query,
          ...(body === undefined ? {} : { body }),
          ...(route.idempotentMutation ? { idempotencyKey } : {}),
          signal: controller.signal
        })
        return responseResult(response)
      } catch (requestError) {
        if (requestError instanceof LensApiError
          && (requestError.code === 'PAGE_CURSOR_INVALID' || requestError.code === 'PAGE_REVISION_CONFLICT')
          && 'cursor' in query) {
          const firstPage = { ...query }
          delete firstPage.cursor
          setQueryText(JSON.stringify(firstPage, null, 2))
          const response = await client.request({
            route,
            path,
            query: firstPage,
            ...(body === undefined ? {} : { body }),
            signal: controller.signal
          })
          return { ...responseResult(response), recoveredPageConflict: true }
        }
        throw requestError
      }
    },
    onSuccess: (value) => {
      setResult(value)
      setError(null)
      if (route.method !== 'GET') void queryClient.invalidateQueries()
      if (route.idempotentMutation) setIdempotencyKey(crypto.randomUUID())
    },
    onError: (value) => {
      setResult(null)
      setError(value instanceof LensApiError
        ? value
        : new LensApiError({ message: value instanceof Error ? value.message : 'The operation failed.' }))
    },
    onSettled: () => {
      controllerRef.current = null
    }
  })

  const page = pageValue(result?.data)
  return (
    <section className="route-runner">
      <header className="route-runner__header">
        <div>
          <div className="route-heading">
            <span className={`method method--${route.method.toLowerCase()}`}>{route.method}</span>
            <h2>{route.title}</h2>
            <code>{route.id}</code>
          </div>
          <p>{route.description}</p>
        </div>
        {route.response === 'sse' && <span className="status-chip status-chip--info">managed connection</span>}
      </header>

      {route.response === 'sse' ? (
        <div className="empty-state">
          <Ban size={20} />
          The event Route is owned by the synchronization controller and cannot be opened as a second ad hoc stream.
        </div>
      ) : (
        <>
          <div className="request-editor">
            <div className="request-url">
              <span className={`method method--${route.method.toLowerCase()}`}>{route.method}</span>
              <code>{route.path}</code>
            </div>
            {pathKeys.length > 0 && (
              <div className="field-grid">
                {pathKeys.map((key) => (
                  <label key={key}>
                    <span>{key}</span>
                    <UiInput
                      value={path[key] ?? ''}
                      required
                      onChange={(event) => setPath((current) => ({ ...current, [key]: event.target.value }))}
                    />
                  </label>
                ))}
              </div>
            )}
            {route.queryTemplate !== undefined && (
              <label className="code-field">
                <span>Query</span>
                <UiTextarea value={queryText} spellCheck={false} onChange={(event) => setQueryText(event.target.value)} />
              </label>
            )}
            {route.bodyTemplate !== undefined && (
              <label className="code-field">
                <span>JSON body</span>
                <UiTextarea value={bodyText} spellCheck={false} onChange={(event) => setBodyText(event.target.value)} />
              </label>
            )}
            {route.response === 'artifact' && (
              <label>
                <span>Range Header (optional)</span>
                <UiInput value={rangeText} placeholder="bytes=0-1023" onChange={(event) => setRangeText(event.target.value)} />
              </label>
            )}
            {route.idempotentMutation && (
              <label>
                <span>Idempotency-Key</span>
                <div className="field-with-action">
                  <UiInput value={idempotencyKey} readOnly />
                  <Tooltip label="Generate new key">
                    <ActionIcon aria-label="Generate new key" onClick={() => setIdempotencyKey(crypto.randomUUID())} variant="subtle">
                      <RotateCcw size={15} />
                    </ActionIcon>
                  </Tooltip>
                </div>
              </label>
            )}
            <div className="action-row">
              <UiButton
                type="button"
                variant="filled"
                disabled={connectionPhase !== 'synced' || mutation.isPending || pathKeys.some((key) => (path[key] ?? '').trim().length === 0)}
                onClick={() => mutation.mutate()}
              >
                {mutation.isPending ? <RefreshCw className="spin" size={16} /> : route.response === 'artifact' ? <Download size={16} /> : <Play size={16} />}
                {mutation.isPending ? 'Running' : route.response === 'artifact' ? 'Download' : 'Send'}
              </UiButton>
              <UiButton
                type="button"
                variant="default"
                disabled={!mutation.isPending}
                onClick={() => controllerRef.current?.abort()}
              >
                <Square size={14} /> Cancel
              </UiButton>
            </div>
          </div>

          <div className="response-panel" aria-live="polite">
            <header>
              <h3>Response</h3>
              {result !== null && (
                <div className="response-meta">
                  <span className="status-chip status-chip--ok">HTTP {result.status}</span>
                  <span>{result.durationMs.toFixed(1)} ms</span>
                  {result.correlationId !== null && <code>{result.correlationId}</code>}
                </div>
              )}
            </header>
            {result?.recoveredPageConflict === true && (
              <div className="notice notice--warning">The cursor was stale or invalid. The client discarded it and loaded the first page.</div>
            )}
            {error !== null && <ErrorDetail error={error} />}
            {result === null && error === null && <div className="empty-state">No response yet.</div>}
            {result !== null && <JsonView value={result.data} label="Response JSON" />}
            {page !== null && (
              <div className="pagination-bar">
                <span>{page.items.length} items · revision {page.collection_revision}</span>
                <UiButton type="button" variant="default" disabled={!queryHasCursor(queryText)} onClick={() => setQueryText(withoutCursor(queryText))}>
                  <ChevronLeft size={15} /> First
                </UiButton>
                <UiButton type="button" variant="default" disabled={page.next_cursor === null} onClick={() => setQueryText(withCursor(queryText, page.next_cursor))}>
                  Next <ChevronRight size={15} />
                </UiButton>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  )
}

export function RouteSummary({
  client,
  routeId,
  title
}: {
  readonly client: LensApiClient
  readonly routeId: string
  readonly title: string
}) {
  const queryClient = useQueryClient()
  const route = ROUTE_BY_ID.get(routeId)
  const connectionPhase = useStore(connectionStore, (state) => state.phase)
  const query = useQuery({
    queryKey: queryKeys.route(client.identity.clientId, routeId, {}, route?.queryTemplate ?? {}),
    queryFn: async ({ signal }) => {
      if (route === undefined) throw new Error(`Unknown Route ${routeId}`)
      return client.request({
        route,
        ...(route.queryTemplate === undefined ? {} : { query: route.queryTemplate }),
        signal
      })
    },
    enabled: route !== undefined && connectionPhase === 'synced',
    meta: { readRoute: route?.path }
  })
  return (
    <section className="summary-band">
      <header>
        <h2>{title}</h2>
        <Tooltip label={query.isFetching ? 'Cancel' : 'Refresh'}>
          <ActionIcon
            aria-label={query.isFetching ? 'Cancel' : 'Refresh'}
            disabled={connectionPhase !== 'synced'}
            onClick={() => query.isFetching
              ? void queryClient.cancelQueries({ queryKey: queryKeys.route(client.identity.clientId, routeId, {}, route?.queryTemplate ?? {}) })
              : void query.refetch()}
            variant="subtle"
          >
            {query.isFetching ? <Square size={14} /> : <RefreshCw size={16} />}
          </ActionIcon>
        </Tooltip>
      </header>
      {query.error !== null && <ErrorDetail error={query.error instanceof LensApiError ? query.error : new LensApiError({ message: query.error.message })} />}
      {query.data !== undefined && <JsonView value={query.data.data} label={title} />}
      {connectionPhase !== 'synced' && <div className="empty-state">Waiting for synchronized connection.</div>}
      {connectionPhase === 'synced' && query.isPending && <div className="loading-line">Loading</div>}
    </section>
  )
}

export function ErrorDetail({ error }: { readonly error: LensApiError }) {
  const revisionConflict = error.code === 'REVISION_CONFLICT' || error.code === 'CONFIG_CONFLICT'
  return (
    <div className="error-detail" role="alert">
      <header>
        <strong>{error.code}</strong>
        {error.httpStatus !== null && <span>HTTP {error.httpStatus}</span>}
        {error.retryable && <span className="status-chip status-chip--warning">retryable</span>}
      </header>
      <p>{error.message}</p>
      {revisionConflict && <p>Refresh the source object, review the new revision, and confirm before resubmitting.</p>}
      {error.correlationId !== null && <code>{error.correlationId}</code>}
      {Object.keys(error.details).length > 0 && <JsonView value={error.details} label="Error details" />}
    </div>
  )
}

function responseResult(response: { readonly data: unknown; readonly status: number; readonly durationMs: number; readonly correlationId: string | null }): ExecutionResult {
  return {
    data: response.data,
    status: response.status,
    durationMs: response.durationMs,
    correlationId: response.correlationId
  }
}

function parseObject(text: string, label: string): Record<string, unknown> {
  const value = parseJson(text, label)
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError(`${label} must be a JSON object.`)
  return { ...value }
}

function parseJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch (error) {
    throw new LensApiError({ message: `${label} is not valid JSON.`, code: 'CLIENT_INPUT_INVALID', cause: error })
  }
}

function pageValue(value: unknown): { readonly items: readonly unknown[]; readonly next_cursor: string | null; readonly collection_revision: string } | null {
  if (typeof value !== 'object' || value === null || !('items' in value) || !Array.isArray(value.items)) return null
  const next = 'next_cursor' in value && (typeof value.next_cursor === 'string' || value.next_cursor === null) ? value.next_cursor : null
  const revision = 'collection_revision' in value && typeof value.collection_revision === 'string' ? value.collection_revision : 'unknown'
  return { items: value.items, next_cursor: next, collection_revision: revision }
}

function withCursor(text: string, cursor: string | null): string {
  const query = parseObject(text, 'Query')
  if (cursor === null) delete query.cursor
  else query.cursor = cursor
  return JSON.stringify(query, null, 2)
}

function withoutCursor(text: string): string {
  return withCursor(text, null)
}

function queryHasCursor(text: string): boolean {
  try {
    const query = parseObject(text, 'Query')
    return typeof query.cursor === 'string'
  } catch {
    return false
  }
}
