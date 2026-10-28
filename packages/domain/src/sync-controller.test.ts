import { LensApiError, type ApiResponse, type LensApiClient, type RequestInput, type SseHandlers } from '@lens/api-client'
import type { ChangedEntityRef, RuntimeEvent, RuntimeSnapshot, StepOutputSnapshot, WireRecord } from '@lens/contracts-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connectionStore, type ConnectionPhase } from './store.js'
import { SyncController } from './sync-controller.js'
import { StreamBufferStore } from './stream-buffer.js'

beforeEach(() => {
  vi.useFakeTimers()
  connectionStore.setState({
    phase: 'disconnected',
    detail: 'Not connected',
    reconnectAttempt: 0,
    nextRetryAt: null,
    instanceEpoch: null,
    subscriptionId: null,
    sequence: null,
    stateRevision: null,
    metadataRevision: null,
    configDigest: null,
    pairDigest: null,
    runtimeContractDigest: null,
    snapshot: null,
    lastError: null,
    events: [],
    attention: [],
    requestLogs: []
  })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('SyncController PairGate retries', () => {
  it.each([
    ['CLIENT_UNVERIFIED', 'automatically approves eligible local requests'],
    ['CLIENT_CREDENTIAL_INVALID', 'Restore this device'],
    ['STRONG_TRUST_REQUIRED', 'adjust its permissions']
  ])('preserves the actionable reason for %s', async (code, instruction) => {
    const controller = controllerWith(async () => {
      throw new LensApiError({ code, message: 'Access denied.' })
    })
    controller.start()
    await flushMicrotasks()
    expect(connectionStore.getState().phase).toBe('pair-gate')
    expect(connectionStore.getState().lastError?.code).toBe(code)
    expect(connectionStore.getState().detail).toContain(instruction)
    controller.stop()
    await flushMicrotasks()
  })

  it('keeps PairGate visible until an authenticated subscription is ready', async () => {
    const approvedSubscription = deferred<SseHandlers>()
    let eventCalls = 0
    const events = vi.fn(async (signal: AbortSignal, handlers: SseHandlers): Promise<void> => {
      eventCalls += 1
      if (eventCalls === 1) throw unverifiedError()
      approvedSubscription.resolve(handlers)
      await untilAborted(signal)
    })
    const controller = controllerWith(events)
    const phases = recordPhases()

    controller.start()
    await flushMicrotasks()
    expect(connectionStore.getState().phase).toBe('pair-gate')
    expect(phases.values).toEqual(['health', 'ready', 'subscribing', 'pair-gate'])

    await vi.advanceTimersByTimeAsync(500)
    const handlers = await approvedSubscription.promise
    expect(connectionStore.getState().phase).toBe('pair-gate')
    expect(phases.values).toEqual(['health', 'ready', 'subscribing', 'pair-gate'])

    handlers.onOpen?.()
    await handlers.onEvent(subscriptionReadyEvent())
    await flushMicrotasks()
    expect(connectionStore.getState().phase).toBe('synced')
    expect(connectionStore.getState().lastError).toBeNull()
    expect(phases.values).toEqual(['health', 'ready', 'subscribing', 'pair-gate', 'snapshot', 'synced'])

    phases.stop()
    controller.stop()
    await flushMicrotasks()
  })

  it('does not publish connection phases when Retry is used from PairGate', async () => {
    const retrySubscription = deferred<void>()
    let eventCalls = 0
    const events = vi.fn(async (signal: AbortSignal): Promise<void> => {
      eventCalls += 1
      if (eventCalls === 1) throw unverifiedError()
      retrySubscription.resolve()
      await untilAborted(signal)
    })
    const controller = controllerWith(events)

    controller.start()
    await flushMicrotasks()
    expect(connectionStore.getState().phase).toBe('pair-gate')
    expect(connectionStore.getState().reconnectAttempt).toBe(1)

    const phases = recordPhases()
    controller.reconnect()
    await retrySubscription.promise
    expect(connectionStore.getState().phase).toBe('pair-gate')
    expect(connectionStore.getState().reconnectAttempt).toBe(0)
    expect(phases.values).toEqual([])

    phases.stop()
    controller.stop()
    await flushMicrotasks()
  })

  it('leaves PairGate when an approval probe fails for another reason', async () => {
    let eventCalls = 0
    const events = vi.fn(async (): Promise<void> => {
      eventCalls += 1
      if (eventCalls === 1) throw unverifiedError()
      throw new LensApiError({
        code: 'CLIENT_TRANSPORT_ERROR',
        message: 'The server is unavailable.',
        retryable: true
      })
    })
    const controller = controllerWith(events)

    controller.start()
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(500)
    expect(connectionStore.getState().phase).toBe('resyncing')

    controller.stop()
  })
})

describe('SyncController precise ownership invalidation', () => {
  it('survives a change entry that omits fields, and refreshes the owning Agent Context', async () => {
    // A single unusable entry used to throw inside the handler. The controller cannot resynchronize
    // through a throw, so the whole workbench sat at "waiting for a synchronized connection" until
    // the tab was reloaded -- one malformed entry disabled live updates entirely.
    const invalidated: string[] = []
    const subscription = deferred<SseHandlers>()
    const events = vi.fn(async (signal: AbortSignal, handlers: SseHandlers): Promise<void> => {
      subscription.resolve(handlers)
      await untilAborted(signal)
    })
    const controller = controllerWith(events, (routes) => invalidated.push(...routes))

    controller.start()
    await flushMicrotasks()
    const handlers = await subscription.promise
    handlers.onOpen?.()
    await handlers.onEvent(subscriptionReadyEvent())
    await flushMicrotasks()

    const partial = { entity_type: 'task', entity_id: 'task_1' } as unknown as ChangedEntityRef
    await handlers.onEvent(entityChangedEvent(2, [partial]))
    await vi.advanceTimersByTimeAsync(20)
    expect(connectionStore.getState().phase, 'stream survives an unusable entry').toBe('synced')

    // Identifiers are `<entity>_<uuid>`, so an owner is recognised by that prefix. The previous
    // `agent:` test never matched a real id, so an owner never refreshed its Context.
    invalidated.length = 0
    const owned = {
      entity_type: 'message',
      entity_id: 'message_1',
      owner_id: 'agent_1',
      read_route: '/api/v1/messages/message_1',
      revision: 1,
      change: 'updated'
    } as ChangedEntityRef
    await handlers.onEvent(entityChangedEvent(3, [owned]))
    await vi.advanceTimersByTimeAsync(20)
    expect(invalidated).toContain('/api/v1/messages/message_1')
    expect(invalidated).toContain('/api/v1/agents/agent_1/context')

    controller.stop()
  })

  it('derives Session snapshot, Run detail/timeline and Step output reads from ownership fields', async () => {
    const invalidated: string[] = []
    const subscription = deferred<SseHandlers>()
    const events = vi.fn(async (signal: AbortSignal, handlers: SseHandlers): Promise<void> => {
      subscription.resolve(handlers)
      await untilAborted(signal)
    })
    const controller = controllerWith(events, (routes) => invalidated.push(...routes))

    controller.start()
    await flushMicrotasks()
    const handlers = await subscription.promise
    handlers.onOpen?.()
    await handlers.onEvent(subscriptionReadyEvent())
    await flushMicrotasks()
    expect(connectionStore.getState().phase).toBe('synced')

    // Run change: store publishes read_route /api/v1/agents/:agent_id/runs with
    // entity_id = Run id and session_id/agent_id ownership (lens-core@9bcbbfc).
    await handlers.onEvent(entityChangedEvent(2, [runChange()]))
    await vi.advanceTimersByTimeAsync(20)
    expect(invalidated).toContain('/api/v1/agents/agent:1/runs')
    expect(invalidated).not.toContain('/api/v1/agents/agent:1/context')
    expect(invalidated).toContain('/api/v1/runs/run:1')
    expect(invalidated).toContain('/api/v1/runs/run:1/timeline')
    expect(invalidated).toContain('/api/v1/sessions/session:1/snapshot')
    // `SessionSummary.status` and `active_run_count` are derived from Runs, and `TaskSummary` counts
    // them too, so a Run reaching a new state has to refresh the reads that compute from it. Only the
    // Run's own Routes were refreshed, so a Session that had just succeeded went on showing whatever
    // its badge last said until an unrelated refetch happened to correct it.
    expect(invalidated, 'the Session read the header badge uses').toContain('/api/v1/sessions/session:1')
    expect(invalidated, 'the Session list the rail uses').toContain('/api/v1/tasks/task:1/sessions')
    expect(invalidated, 'the Task read the Task page uses').toContain('/api/v1/tasks/task:1')

    // Step change: read_route /api/v1/runs/:run_id/steps with entity_id = Step id,
    // owner_id = Run id. Must invalidate the Step output and the owning Run reads.
    invalidated.length = 0
    await handlers.onEvent(entityChangedEvent(3, [stepChange()]))
    await vi.advanceTimersByTimeAsync(20)
    expect(invalidated).toContain('/api/v1/runs/run:1/steps')
    expect(invalidated).toContain('/api/v1/steps/step:1/output')
    expect(invalidated).toContain('/api/v1/runs/run:1')
    expect(invalidated).toContain('/api/v1/runs/run:1/timeline')
    expect(invalidated).toContain('/api/v1/sessions/session:1/snapshot')
    expect(invalidated).not.toContain('/api/v1/agents/agent:1/context')

    // Call change: no run/step derivation, but the Session snapshot still follows.
    invalidated.length = 0
    await handlers.onEvent(entityChangedEvent(4, [callChange()]))
    await vi.advanceTimersByTimeAsync(20)
    expect(invalidated).toContain('/api/v1/calls/call:1')
    expect(invalidated).not.toContain('/api/v1/agents/agent:1/context')
    expect(invalidated).toContain('/api/v1/sessions/session:1/snapshot')
    expect(invalidated).not.toContain('/api/v1/runs/run:1/timeline')

    // attention.required is diagnostics only — it must never drive invalidation.
    invalidated.length = 0
    await handlers.onEvent({
      kind: 'attention.required',
      code: 'call.waiting',
      entity_type: 'call',
      entity_id: 'call:1',
      session_id: 'session:1',
      agent_id: 'agent:1',
      run_id: 'run:1',
      occurred_at: '2026-08-24T00:00:00.000Z',
      instance_epoch: 'epoch-1',
      subscription_id: 'subscription-1',
      sequence: 5,
      state_revision: '5',
      metadata_revision: '1'
    })
    await vi.advanceTimersByTimeAsync(20)
    expect(invalidated).toEqual([])
    expect(connectionStore.getState().attention).toHaveLength(1)

    controller.stop()
    await flushMicrotasks()
  })
})

describe('SyncController stream retirement', () => {
  it('keeps the success-to-message commit gap and retires offscreen output after the message arrives', async () => {
    let current = finalOutput({ assistant_message_id: null, source: 'none', incomplete: true })
    const readOutput = vi.fn(async () => current)
    const { controller, handlers, streams } = await streamingController(readOutput)
    await handlers.onEvent(streamDeltaEvent(2))
    await handlers.onEvent(entityChangedEvent(3, [attemptChange()]))
    await vi.advanceTimersByTimeAsync(20)
    expect(streams.getSnapshot('step-1:attempt-1').text).toBe('partial')
    current = finalOutput()
    await handlers.onEvent(entityChangedEvent(4, [{ ...attemptChange(), entity_type: 'message', entity_id: 'message-1' }]))
    await vi.advanceTimersByTimeAsync(20)
    expect(readOutput).toHaveBeenCalledTimes(2)
    expect(streams.stepIds()).toEqual([])
    controller.stop()
  })

  it('retains output on read failure and retries on a later heartbeat', async () => {
    const readOutput = vi.fn<() => Promise<StepOutputSnapshot>>()
      .mockRejectedValueOnce(new Error('temporary read failure'))
      .mockResolvedValue(finalOutput({ assistant_message_id: null, source: 'none', attempt_outcome: 'cancelled', incomplete: true }))
    const { controller, handlers, streams } = await streamingController(readOutput)
    await handlers.onEvent(streamDeltaEvent(2))
    await handlers.onEvent(entityChangedEvent(3, [attemptChange()]))
    await vi.advanceTimersByTimeAsync(20)
    expect(streams.getSnapshot('step-1:attempt-1').text).toBe('partial')
    expect(connectionStore.getState().phase).toBe('synced')
    await handlers.onEvent({ ...subscriptionReadyEvent(), code: 'heartbeat', sequence: 4, state_revision: '4' } as RuntimeEvent)
    await vi.advanceTimersByTimeAsync(20)
    expect(readOutput).toHaveBeenCalledTimes(2)
    expect(streams.stepIds()).toEqual([])
    controller.stop()
  })

  it('coalesces reads but preserves a change received during an in-flight snapshot', async () => {
    const pending = deferred<StepOutputSnapshot>()
    const readOutput = vi.fn<() => Promise<StepOutputSnapshot>>()
      .mockReturnValueOnce(pending.promise).mockResolvedValue(finalOutput())
    const { controller, handlers, streams } = await streamingController(readOutput)
    await handlers.onEvent(streamDeltaEvent(2))
    await handlers.onEvent(entityChangedEvent(3, [attemptChange()]))
    await vi.advanceTimersByTimeAsync(20)
    await handlers.onEvent(entityChangedEvent(4, [attemptChange()]))
    await vi.advanceTimersByTimeAsync(20)
    expect(readOutput).toHaveBeenCalledTimes(1)
    pending.resolve(finalOutput({ assistant_message_id: null, source: 'none', incomplete: true }))
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(20)
    expect(readOutput).toHaveBeenCalledTimes(2)
    expect(streams.stepIds()).toEqual([])
    controller.stop()
  })

  it('clears on disconnect and ignores late responses from the previous connection', async () => {
    const pending = deferred<StepOutputSnapshot>()
    const { controller, handlers, streams } = await streamingController(() => pending.promise)
    await handlers.onEvent(streamDeltaEvent(2))
    await handlers.onEvent(entityChangedEvent(3, [attemptChange()]))
    await vi.advanceTimersByTimeAsync(20)
    controller.stop()
    expect(streams.stepIds()).toEqual([])
    streams.append({ ...streamDeltaEvent(2), text: 'new connection' })
    pending.resolve(finalOutput())
    await flushMicrotasks()
    expect(streams.getSnapshot('step-1:attempt-1').text).toBe('new connection')
    streams.clear()
  })
})

async function streamingController(output: () => Promise<StepOutputSnapshot>) {
  const streams = new StreamBufferStore()
  const subscription = deferred<SseHandlers>()
  const controller = controllerWith(async (signal, handlers) => {
    subscription.resolve(handlers)
    await untilAborted(signal)
  }, () => undefined, { streams, output })
  controller.start()
  await flushMicrotasks()
  const handlers = await subscription.promise
  await handlers.onEvent(subscriptionReadyEvent())
  return { controller, handlers, streams }
}

function finalOutput(patch: Partial<StepOutputSnapshot> = {}): StepOutputSnapshot {
  return { step_id: 'step-1', attempt_id: 'attempt-1', assistant_message_id: 'message-1', text: 'answer', thinking: '',
    incomplete: false, stream_closed: true, last_persisted_stream_sequence: null, attempt_revision: null,
    step_revision: null, source: 'assistant_message', attempt_state: 'TERMINAL', attempt_outcome: 'success', ...patch }
}

function streamDeltaEvent(sequence: number): Extract<RuntimeEvent, { readonly kind: 'stream.delta' }> {
  return { kind: 'stream.delta', project_id: 'project-1', task_id: 'task-1', session_id: 'session-1', agent_id: 'agent-1',
    run_id: 'run-1', step_id: 'step-1', attempt_id: 'attempt-1', stream_sequence: 1, delta_type: 'text', text: 'partial',
    sequence, state_revision: String(sequence), metadata_revision: '1', instance_epoch: 'epoch-1',
    subscription_id: 'subscription-1', occurred_at: '2026-08-24T00:00:00.000Z' }
}

function attemptChange(): ChangedEntityRef {
  return { entity_type: 'model_attempt', entity_id: 'attempt-1', owner_id: 'agent-1',
    read_route: '/api/v1/model-attempts/attempt-1', revision: null, change: 'updated' }
}

function controllerWith(
  events: (signal: AbortSignal, handlers: SseHandlers) => Promise<void>,
  invalidate: (readRoutes: readonly string[]) => void = () => undefined,
  streamOptions?: { readonly streams: StreamBufferStore; readonly output: () => Promise<StepOutputSnapshot> }
): SyncController {
  const request = vi.fn((input: RequestInput): Promise<ApiResponse<unknown>> => {
    if (input.route.id === 'H-01') return Promise.resolve(response({ instance_epoch: 'epoch-1' }))
    if (input.route.id === 'H-02') return Promise.resolve(response(readyResponse()))
    if (input.route.id === 'RT-01') return Promise.resolve(response(snapshotResponse()))
    if (input.route.id === 'CORE-04' && streamOptions !== undefined) return streamOptions.output().then(response)
    return Promise.reject(new Error(`Unexpected Route ${input.route.id}`))
  })
  const client = { request, events, ensurePaired: async () => ({ status: 'active' }) } as unknown as LensApiClient
  return new SyncController(client, { invalidate, ...(streamOptions === undefined ? {} : { streams: streamOptions.streams }) })
}

function recordPhases(): { readonly values: ConnectionPhase[]; readonly stop: () => void } {
  const values: ConnectionPhase[] = []
  const stop = connectionStore.subscribe((state, previous) => {
    if (state.phase !== previous.phase) values.push(state.phase)
  })
  return { values, stop }
}

function unverifiedError(): LensApiError {
  return new LensApiError({
    code: 'CLIENT_UNVERIFIED',
    httpStatus: 403,
    message: 'This client is not verified.',
    retryable: true
  })
}

function readyResponse(): WireRecord {
  return {
    state_revision: '1',
    metadata_revision: '1',
    config_digest: 'config-1',
    pair_digest: 'pair-1',
    runtime_contract_digest: 'contract-1'
  }
}

function snapshotResponse(): RuntimeSnapshot {
  return {
    instance_epoch: 'epoch-1',
    state_revision: '1',
    metadata_revision: '1',
    config_digest: 'config-1',
    pair_digest: 'pair-1',
    runtime_contract_digest: 'contract-1',
    generated_at: '2026-08-24T00:00:00.000Z'
  }
}

function subscriptionReadyEvent(): RuntimeEvent {
  return {
    kind: 'runtime.notice',
    code: 'subscription.ready',
    config_digest: 'config-1',
    pair_digest: 'pair-1',
    runtime_contract_digest: 'contract-1',
    occurred_at: '2026-08-24T00:00:00.000Z',
    instance_epoch: 'epoch-1',
    subscription_id: 'subscription-1',
    sequence: 1,
    state_revision: '1',
    metadata_revision: '1'
  }
}

function response<T>(data: T): ApiResponse<T> {
  return {
    data,
    correlationId: null,
    status: 200,
    durationMs: 1,
    headers: {}
  }
}

function deferred<T>(): {
  readonly promise: Promise<T>
  readonly resolve: (value: T) => void
} {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve
  })
  return { promise, resolve }
}

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 12; index += 1) await Promise.resolve()
}

async function untilAborted(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return
  await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }))
}

/**
 * Sequenced events must follow the sync protocol: `subscription.ready` above is
 * sequence 1/state_revision '1', so these continue from 2/'2' with +1 steps.
 * The change payloads mirror the verified lens-core@9bcbbfc ownership contract:
 * A Run is owned by its Agent Session, a Step by its Run, and a Call by its
 * Step. Each ref also carries the aggregate Session and Agent ownership ids.
 */
function entityChangedEvent(sequence: number, changes: readonly ChangedEntityRef[]): RuntimeEvent {
  return {
    kind: 'entity.changed',
    state_revision: String(sequence),
    changes,
    occurred_at: '2026-08-24T00:00:00.000Z',
    instance_epoch: 'epoch-1',
    subscription_id: 'subscription-1',
    sequence,
    metadata_revision: '1'
  }
}

function runChange(): ChangedEntityRef {
  return {
    entity_type: 'run',
    entity_id: 'run:1',
    owner_id: 'agent-session:1',
    read_route: '/api/v1/agents/agent:1/runs',
    revision: 2,
    change: 'updated',
    project_id: 'project:1',
    task_id: 'task:1',
    session_id: 'session:1',
    agent_id: 'agent:1'
  }
}

function stepChange(): ChangedEntityRef {
  return {
    entity_type: 'step',
    entity_id: 'step:1',
    owner_id: 'run:1',
    read_route: '/api/v1/runs/run:1/steps',
    revision: 1,
    change: 'created',
    session_id: 'session:1',
    agent_id: 'agent:1'
  }
}

function callChange(): ChangedEntityRef {
  return {
    entity_type: 'call',
    entity_id: 'call:1',
    owner_id: 'step:1',
    read_route: '/api/v1/calls/call:1',
    revision: 4,
    change: 'updated',
    session_id: 'session:1',
    agent_id: 'agent:1'
  }
}
