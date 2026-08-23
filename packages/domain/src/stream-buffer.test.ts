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
})

function streamEvent(text: string, streamSequence: number) {
  return {
    kind: 'stream.delta' as const,
    workspace_id: 'workspace-1',
    task_id: 'task-1',
    session_id: 'session-1',
    agent_id: 'agent-1',
    run_id: 'run-1',
    step_id: 'step-1',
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
