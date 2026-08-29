import { beforeEach, describe, expect, it, vi } from 'vitest'
import { StreamBufferStore } from './stream-buffer.js'

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0)
    return 1
  })
})

describe('StreamBufferStore', () => {
  it('partitions stream text and bounds retained characters', () => {
    const store = new StreamBufferStore(5)
    store.append(streamEvent('abcdef', 1))
    expect(store.getSnapshot('step-1:attempt-1')).toMatchObject({ text: 'bcdef', truncated: true, lastSequence: 1 })
    store.append(streamEvent('gh', 2))
    expect(store.getSnapshot('step-1:attempt-1')).toMatchObject({ text: 'defgh', truncated: true, lastSequence: 2 })
  })

  it('evicts the oldest unobserved buffer and preserves subscribed buffers', () => {
    const store = new StreamBufferStore(32_768, 2)
    store.append(streamEvent('first', 1, 'step-1'))
    const unsubscribe = store.subscribe('step-1:attempt-1', () => undefined)
    store.append(streamEvent('second', 1, 'step-2'))
    store.append(streamEvent('third', 1, 'step-3'))

    expect(store.getSnapshot('step-1:attempt-1').text).toBe('first')
    expect(store.getSnapshot('step-2:attempt-1').text).toBe('')
    expect(store.getSnapshot('step-3:attempt-1').text).toBe('third')

    unsubscribe()
    store.append(streamEvent('fourth', 1, 'step-4'))
    expect(store.getSnapshot('step-1:attempt-1').text).toBe('')
    expect(store.getSnapshot('step-4:attempt-1').text).toBe('fourth')
  })
})

function streamEvent(text: string, streamSequence: number, stepId = 'step-1') {
  return {
    kind: 'stream.delta' as const,
    project_id: 'project-1',
    task_id: 'task-1',
    session_id: 'session-1',
    agent_id: 'agent-1',
    run_id: 'run-1',
    step_id: stepId,
    attempt_id: 'attempt-1',
    stream_sequence: streamSequence,
    delta_type: 'text' as const,
    text,
    occurred_at: '2026-08-13T00:00:00Z',
    instance_epoch: 'epoch-1',
    subscription_id: 'subscription-1',
    sequence: streamSequence,
    state_revision: '1',
    metadata_revision: '1'
  }
}
