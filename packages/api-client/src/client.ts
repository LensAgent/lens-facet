import type { PairStatus, SuccessEnvelope } from '@lens/contracts-types'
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
  #pairCredential = ''
  #pairing: Promise<PairStatus> | null = null
  readonly #credentialStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined
  readonly #credentialStorageKey: string
  #projectId: string | null

  constructor(input: {
    readonly baseUrl?: string
    readonly identity: BrowserIdentity
    readonly projectId?: string | null
    readonly credentialStorage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
  }) {
    this.#baseUrl = (input.baseUrl ?? '').replace(/\/$/u, '')
    this.#identity = input.identity
    this.#projectId = input.projectId ?? null
    this.#credentialStorage = input.credentialStorage
    this.#credentialStorageKey = `lens-facet.pair-credential:${this.#baseUrl}:${input.identity.clientId}`
    const saved = this.#credentialStorage?.getItem(this.#credentialStorageKey)
    if (saved) {
      try {
        this.assertSecureEndpoint()
        if (!/^[A-Za-z0-9_-]{43}$/u.test(saved)) throw new TypeError('Invalid legacy Pair credential.')
        this.#pairCredential = saved
      }
      catch { this.#credentialStorage?.removeItem(this.#credentialStorageKey) }
    }
  }

  /** Only legacy migration reads browser storage; new credentials remain in HttpOnly cookies. */
  async pairingStatus(signal?: AbortSignal): Promise<PairStatus> {
    const status = (await this.request<PairStatus>({ route: requiredRoute('PAIR-03'), ...(signal === undefined ? {} : { signal }) })).data
    if (status.status === 'active') this.clearLegacyCredential()
    return status
  }

  ensurePaired(signal?: AbortSignal): Promise<PairStatus> {
    if (this.#pairing !== null) return this.#pairing
    const pending = this.pair(signal)
    this.#pairing = pending
    void pending.finally(() => { if (this.#pairing === pending) this.#pairing = null }).catch(() => undefined)
    return pending
  }

  async forgetPairing(): Promise<void> {
    await this.request({ route: requiredRoute('PAIR-04'), body: {} })
    this.clearLegacyCredential()
  }

  private async pair(signal?: AbortSignal): Promise<PairStatus> {
    const options = signal === undefined ? {} : { signal }
    let status = await this.pairingStatus(signal)
    if (status.status === 'unpaired') {
      const started = await this.request<Pick<PairStatus, 'client_id' | 'request_id' | 'status' | 'expires_at'>>({ route: requiredRoute('PAIR-01'), body: {}, ...options })
      status = { ...status, ...started.data }
    }
    if (status.status === 'confirm_required') {
      if (typeof status.request_id !== 'string' || !status.request_id) throw new LensApiError({ code: 'CLIENT_RESPONSE_INVALID', message: 'The pairing request is missing its identifier.' })
      status = (await this.request<PairStatus>({ route: requiredRoute('PAIR-02'), body: { request_id: status.request_id }, ...options })).data
    }
    if (status.status === 'active') {
      this.clearLegacyCredential()
      return status
    }
    const code = status.status === 'revoked' ? 'CLIENT_REVOKED' : status.status === 'recovery_required' ? 'CLIENT_PAIR_RECOVERY_REQUIRED' : 'CLIENT_UNVERIFIED'
    throw new LensApiError({ code, message: code === 'CLIENT_UNVERIFIED' ? 'Waiting for device approval.' : 'Restore this browser pairing in Launcher.', retryable: code === 'CLIENT_UNVERIFIED' })
  }

  private clearLegacyCredential(): void {
    this.#credentialStorage?.removeItem(this.#credentialStorageKey)
    this.#pairCredential = ''
  }

  private assertSecureEndpoint(): void {
    const endpoint = new URL(this.#baseUrl || globalThis.location?.href || 'http://localhost')
    if (endpoint.protocol !== 'https:' && (endpoint.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname))) throw new TypeError('Remote Lens connections require HTTPS.')
  }

  get identity(): BrowserIdentity {
    return this.#identity
  }

  get projectId(): string | null {
    return this.#projectId
  }

  get scopeKey(): string {
    return `${this.#identity.clientId}:${this.#projectId ?? 'project:default'}`
  }

  setProjectId(projectId: string | null): void {
    // `undefined` is rejected rather than coerced. It reaches here whenever a response is
    // missing the id field the caller read — a server sending `id` where the contract says
    // `project_id`, say — and `projectId?.trim() ?? null` would quietly turn that into
    // "no project", or worse, an `x-lens-project-id: undefined` header that 404s every
    // request with no hint as to why. Failing at the assignment names the real fault.
    if (projectId === undefined) {
      throw new TypeError('projectId is undefined. The caller read an id field that the response does not contain.')
    }
    if (projectId !== null && projectId.trim().length === 0) {
      throw new TypeError('projectId must be null or a non-empty ID.')
    }
    this.#projectId = projectId?.trim() ?? null
  }

  subscribeLogs(listener: RequestLogListener): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  async request<T = unknown>(input: RequestInput): Promise<ApiResponse<T>> {
    this.assertSecureEndpoint()
    if (input.route.response === 'artifact' || input.route.response === 'sse') {
      throw new TypeError(`${input.route.id} is not a request/response Route.`)
    }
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
        credentials: 'include',
        signal: controller.signal
      })
      const durationMs = performance.now() - started
      const rawBody = await response.text()
      const value = input.route.response === 'text'
        ? rawBody
        : parseJsonText(rawBody, response.status)
      if (!response.ok) {
        const errorValue = input.route.response === 'text' ? tryParseJsonText(rawBody) : value
        throw envelopeError(response.status, errorValue)
      }
      const data = input.route.response === 'json'
        ? successData(value, input.route.id, response.status)
        : value
      const correlationId = input.route.response === 'json' && isSuccessEnvelope(value)
        ? value.correlation_id
        : null
      this.emit({
        ...log,
        status: response.status,
        durationMs,
        response: redactResponse(input.route, data),
        correlationId,
        state: 'success'
      })
      return {
        data: data as T,
        correlationId,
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
    this.assertSecureEndpoint()
    if (input.route.response !== 'artifact') throw new TypeError(`${input.route.id} is not an Artifact Route.`)
    const url = this.url(input.route, input.path, input.query)
    const started = performance.now()
    const log = this.startLog(input.route, url, input.range === undefined ? null : { range: input.range })
    const controller = createRequestController(input.signal, input.timeoutMs ?? 30_000)
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          ...browserIdentityHeaders(this.#identity, this.#pairCredential),
          ...this.projectHeaders(),
          ...(input.range === undefined ? {} : { Range: input.range })
        },
        cache: 'no-store',
        credentials: 'include',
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
    this.assertSecureEndpoint()
    const route = ROUTE_BY_ID.get('RT-02')
    if (route === undefined) throw new Error('Missing RT-02 Route Catalog entry.')
    const projectQuery = this.#projectId === null
      ? ''
      : `?project_id=${encodeURIComponent(this.#projectId)}`
    const url = `${this.#baseUrl}/api/v1/events${projectQuery}`
    const started = performance.now()
    const log = this.startLog(route, url, null)
    try {
      await consumeSse({ url, identity: this.#identity, credential: this.#pairCredential, signal }, {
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
      ...browserIdentityHeaders(this.#identity, this.#pairCredential),
      ...this.projectHeaders(),
      Accept: route.response === 'text' ? 'text/plain' : 'application/json',
      ...(route.method === 'GET' || route.method === 'DELETE' ? {} : { 'Content-Type': 'application/json' }),
      ...(idempotencyKey === undefined ? {} : { 'Idempotency-Key': idempotencyKey })
    }
  }

  private projectHeaders(): Readonly<Record<string, string>> {
    return this.#projectId === null ? {} : { 'X-Lens-Project-Id': this.#projectId }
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

function requiredRoute(id: string): RouteDefinition {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing Route Catalog entry: ${id}`)
  return route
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
  return parseJsonText(await response.text(), response.status)
}

function parseJsonText(text: string, httpStatus: number): unknown {
  if (text.length === 0) return null
  try {
    return JSON.parse(text) as unknown
  } catch (error) {
    throw new LensApiError({
      message: 'The response body is not valid JSON.',
      httpStatus,
      code: 'CLIENT_RESPONSE_INVALID',
      cause: error
    })
  }
}

function tryParseJsonText(text: string): unknown {
  if (text.length === 0) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

function successData(value: unknown, routeId: string, httpStatus: number): unknown {
  if (isSuccessEnvelope(value)) return value.data
  throw new LensApiError({
    message: 'The response is not a Lens SuccessEnvelope.',
    httpStatus,
    code: 'CLIENT_RESPONSE_INVALID',
    details: { route_id: routeId }
  })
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
  if (route.area === 'config'
    && typeof request === 'object' && request !== null && 'content' in request) {
    return redactSensitive({ ...(request as Readonly<Record<string, unknown>>), content: '[redacted config content]' })
  }
  return redactSensitive(request)
}

function redactResponse(route: RouteDefinition, response: unknown): unknown {
  if (route.area === 'config'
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
