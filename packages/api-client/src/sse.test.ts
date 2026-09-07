import { describe, expect, it } from 'vitest'
import { LensApiError } from './errors.js'
import { consumeSse, parseSseFrame } from './sse.js'

const event = {
  kind: 'runtime.notice',
  code: 'subscription.ready',
  occurred_at: '2026-08-13T00:00:00Z',
  instance_epoch: 'epoch-1',
  subscription_id: 'subscription-1',
  sequence: 1,
  state_revision: '4',
  metadata_revision: '2'
}

describe('SSE parser', () => {
  it('parses the Server id/event/data frame', () => {
    expect(parseSseFrame(`id: epoch-1:subscription-1:1\nevent: runtime.notice\ndata: ${JSON.stringify(event)}`)).toEqual(event)
  })

  it('joins multiple data lines and ignores comments', () => {
    const multiline = JSON.stringify(event, null, 2).split('\n').map((line) => `data: ${line}`).join('\n')
    expect(parseSseFrame(`: ping\n${multiline}`)).toEqual(event)
  })

  it('rejects malformed RuntimeEvents', () => {
    expect(() => parseSseFrame('data: {"kind":"runtime.notice"}')).toThrow(LensApiError)
  })
})

/**
 * The stream must be cancelled on every exit path, not only on abort. Releasing the reader
 * without cancelling leaves the browser holding one of its ~6 per-origin HTTP/1.1
 * connection slots, so repeated failures exhaust the pool and later requests — including a
 * plain health check — queue forever against a healthy server.
 */
describe('SSE connection release', () => {
  function streamed(frames: readonly string[]): { readonly response: Response; cancelled: () => boolean } {
    let cancelled = false
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const frame of frames) controller.enqueue(new TextEncoder().encode(frame))
        // Deliberately left open: a real SSE stream does not end on its own.
      },
      cancel() { cancelled = true }
    })
    return { response: new Response(body, { status: 200 }), cancelled: () => cancelled }
  }

  const identity = { clientId: 'sha256:x', fingerprint: 'fingerprint-x' } as never
  const frame = `data: ${JSON.stringify({ ...event, sequence: 1 })}\n\n`

  it('cancels the stream when a handler throws', async () => {
    const { response, cancelled } = streamed([frame])
    const original = globalThis.fetch
    globalThis.fetch = (async () => response) as typeof fetch
    try {
      const controller = new AbortController()
      await expect(consumeSse(
        { url: 'http://local/api/v1/events', identity, signal: controller.signal },
        { onEvent: () => { throw new Error('handshake cross-check failed') } }
      )).rejects.toThrow()
      expect(cancelled(), 'stream cancelled after a throwing handler').toBe(true)
    } finally {
      globalThis.fetch = original
    }
  })

  it('cancels the stream when the caller aborts', async () => {
    const { response, cancelled } = streamed([frame])
    const original = globalThis.fetch
    globalThis.fetch = (async () => response) as typeof fetch
    try {
      const controller = new AbortController()
      const consumed = consumeSse(
        { url: 'http://local/api/v1/events', identity, signal: controller.signal },
        { onEvent: () => { controller.abort() } }
      )
      await consumed
      expect(cancelled(), 'stream cancelled after abort').toBe(true)
    } finally {
      globalThis.fetch = original
    }
  })
})
