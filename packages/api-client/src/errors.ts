import type { ErrorEnvelope } from '@lens/contracts-types'

export class LensApiError extends Error {
  readonly httpStatus: number | null
  readonly code: string
  readonly retryable: boolean
  readonly details: Readonly<Record<string, unknown>>
  readonly correlationId: string | null
  readonly causeValue: unknown

  constructor(input: {
    readonly message: string
    readonly httpStatus?: number | null
    readonly code?: string
    readonly retryable?: boolean
    readonly details?: Readonly<Record<string, unknown>>
    readonly correlationId?: string | null
    readonly cause?: unknown
  }) {
    super(input.message, input.cause === undefined ? undefined : { cause: input.cause })
    this.name = 'LensApiError'
    this.httpStatus = input.httpStatus ?? null
    this.code = input.code ?? 'CLIENT_TRANSPORT_ERROR'
    this.retryable = input.retryable ?? false
    this.details = input.details ?? {}
    this.correlationId = input.correlationId ?? null
    this.causeValue = input.cause
  }
}

export function isErrorEnvelope(value: unknown): value is ErrorEnvelope {
  if (typeof value !== 'object' || value === null || !('error' in value)) return false
  const error = value.error
  return typeof error === 'object' && error !== null
    && 'code' in error && typeof error.code === 'string'
    && 'message' in error && typeof error.message === 'string'
}

export function normalizeError(error: unknown): LensApiError {
  if (error instanceof LensApiError) return error
  if (error instanceof DOMException && error.name === 'AbortError') {
    return new LensApiError({ message: 'The request was cancelled.', code: 'CLIENT_CANCELLED', cause: error })
  }
  return new LensApiError({
    message: error instanceof Error ? error.message : 'The request failed before a response was received.',
    code: 'CLIENT_TRANSPORT_ERROR',
    retryable: true,
    cause: error
  })
}
