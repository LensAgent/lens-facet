import { describe, expect, it } from 'vitest'
import { LensApiError } from './errors.js'
import { parseSseFrame } from './sse.js'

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
