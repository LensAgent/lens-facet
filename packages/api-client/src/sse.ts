import type { RuntimeEvent } from '@lens/contracts-types'
import { LensApiError, isErrorEnvelope, normalizeError } from './errors.js'
import type { BrowserIdentity } from './identity.js'
import { browserIdentityHeaders } from './identity.js'
import type { SseHandlers } from './types.js'

export async function consumeSse(
  input: {
    readonly url: string
    readonly identity: BrowserIdentity
    /** Core requires a Pair credential on the event stream exactly as it does on every other route. */
    readonly credential?: string | null
    readonly signal: AbortSignal
  },
  handlers: SseHandlers
): Promise<void> {
  let response: Response
  try {
    response = await fetch(input.url, {
      method: 'GET',
      headers: {
        ...browserIdentityHeaders(input.identity),
        // The event stream is an API route like any other, so it carries the credential too. Sent as a header
        // rather than a query parameter because this is `fetch`, not `EventSource`, and a token in a URL ends up
        // in logs.
        ...(input.credential === undefined || input.credential === null ? {} : { Authorization: `Bearer ${input.credential}` }),
        Accept: 'text/event-stream'
      },
      cache: 'no-store',
      signal: input.signal
    })
  } catch (error) {
    throw normalizeError(error)
  }
  if (!response.ok) throw await responseError(response)
  if (response.body === null) {
    throw new LensApiError({ message: 'The SSE response has no readable body.', code: 'CLIENT_STREAM_INVALID' })
  }
  handlers.onOpen?.()
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  // `AbortController.abort()` errors the fetch's response stream, but that's
  // a JS-level signal — it does not itself guarantee the browser tears down
  // the underlying TCP connection immediately. `releaseLock()` alone (the
  // only cleanup this had before) just detaches this reader; it doesn't tell
  // the browser the connection is done. Explicitly cancelling the reader is
  // what actually releases the per-origin HTTP/1.1 connection slot (capped at
  // ~6 by most browsers) — without it, every failed reconnect attempt can
  // leave one slot stuck in limbo, eventually exhausting the pool and making
  // even a plain health check hang forever waiting for a free connection.
  // Listening directly on the signal (rather than only reacting to
  // `reader.read()` rejecting) cancels as soon as the abort fires, not
  // whenever that pending read happens to settle.
  const onAbort = (): void => { void reader.cancel().catch(() => {}) }
  input.signal.addEventListener('abort', onAbort, { once: true })
  try {
    while (true) {
      const { value, done } = await reader.read()
      buffer += decoder.decode(value, { stream: !done }).replaceAll('\r\n', '\n')
      let boundary = buffer.indexOf('\n\n')
      while (boundary >= 0) {
        const frame = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        const event = parseSseFrame(frame)
        if (event !== null) await handlers.onEvent(event)
        boundary = buffer.indexOf('\n\n')
      }
      if (done) break
    }
  } catch (error) {
    if (input.signal.aborted) return
    throw normalizeError(error)
  } finally {
    input.signal.removeEventListener('abort', onAbort)
    // Cancel on *every* exit path, not only on abort. The reasoning above applies just as
    // much when `handlers.onEvent` throws — a handshake cross-check failure, say — which
    // leaves the body unread with no abort ever firing. `releaseLock()` alone detaches this
    // reader without telling the browser the connection is finished, so each such exit
    // stranded one of the ~6 per-origin HTTP/1.1 slots. After a handful of failed
    // reconnects the pool is exhausted and even a plain health check queues forever, which
    // presents as a connection stuck on "Checking process liveness" against a server that
    // is answering in milliseconds. `cancel()` releases the lock itself.
    await reader.cancel().catch(() => undefined)
  }
  if (!input.signal.aborted) {
    throw new LensApiError({ message: 'The SSE connection closed.', code: 'CLIENT_STREAM_CLOSED', retryable: true })
  }
}

export function parseSseFrame(frame: string): RuntimeEvent | null {
  const data: string[] = []
  for (const line of frame.split('\n')) {
    if (line.startsWith(':')) continue
    const separator = line.indexOf(':')
    const field = separator < 0 ? line : line.slice(0, separator)
    let value = separator < 0 ? '' : line.slice(separator + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'data') data.push(value)
  }
  if (data.length === 0) return null
  try {
    const value: unknown = JSON.parse(data.join('\n'))
    if (typeof value !== 'object' || value === null
      || !('kind' in value) || typeof value.kind !== 'string'
      || !('sequence' in value) || typeof value.sequence !== 'number') {
      throw new TypeError('The SSE data is not a RuntimeEvent.')
    }
    return value as RuntimeEvent
  } catch (error) {
    throw new LensApiError({ message: 'The SSE frame contains invalid JSON.', code: 'CLIENT_STREAM_INVALID', cause: error })
  }
}

async function responseError(response: Response): Promise<LensApiError> {
  let value: unknown = null
  try {
    value = await response.json()
  } catch {
    // A proxy or stream failure can return a non-envelope body.
  }
  if (isErrorEnvelope(value)) {
    return new LensApiError({
      message: value.error.message,
      httpStatus: response.status,
      code: value.error.code,
      retryable: value.error.retryable,
      details: value.error.details,
      correlationId: value.correlation_id
    })
  }
  return new LensApiError({
    message: `The SSE request failed with HTTP ${response.status}.`,
    httpStatus: response.status,
    code: 'CLIENT_HTTP_ERROR',
    retryable: response.status >= 500
  })
}
