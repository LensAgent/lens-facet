import type { StepOutputSnapshot } from '@lens/contracts-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { settledStreamOutput, StreamBufferStore } from './stream-buffer.js'

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => Number(setTimeout(() => callback(0), 16)))
  vi.stubGlobal('cancelAnimationFrame', (frame: number) => clearTimeout(frame))
})
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals() })

describe('StreamBufferStore', () => {
  it('tracks provider search progress and sources separately from answer text', () => {
    const store = new StreamBufferStore()
    const base = { ...streamEvent('', 1), delta_type: 'tool' as const, provider_executed: true, capability_id: 'native_web_search', provider_call_id: 's' }
    store.append({ ...base, phase: 'start' })
    expect(store.getSnapshot('step-1:attempt-1').web.searches[0]?.status).toBe('running')
    store.append({ ...base, stream_sequence: 2, phase: 'result' })
    store.append({ ...base, stream_sequence: 3, phase: 'source', source_id: 'source-1', url: 'https://example.com', title: 'Fixture' })
    store.append({ ...base, stream_sequence: 4, phase: 'source', source_id: 'source-2', url: 'https://example.com', title: 'Fixture' })
    const value = store.getSnapshot('step-1:attempt-1')
    expect(value.text).toBe('')
    expect(value.web.searches).toHaveLength(1)
    expect(value.web.searches[0]?.status).toBe('completed')
    expect(value.web.sources).toHaveLength(1)
  })
  it('partitions stream text and bounds retained characters', () => {
    const store = new StreamBufferStore(5)
    store.append(streamEvent('abcdef', 1))
    expect(store.getSnapshot('step-1:attempt-1')).toMatchObject({ text: 'bcdef', truncated: true, lastSequence: 1 })
    store.append(streamEvent('gh', 2))
    expect(store.getSnapshot('step-1:attempt-1')).toMatchObject({ text: 'defgh', truncated: true, lastSequence: 2 })
  })

  it('waits for the committed message after a successful attempt becomes terminal', () => {
    const store = new StreamBufferStore()
    store.append(streamEvent('answer', 1))
    const pending = output({ source: 'none', assistant_message_id: null, incomplete: true })
    expect(settledStreamOutput(pending)).toBe(false)
    store.acknowledge(pending)
    expect(store.getSnapshot('step-1:attempt-1').text).toBe('answer')
    store.acknowledge(output())
    expect(store.getSnapshot('step-1:attempt-1').text).toBe('')
  })

  it('retains subscribed output until the UI hands off, without dropping its subscription', async () => {
    const store = new StreamBufferStore()
    const listener = vi.fn()
    const unsubscribe = store.subscribe('step-1:attempt-1', listener)
    store.append(streamEvent('answer', 1))
    await vi.advanceTimersByTimeAsync(16)
    store.acknowledge(output())
    expect(store.getSnapshot('step-1:attempt-1').text).toBe('answer')
    store.release('step-1:attempt-1')
    expect(store.getSnapshot('step-1:attempt-1').text).toBe('')
    expect(listener).toHaveBeenCalledTimes(2)
    store.append(streamEvent('new epoch', 1))
    await vi.advanceTimersByTimeAsync(16)
    expect(listener).toHaveBeenCalledTimes(3)
    unsubscribe()
  })

  it('reclaims a confirmed final attempt when its last viewer leaves', () => {
    const store = new StreamBufferStore()
    const unsubscribe = store.subscribe('step-1:attempt-1', () => undefined)
    store.append(streamEvent('answer', 1))
    store.acknowledge(output())
    unsubscribe()
    expect(store.stepIds()).toEqual([])
  })

  it('reclaims terminal failures and cancellation without waiting for an assistant message', () => {
    for (const outcome of ['failed', 'cancelled', 'interrupted'] as const) {
      const store = new StreamBufferStore()
      store.append(streamEvent('partial', 1))
      store.acknowledge(output({ source: 'none', assistant_message_id: null, incomplete: true, attempt_outcome: outcome }))
      expect(store.stepIds()).toEqual([])
    }
  })

  it('bounds offscreen attempts without evicting a subscribed live attempt', () => {
    const store = new StreamBufferStore(32, 2)
    const unsubscribe = store.subscribe('step-1:attempt-1', () => undefined)
    for (let index = 1; index <= 4; index += 1) {
      store.append({ ...streamEvent(`answer ${index}`, 1), step_id: `step-${index}`, attempt_id: `attempt-${index}` })
    }
    expect(store.getSnapshot('step-1:attempt-1').text).toBe('answer 1')
    expect(store.getSnapshot('step-2:attempt-2').text).toBe('')
    expect(store.stepIds()).toEqual(['step-1', 'step-3', 'step-4'])
    unsubscribe()
    expect(store.stepIds()).toEqual(['step-3', 'step-4'])
  })

  it('does not acknowledge another attempt and clears pending notifications on disconnect', async () => {
    const store = new StreamBufferStore()
    const listener = vi.fn()
    store.subscribe('step-1:attempt-1', listener)
    store.append(streamEvent('answer', 1))
    store.acknowledge(output({ attempt_id: 'other' }))
    expect(store.getSnapshot('step-1:attempt-1').text).toBe('answer')
    store.clear()
    await vi.advanceTimersByTimeAsync(16)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(store.stepIds()).toEqual([])
  })
})

function output(patch: Partial<StepOutputSnapshot> = {}): StepOutputSnapshot {
  return { step_id: 'step-1', attempt_id: 'attempt-1', assistant_message_id: 'message-1', text: 'answer', thinking: '',
    incomplete: false, stream_closed: true, last_persisted_stream_sequence: null, attempt_revision: null,
    step_revision: null, source: 'assistant_message', attempt_state: 'TERMINAL', attempt_outcome: 'success', ...patch }
}

function streamEvent(text: string, streamSequence: number) {
  return {
    kind: 'stream.delta' as const,
    project_id: 'project-1',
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
