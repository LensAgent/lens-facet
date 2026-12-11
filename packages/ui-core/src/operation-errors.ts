import { LensApiError } from '@lens/api-client'

export function normalizeError(error: unknown): LensApiError {
  if (error instanceof LensApiError) return error
  return new LensApiError({ message: error instanceof Error ? error.message : 'The operation failed.' })
}

export function inputError(message: string): LensApiError {
  return new LensApiError({ message, code: 'CLIENT_INPUT_INVALID' })
}
