import { LensApiError, type ApiResponse, type LensApiClient, type RequestInput, type SseHandlers } from '@lens/api-client'
import type { RuntimeEvent, RuntimeSnapshot, WireRecord } from '@lens/contracts-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connectionStore, type ConnectionPhase } from './store.js'
import { SyncController } from './sync-controller.js'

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

function controllerWith(events: (signal: AbortSignal, handlers: SseHandlers) => Promise<void>): SyncController {
  const request = vi.fn((input: RequestInput): Promise<ApiResponse<unknown>> => {
    if (input.route.id === 'H-01') return Promise.resolve(response({ instance_epoch: 'epoch-1' }))
    if (input.route.id === 'H-02') return Promise.resolve(response(readyResponse()))
    if (input.route.id === 'RT-01') return Promise.resolve(response(snapshotResponse()))
    return Promise.reject(new Error(`Unexpected Route ${input.route.id}`))
  })
  const client = { request, events } as unknown as LensApiClient
  return new SyncController(client, { invalidate: () => undefined })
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
