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

/** Recovery instructions shared by connection and configuration screens. */
export function pairingGuidance(code: string): { readonly title: string; readonly detail: string } | null {
  switch (code) {
    case 'CLIENT_UNVERIFIED':
      return {
        title: 'Device approval required',
        detail: 'The browser is waiting for approval. Launcher automatically approves eligible local requests; other requests can be approved in Core pairing.'
      }
    case 'CLIENT_CREDENTIAL_INVALID':
      return {
        title: 'Browser pairing needs recovery',
        detail: 'This browser no longer holds a valid connection credential. Restore this device in Launcher Core pairing, then retry.'
      }
    case 'CLIENT_REVOKED':
      return { title: 'Device access revoked', detail: 'This device was revoked. Restore it explicitly in Launcher Core pairing before connecting again.' }
    case 'CLIENT_PAIR_RECOVERY_REQUIRED':
      return { title: 'Browser pairing needs recovery', detail: 'A pairing already exists for this browser. Restore it in Launcher Core pairing, then retry.' }
    case 'PERMISSION_DENIED':
      return { title: 'Permission required', detail: 'This device is connected but does not have permission for this operation.' }
    case 'STRONG_TRUST_REQUIRED':
      return {
        title: 'Configuration access required',
        detail: 'This device is connected but does not have configuration access. Ask the local administrator to adjust its permissions.'
      }
    default:
      return null
  }
}
