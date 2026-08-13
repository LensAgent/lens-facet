import type { SuccessEnvelope } from '@lens/contracts-types'
import { LensApiError, isErrorEnvelope, normalizeError } from './errors.js'
import type { BrowserIdentity } from './identity.js'
import { browserIdentityHeaders } from './identity.js'
import { ROUTE_BY_ID, type RouteDefinition } from './routes.js'
import { consumeSse } from './sse.js'
import type {
  ApiResponse,
  ArtifactResponse,
  RequestInput,
  RequestLogEntry,
  RequestLogListener,
  SseHandlers
} from './types.js'

export class LensApiClient {
  readonly #baseUrl: string
  readonly #identity: BrowserIdentity
  readonly #listeners = new Set<RequestLogListener>()

  constructor(input: { readonly baseUrl?: string; readonly identity: BrowserIdentity }) {
    this.#baseUrl = (input.baseUrl ?? '').replace(/\/$/u, '')
    this.#identity = input.identity
  }

  get identity(): BrowserIdentity {
    return this.#identity
  }

  subscribeLogs(listener: RequestLogListener): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  async request<T = unknown>(input: RequestInput): Promise<ApiResponse<T>> {
    if (input.route.response !== 'json') throw new TypeError(`${input.route.id} is not a JSON Route.`)
    const url = this.url(input.route, input.path, input.query)
    const started = performance.now()
    const log = this.startLog(input.route, url, input.body)
    const controller = createRequestController(input.signal, input.timeoutMs ?? 15_000)
    try {
      const response = await fetch(url, {
        method: input.route.method,
        headers: this.headers(input.route, input.idempotencyKey),
        ...(input.body === undefined ? {} : { body: JSON.stringify(input.body) }),
        cache: 'no-store',
        signal: controller.signal
      })
      const durationMs = performance.now() - started
      const value = await parseJson(response)
      if (!response.ok) throw envelopeError(response.status, value)
      if (!isSuccessEnvelope(value)) {
        throw new LensApiError({
          message: 'The response is not a Lens SuccessEnvelope.',
          httpStatus: response.status,
          code: 'CLIENT_RESPONSE_INVALID',
          details: { route_id: input.route.id }
        })
      }
      this.emit({
        ...log,
        status: response.status,
        durationMs,
        response: redactResponse(input.route, value.data),
        correlationId: value.correlation_id,
        state: 'success'
      })
      return {
        data: value.data as T,
        correlationId: value.correlation_id,
        status: response.status,
        durationMs,
        headers: headersObject(response.headers)
      }
    } catch (error) {
      const normalized = controller.timedOut()
        ? new LensApiError({ message: 'The request timed out.', code: 'CLIENT_TIMEOUT', retryable: true, cause: error })
        : normalizeError(error)
      const cancelled = controller.signal.aborted && normalized.code === 'CLIENT_CANCELLED'
      this.emit({
        ...log,
        status: normalized.httpStatus,
        durationMs: performance.now() - started,
        response: null,
        error: errorForLog(normalized),
        correlationId: normalized.correlationId,
        state: cancelled ? 'cancelled' : 'error'
      })
      throw normalized
    } finally {
      controller.dispose()
    }
  }

  async artifact(input: RequestInput): Promise<ArtifactResponse> {
    if (input.route.response !== 'artifact') throw new TypeError(`${input.route.id} is not an Artifact Route.`)
    const url = this.url(input.route, input.path, input.query)
    const started = performance.now()
    const log = this.startLog(input.route, url, input.range === undefined ? null : { range: input.range })
    const controller = createRequestController(input.signal, input.timeoutMs ?? 30_000)
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          ...browserIdentityHeaders(this.#identity),
          ...(input.range === undefined ? {} : { Range: input.range })
        },
        cache: 'no-store',
        signal: controller.signal
      })
      if (!response.ok) throw envelopeError(response.status, await parseJson(response))
      if (response.status !== 200 && response.status !== 206) {
        throw new LensApiError({ message: 'The Artifact response status is invalid.', code: 'CLIENT_RESPONSE_INVALID' })
      }
      const blob = await response.blob()
      const durationMs = performance.now() - started
      const summary = {
        byte_length: blob.size,
        media_type: response.headers.get('content-type'),
        content_range: response.headers.get('content-range'),
        etag: response.headers.get('etag')
      }
      this.emit({ ...log, status: response.status, durationMs, response: summary, correlationId: null, state: 'success' })
      return {
        blob,
        status: response.status,
        durationMs,
        mediaType: response.headers.get('content-type') ?? 'application/octet-stream',
        contentLength: numberHeader(response.headers.get('content-length')),
        contentRange: response.headers.get('content-range'),
        etag: response.headers.get('etag')
      }
    } catch (error) {
      const normalized = controller.timedOut()
        ? new LensApiError({ message: 'The Artifact request timed out.', code: 'CLIENT_TIMEOUT', retryable: true, cause: error })
        : normalizeError(error)
      this.emit({
        ...log,
        status: normalized.httpStatus,
        durationMs: performance.now() - started,
        response: null,
        error: errorForLog(normalized),
        correlationId: normalized.correlationId,
        state: controller.signal.aborted ? 'cancelled' : 'error'
      })
      throw normalized
    } finally {
      controller.dispose()
    }
  }

  async events(signal: AbortSignal, handlers: SseHandlers): Promise<void> {
    const route = ROUTE_BY_ID.get('RT-02')
    if (route === undefined) throw new Error('Missing RT-02 Route Catalog entry.')
    const url = `${this.#baseUrl}/api/v1/events`
    const started = performance.now()
    const log = this.startLog(route, url, null)
    try {
      await consumeSse({ url, identity: this.#identity, signal }, {
        ...handlers,
        onOpen: () => {
          this.emit({
            ...log,
            status: 200,
            durationMs: performance.now() - started,
            response: { stream: 'open' },
            correlationId: null,
            state: 'success'
          })
          handlers.onOpen?.()
        }
      })
    } catch (error) {
      const normalized = normalizeError(error)
      this.emit({
        ...log,
        status: normalized.httpStatus,
        durationMs: performance.now() - started,
        response: null,
        error: errorForLog(normalized),
        correlationId: normalized.correlationId,
        state: signal.aborted ? 'cancelled' : 'error'
      })
      throw normalized
    }
  }

  url(
    route: RouteDefinition,
    path: Readonly<Record<string, string>> = {},
    query: Readonly<Record<string, unknown>> = {}
  ): string {
    const rendered = route.path.replace(/:([A-Za-z_][A-Za-z0-9_]*)/gu, (_, key: string) => {
      const value = path[key]
      if (value === undefined || value.trim().length === 0) throw new TypeError(`Missing path parameter: ${key}`)
      return encodeURIComponent(value.trim())
    })
    const unresolved = rendered.match(/:[A-Za-z_][A-Za-z0-9_]*/u)
    if (unresolved !== null) throw new TypeError(`Missing path parameter: ${unresolved[0].slice(1)}`)
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === '') continue
      params.set(key, String(value))
    }
    const suffix = params.size === 0 ? '' : `?${params.toString()}`
    return `${this.#baseUrl}${rendered}${suffix}`
  }

  private headers(route: RouteDefinition, idempotencyKey?: string): Readonly<Record<string, string>> {
    return {
      ...browserIdentityHeaders(this.#identity),
      Accept: 'application/json',
      ...(route.method === 'GET' || route.method === 'DELETE' ? {} : { 'Content-Type': 'application/json' }),
      ...(idempotencyKey === undefined ? {} : { 'Idempotency-Key': idempotencyKey })
    }
  }

  private startLog(route: RouteDefinition, path: string, request: unknown): RequestLogEntry {
    const entry: RequestLogEntry = {
      id: crypto.randomUUID(),
      startedAt: new Date().toISOString(),
      method: route.method,
      path,
      routeId: route.id,
      request: redactRequest(route, request),
      status: null,
      durationMs: null,
      response: null,
      error: null,
      correlationId: null,
      state: 'pending'
    }
    this.emit(entry)
    return entry
  }

  private emit(entry: RequestLogEntry): void {
    for (const listener of this.#listeners) listener(entry)
  }
}

function createRequestController(parent: AbortSignal | undefined, timeoutMs: number): {
  readonly signal: AbortSignal
  timedOut(): boolean
  dispose(): void
} {
  const controller = new AbortController()
  let timedOut = false
  const onAbort = (): void => controller.abort(parent?.reason)
  parent?.addEventListener('abort', onAbort, { once: true })
  const timer = globalThis.setTimeout(() => {
    timedOut = true
    controller.abort(new DOMException('Request timeout', 'AbortError'))
  }, timeoutMs)
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    dispose: () => {
      globalThis.clearTimeout(timer)
      parent?.removeEventListener('abort', onAbort)
    }
  }
}

function isSuccessEnvelope(value: unknown): value is SuccessEnvelope<unknown> {
  return typeof value === 'object' && value !== null && 'data' in value
    && 'correlation_id' in value && typeof value.correlation_id === 'string'
}

async function parseJson(response: Response): Promise<unknown> {
  const text = await response.text()
  if (text.length === 0) return null
  try {
    return JSON.parse(text) as unknown
  } catch (error) {
    throw new LensApiError({
      message: 'The response body is not valid JSON.',
      httpStatus: response.status,
      code: 'CLIENT_RESPONSE_INVALID',
      cause: error
    })
  }
}

function envelopeError(status: number, value: unknown): LensApiError {
  if (isErrorEnvelope(value)) {
    return new LensApiError({
      message: value.error.message,
      httpStatus: status,
      code: value.error.code,
      retryable: value.error.retryable,
      details: value.error.details,
      correlationId: value.correlation_id
    })
  }
  return new LensApiError({
    message: `The request failed with HTTP ${status}.`,
    httpStatus: status,
    code: 'CLIENT_HTTP_ERROR',
    retryable: status >= 500,
    details: { response: value }
  })
}

function headersObject(headers: Headers): Readonly<Record<string, string>> {
  return Object.fromEntries(headers.entries())
}

function numberHeader(value: string | null): number | null {
  if (value === null) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function redactRequest(route: RouteDefinition, request: unknown): unknown {
  if ((route.id === 'CFG-02' || route.id === 'CFG-03')
    && typeof request === 'object' && request !== null && 'content' in request) {
    return redactSensitive({ ...(request as Readonly<Record<string, unknown>>), content: '[redacted config content]' })
  }
  return redactSensitive(request)
}

function redactResponse(route: RouteDefinition, response: unknown): unknown {
  if ((route.id === 'CFG-01' || route.id === 'CFG-03')
    && typeof response === 'object' && response !== null && 'content' in response) {
    return redactSensitive({ ...(response as Readonly<Record<string, unknown>>), content: '[redacted config content]' })
  }
  return redactSensitive(response)
}

function redactSensitive(value: unknown, key = ''): unknown {
  if (/secret|password|authorization|api[_-]?key|browser[_-]?fingerprint|hardware[_-]?id|client[_-]?mac/iu.test(key)) {
    return '[redacted]'
  }
  if (Array.isArray(value)) return value.map((item) => redactSensitive(item))
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(Object.entries(value).map(([childKey, childValue]) => [childKey, redactSensitive(childValue, childKey)]))
}

function errorForLog(error: LensApiError): Readonly<Record<string, unknown>> {
  return {
    code: error.code,
    message: error.message,
    retryable: error.retryable,
    http_status: error.httpStatus,
    correlation_id: error.correlationId,
    details: error.details
  }
}
