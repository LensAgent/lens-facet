import { LensApiError, pairingGuidance, ROUTE_BY_ID, type LensApiClient } from '@lens/api-client'
import type { ChangedEntityRef, RuntimeEvent, RuntimeSnapshot, StepOutputSnapshot, WireRecord } from '@lens/contracts-types'
import type { StoreApi } from 'zustand/vanilla'
import { connectionStore, type ConnectionState } from './store.js'
import { streamBufferStore, type StreamBufferStore } from './stream-buffer.js'

export interface SyncControllerOptions {
  readonly store?: StoreApi<ConnectionState>
  readonly streams?: StreamBufferStore
  readonly invalidate: (readRoutes: readonly string[]) => void
  readonly baseDelayMs?: number
  readonly maximumDelayMs?: number
}

export class SyncController {
  readonly #client: LensApiClient
  readonly #store: StoreApi<ConnectionState>
  readonly #streams: StreamBufferStore
  readonly #invalidate: (readRoutes: readonly string[]) => void
  readonly #baseDelayMs: number
  readonly #maximumDelayMs: number
  #controller: AbortController | null = null
  #running = false
  #manualStop = false
  #generation = 0
  #lastSequence: number | null = null
  #lastEventStateRevision: string | null = null
  #instanceEpoch: string | null = null
  #digests: { config: string; pair: string; contract: string } | null = null
  #pendingRoutes = new Set<string>()
  #pendingStreamSteps = new Set<string>()
  #refreshingStreamSteps = new Map<string, AbortSignal>()
  #invalidationFrame: number | null = null

  constructor(client: LensApiClient, options: SyncControllerOptions) {
    this.#client = client
    this.#store = options.store ?? connectionStore
    this.#streams = options.streams ?? streamBufferStore
    this.#invalidate = options.invalidate
    this.#baseDelayMs = options.baseDelayMs ?? 500
    this.#maximumDelayMs = options.maximumDelayMs ?? 30_000
  }

  start(): void {
    if (this.#running) return
    this.#manualStop = false
    this.#running = true
    const generation = ++this.#generation
    void this.#loop(generation)
  }

  stop(): void {
    this.#halt(true)
  }

  reconnect(): void {
    this.#halt(false)
    this.#manualStop = false
    this.start()
  }

  #halt(publishDisconnected: boolean): void {
    const preservePairGate = this.#store.getState().phase === 'pair-gate'
    this.#manualStop = true
    this.#generation += 1
    this.#controller?.abort()
    this.#controller = null
    this.#running = false
    this.#pendingRoutes.clear()
    this.#pendingStreamSteps.clear()
    this.#refreshingStreamSteps.clear()
    this.#streams.clear()
    if (this.#invalidationFrame !== null) {
      cancelFrame(this.#invalidationFrame)
      this.#invalidationFrame = null
    }
    if (publishDisconnected) {
      this.#store.getState().setConnection({
        phase: 'disconnected',
        detail: 'Disconnected by user',
        reconnectAttempt: 0,
        nextRetryAt: null
      })
    } else if (preservePairGate) {
      this.#store.getState().setConnection({ reconnectAttempt: 0, nextRetryAt: null })
    } else {
      this.#store.getState().setConnection({
        phase: 'resyncing',
        detail: 'Switching Project and reconnecting',
        reconnectAttempt: 0,
        nextRetryAt: null,
        instanceEpoch: null,
        subscriptionId: null,
        sequence: null,
        stateRevision: null,
        metadataRevision: null,
        snapshot: null,
        lastError: null
      })
    }
  }

  async #loop(generation: number): Promise<void> {
    let attempt = 0
    while (!this.#manualStop && generation === this.#generation) {
      const controller = new AbortController()
      this.#controller = controller
      try {
        await this.#handshake(controller.signal, generation)
        attempt = 0
      } catch (error) {
        if (this.#manualStop || generation !== this.#generation) break
        const apiError = error instanceof LensApiError
          ? error
          : new LensApiError({ message: error instanceof Error ? error.message : 'Synchronization failed.' })
        const guidance = pairingGuidance(apiError.code)
        if (guidance !== null) {
          this.#store.getState().setConnection({
            phase: 'pair-gate',
            detail: guidance.detail,
            lastError: errorSnapshot(apiError)
          })
        } else {
          this.#store.getState().setConnection({
            phase: 'resyncing',
            detail: apiError.message,
            lastError: errorSnapshot(apiError)
          })
        }
        attempt += 1
        const delay = Math.min(this.#maximumDelayMs, this.#baseDelayMs * 2 ** Math.min(attempt - 1, 8))
        const nextRetryAt = new Date(Date.now() + delay).toISOString()
        this.#store.getState().setConnection({ reconnectAttempt: attempt, nextRetryAt })
        await abortableDelay(delay, controller.signal)
      }
    }
    if (generation === this.#generation) this.#running = false
  }

  async #handshake(signal: AbortSignal, generation: number): Promise<void> {
    const preservePairGate = this.#store.getState().phase === 'pair-gate'
    this.#lastSequence = null
    this.#lastEventStateRevision = null
    this.#instanceEpoch = null
    this.#digests = null
    this.#pendingStreamSteps.clear()
    this.#refreshingStreamSteps.clear()
    this.#streams.clear()
    if (!preservePairGate) {
      this.#store.getState().setConnection({
        phase: 'health',
        detail: 'Checking process liveness',
        nextRetryAt: null,
        lastError: null
      })
    }
    const live = await this.#client.request<WireRecord>({ route: requiredRoute('H-01'), signal })
    if (!this.#isCurrent(generation, signal)) return
    const liveEpoch = stringField(live.data, 'instance_epoch')
    await this.#client.ensurePaired(signal)
    if (!this.#isCurrent(generation, signal)) return
    if (!preservePairGate) {
      this.#store.getState().setConnection({
        phase: 'ready',
        detail: 'Checking runtime readiness',
        instanceEpoch: liveEpoch,
        nextRetryAt: null,
        lastError: null
      })
    }
    const ready = await this.#client.request<WireRecord>({ route: requiredRoute('H-02'), signal })
    if (!this.#isCurrent(generation, signal)) return
    const readyDigests = digestsFrom(ready.data)
    if (!preservePairGate) {
      this.#store.getState().setConnection({
        phase: 'subscribing',
        detail: 'Opening event subscription',
        stateRevision: stringField(ready.data, 'state_revision'),
        metadataRevision: stringField(ready.data, 'metadata_revision'),
        configDigest: readyDigests.config,
        pairDigest: readyDigests.pair,
        runtimeContractDigest: readyDigests.contract
      })
    }
    await this.#client.events(signal, {
      onOpen: () => {
        if (!this.#isCurrent(generation, signal)) return
        if (!preservePairGate) this.#store.getState().setConnection({ detail: 'Waiting for subscription.ready' })
      },
      onEvent: async (event) => this.#onEvent(event, liveEpoch, readyDigests, signal, generation)
    })
  }

  async #onEvent(
    event: RuntimeEvent,
    liveEpoch: string,
    readyDigests: { readonly config: string; readonly pair: string; readonly contract: string },
    signal: AbortSignal,
    generation: number
  ): Promise<void> {
    if (!this.#isCurrent(generation, signal)) return
    if (this.#lastSequence !== null && event.sequence !== this.#lastSequence + 1) {
      throw resyncError('SSE sequence gap detected.', { expected: this.#lastSequence + 1, received: event.sequence })
    }
    if (event.instance_epoch !== liveEpoch || (this.#instanceEpoch !== null && event.instance_epoch !== this.#instanceEpoch)) {
      throw resyncError('The Lens instance epoch changed.', { live_epoch: liveEpoch, event_epoch: event.instance_epoch })
    }
    if (this.#lastEventStateRevision !== null) {
      const revisionStep = decimalStep(event.state_revision, this.#lastEventStateRevision)
      if (revisionStep < 0) {
        throw resyncError('The SSE state revision moved backwards.', {
          previous: this.#lastEventStateRevision,
          received: event.state_revision
        })
      }
      if (revisionStep > 1) {
        throw resyncError('The SSE state revision skipped committed state.', {
          previous: this.#lastEventStateRevision,
          received: event.state_revision
        })
      }
    }
    this.#lastSequence = event.sequence
    this.#lastEventStateRevision = event.state_revision
    this.#instanceEpoch = event.instance_epoch
    this.#store.getState().recordEvent(event)

    if (event.kind === 'runtime.notice' && event.code === 'subscription.ready') {
      const eventDigests = digestsFrom(event)
      if (!sameDigests(readyDigests, eventDigests)) {
        throw resyncError('Runtime digests changed during the handshake.', {})
      }
      this.#digests = eventDigests
      this.#store.getState().setConnection({
        phase: 'snapshot',
        detail: 'Subscription ready; reading committed Snapshot',
        subscriptionId: event.subscription_id,
        sequence: event.sequence,
        instanceEpoch: event.instance_epoch
      })
      const response = await this.#client.request<RuntimeSnapshot>({ route: requiredRoute('RT-01'), signal })
      if (!this.#isCurrent(generation, signal)) return
      this.#acceptSnapshot(response.data, event)
      return
    }

    if (this.#store.getState().phase !== 'synced') {
      throw resyncError('An event arrived before subscription.ready completed.', { kind: event.kind })
    }
    if (event.kind === 'runtime.notice') this.#checkNotice(event)
    if (event.kind === 'runtime.notice' && event.code === 'heartbeat') {
      for (const stepId of this.#streams.stepIds()) this.#pendingStreamSteps.add(stepId)
      this.#scheduleInvalidation()
    }
    if (event.kind === 'stream.delta') this.#streams.append(event)
    if (event.kind === 'entity.changed') {
      // A change entry describes what to re-read. Anything missing from one entry costs that
      // entry's refresh and nothing more: a single malformed entry must not take down the stream,
      // because the controller cannot resynchronize without it and the whole workbench then sits at
      // "waiting for a synchronized connection" until the tab is reloaded.
      for (const change of event.changes) {
        if (typeof change.read_route === 'string') this.#pendingRoutes.add(normalizeReadRoute(change.read_route))
        const ownerContextRoute = agentContextRouteFromOwner(change.owner_id)
        if (ownerContextRoute !== null) this.#pendingRoutes.add(ownerContextRoute)
        for (const route of ownershipReadRoutes(change)) this.#pendingRoutes.add(route)
      }
      for (const stepId of this.#streams.stepIds(event.changes)) this.#pendingStreamSteps.add(stepId)
      this.#scheduleInvalidation()
    }
    const currentState = this.#store.getState().stateRevision
    const currentMetadata = this.#store.getState().metadataRevision
    this.#store.getState().setConnection({
      sequence: event.sequence,
      stateRevision: currentState === null || compareDecimal(event.state_revision, currentState) > 0
        ? event.state_revision
        : currentState,
      metadataRevision: currentMetadata === null || compareDecimal(event.metadata_revision, currentMetadata) > 0
        ? event.metadata_revision
        : currentMetadata,
      detail: event.kind === 'runtime.notice' && event.code === 'heartbeat' ? 'Synchronized; heartbeat received' : 'Synchronized'
    })
  }

  #acceptSnapshot(snapshot: RuntimeSnapshot, readyEvent: RuntimeEvent): void {
    if (snapshot.instance_epoch !== readyEvent.instance_epoch) {
      throw resyncError('Snapshot and SSE instance epochs differ.', {})
    }
    const snapshotDigests = digestsFrom(snapshot)
    if (this.#digests === null || !sameDigests(this.#digests, snapshotDigests)) {
      throw resyncError('Snapshot and SSE runtime digests differ.', {})
    }
    if (compareDecimal(snapshot.state_revision, readyEvent.state_revision) < 0) {
      throw resyncError('Snapshot state revision precedes subscription.ready.', {})
    }
    this.#store.getState().setConnection({
      phase: 'synced',
      detail: 'Synchronized',
      reconnectAttempt: 0,
      nextRetryAt: null,
      snapshot,
      stateRevision: snapshot.state_revision,
      metadataRevision: snapshot.metadata_revision,
      configDigest: snapshot.config_digest,
      pairDigest: snapshot.pair_digest,
      runtimeContractDigest: snapshot.runtime_contract_digest,
      lastError: null
    })
  }

  #checkNotice(event: Extract<RuntimeEvent, { readonly kind: 'runtime.notice' }>): void {
    if (event.code === 'snapshot_required') throw resyncError('The Server requested a full Snapshot resynchronization.', {})
    if (this.#digests !== null) {
      const changed = (event.config_digest !== undefined && event.config_digest !== this.#digests.config)
        || (event.pair_digest !== undefined && event.pair_digest !== this.#digests.pair)
        || (event.runtime_contract_digest !== undefined && event.runtime_contract_digest !== this.#digests.contract)
      if (changed) throw resyncError('A runtime contract digest changed.', { code: event.code })
    }
  }

  #scheduleInvalidation(): void {
    if (this.#invalidationFrame !== null) return
    this.#invalidationFrame = scheduleFrame(() => {
      this.#invalidationFrame = null
      const routes = [...this.#pendingRoutes]
      this.#pendingRoutes.clear()
      if (routes.length > 0) this.#invalidate(routes)
      const signal = this.#controller?.signal
      const generation = this.#generation
      if (signal === undefined || !this.#isCurrent(generation, signal)) return
      for (const stepId of this.#pendingStreamSteps) {
        if (this.#refreshingStreamSteps.has(stepId)) continue
        this.#pendingStreamSteps.delete(stepId)
        this.#refreshingStreamSteps.set(stepId, signal)
        void this.#client.request<StepOutputSnapshot>({ route: requiredRoute('CORE-04'), path: { step_id: stepId }, signal })
          .then((response) => {
            if (this.#isCurrent(generation, signal) && response.data.step_id === stepId) this.#streams.acknowledge(response.data)
          })
          // Keep the stream until the next ownership event/heartbeat confirms persisted output.
          .catch(() => undefined)
          .finally(() => {
            if (this.#refreshingStreamSteps.get(stepId) !== signal) return
            this.#refreshingStreamSteps.delete(stepId)
            if (this.#isCurrent(generation, signal) && this.#pendingStreamSteps.has(stepId)) this.#scheduleInvalidation()
          })
      }
    })
  }

  #isCurrent(generation: number, signal: AbortSignal): boolean {
    return !signal.aborted && !this.#manualStop && generation === this.#generation && this.#controller?.signal === signal
  }
}

function requiredRoute(id: string) {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing Route Catalog entry: ${id}`)
  return route
}

function stringField(value: object, key: string): string {
  const field = (value as Readonly<Record<string, unknown>>)[key]
  if (typeof field !== 'string') throw new LensApiError({ message: `Response field ${key} is missing.`, code: 'CLIENT_RESPONSE_INVALID' })
  return field
}

function digestsFrom(value: object): { config: string; pair: string; contract: string } {
  return {
    config: stringField(value, 'config_digest'),
    pair: stringField(value, 'pair_digest'),
    contract: stringField(value, 'runtime_contract_digest')
  }
}

function sameDigests(
  left: { readonly config: string; readonly pair: string; readonly contract: string },
  right: { readonly config: string; readonly pair: string; readonly contract: string }
): boolean {
  return left.config === right.config && left.pair === right.pair && left.contract === right.contract
}

function resyncError(message: string, details: Readonly<Record<string, unknown>>): LensApiError {
  return new LensApiError({ message, code: 'CLIENT_RESYNC_REQUIRED', retryable: true, details })
}

function errorSnapshot(error: LensApiError): Readonly<Record<string, unknown>> {
  return {
    code: error.code,
    message: error.message,
    http_status: error.httpStatus,
    retryable: error.retryable,
    correlation_id: error.correlationId,
    details: error.details
  }
}

function normalizeReadRoute(route: string): string {
  if (/^\/api\/v1\/context\/[^/]+$/u.test(route)) return route
  return route
}

/**
 * Adds the owning Agent Context because entity detail Routes do not prefix-match it.
 *
 * Identifiers are minted as `<entity>_<uuid>`, so the previous `agent:` test never matched and the
 * Context was never refreshed from an owner. The parameter is typed non-optional but arrives absent
 * when the Server omits it, which is why the guard checks for a string rather than for null.
 */
function agentContextRouteFromOwner(ownerId: string | null | undefined): string | null {
  if (typeof ownerId !== 'string' || !ownerId.startsWith('agent_')) return null
  return `/api/v1/agents/${ownerId}/context`
}

/** Derives workbench reads that do not share a prefix with the published Route. */
function ownershipReadRoutes(change: ChangedEntityRef): readonly string[] {
  const routes: string[] = []
  if (typeof change.session_id === 'string') {
    // A Session's `status` and `active_run_count` are derived from its Runs, so the Session's own
    // Routes have to be re-read when a Run changes -- the Session row itself does not change, and
    // invalidating only what changed left the header badge and the rail showing the previous answer
    // until something unrelated happened to refetch. `session_id` arrives as 07 §4.2 invalidation
    // scope, which is exactly what it is for.
    routes.push(
      `/api/v1/sessions/${change.session_id}`,
      `/api/v1/sessions/${change.session_id}/snapshot`
    )
  }
  if (typeof change.task_id === 'string') {
    routes.push(`/api/v1/tasks/${change.task_id}`, `/api/v1/tasks/${change.task_id}/sessions`)
  }
  if (change.entity_type === 'run') {
    routes.push(`/api/v1/runs/${change.entity_id}`, `/api/v1/runs/${change.entity_id}/timeline`)
  }
  if (change.entity_type === 'step') {
    routes.push(`/api/v1/steps/${change.entity_id}/output`)
    if (typeof change.owner_id === 'string') {
      routes.push(`/api/v1/runs/${change.owner_id}`, `/api/v1/runs/${change.owner_id}/timeline`)
    }
  }
  return routes
}

function compareDecimal(left: string, right: string): number {
  try {
    const leftValue = BigInt(left)
    const rightValue = BigInt(right)
    return leftValue === rightValue ? 0 : leftValue > rightValue ? 1 : -1
  } catch {
    throw resyncError('A state revision is not a decimal string.', { left, right })
  }
}

function decimalStep(left: string, right: string): number {
  try {
    const difference = BigInt(left) - BigInt(right)
    if (difference > BigInt(Number.MAX_SAFE_INTEGER)) return Number.MAX_SAFE_INTEGER
    if (difference < BigInt(Number.MIN_SAFE_INTEGER)) return Number.MIN_SAFE_INTEGER
    return Number(difference)
  } catch {
    throw resyncError('A state revision is not a decimal string.', { left, right })
  }
}

async function abortableDelay(milliseconds: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return
  await new Promise<void>((resolve) => {
    const timer = globalThis.setTimeout(resolve, milliseconds)
    signal.addEventListener('abort', () => {
      globalThis.clearTimeout(timer)
      resolve()
    }, { once: true })
  })
}

function scheduleFrame(callback: FrameRequestCallback): number {
  if (typeof globalThis.requestAnimationFrame === 'function') return globalThis.requestAnimationFrame(callback)
  return Number(globalThis.setTimeout(() => callback(performance.now()), 16))
}

function cancelFrame(handle: number): void {
  if (typeof globalThis.cancelAnimationFrame === 'function') globalThis.cancelAnimationFrame(handle)
  else globalThis.clearTimeout(handle)
}
