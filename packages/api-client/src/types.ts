import type { RuntimeEvent } from '@lens/contracts-types'
import type { RouteDefinition } from './routes.js'

export interface RequestInput {
  readonly route: RouteDefinition
  readonly path?: Readonly<Record<string, string>>
  readonly query?: Readonly<Record<string, unknown>>
  readonly body?: unknown
  readonly idempotencyKey?: string
  readonly signal?: AbortSignal
  readonly timeoutMs?: number
  readonly range?: string
}

export interface ApiResponse<T> {
  readonly data: T
  readonly correlationId: string | null
  readonly status: number
  readonly durationMs: number
  readonly headers: Readonly<Record<string, string>>
}

export interface ArtifactResponse {
  readonly blob: Blob
  readonly status: 200 | 206
  readonly durationMs: number
  readonly mediaType: string
  readonly contentLength: number | null
  readonly contentRange: string | null
  readonly etag: string | null
}

export interface RequestLogEntry {
  readonly id: string
  readonly startedAt: string
  readonly method: string
  readonly path: string
  readonly routeId: string
  readonly request: unknown
  readonly status: number | null
  readonly durationMs: number | null
  readonly response: unknown
  readonly error: unknown
  readonly correlationId: string | null
  readonly state: 'pending' | 'success' | 'error' | 'cancelled'
}

export type RequestLogListener = (entry: RequestLogEntry) => void

export interface SseHandlers {
  readonly onOpen?: () => void
  readonly onEvent: (event: RuntimeEvent) => void | Promise<void>
}
