import type { ChangedEntityRef, RuntimeEvent, StepOutputSnapshot, WebActivity } from '@lens/contracts-types'

export interface StreamBufferSnapshot {
  readonly web: WebActivity
  readonly key: string
  readonly version: number
  readonly text: string
  readonly thinking: string
  readonly lastSequence: number
  readonly truncated: boolean
}

interface MutableStreamBuffer {
  web: WebActivity
  stepId: string
  attemptId: string
  agentId: string
  settled: boolean
  version: number
  text: string
  thinking: string
  lastSequence: number
  truncated: boolean
  snapshot: StreamBufferSnapshot
}

const EMPTY_SNAPSHOT: StreamBufferSnapshot = Object.freeze({
  web: { searches: [], sources: [] },
  key: '',
  version: 0,
  text: '',
  thinking: '',
  lastSequence: 0,
  truncated: false
})

export class StreamBufferStore {
  readonly #buffers = new Map<string, MutableStreamBuffer>()
  readonly #listeners = new Map<string, Set<() => void>>()
  readonly #pending = new Set<string>()
  #frame: number | null = null

  constructor(readonly maximumCharacters = 32_768, readonly maximumUnobservedAttempts = 64) {}

  append(event: Extract<RuntimeEvent, { readonly kind: 'stream.delta' }>): void {
    const key = `${event.step_id}:${event.attempt_id}`
    const existing = this.#buffers.get(key) ?? createBuffer(key, event)
    if (event.provider_executed === true && event.delta_type === 'tool') {
      if (event.phase === 'source' && event.source_id !== undefined && event.url !== undefined) {
        const sources = existing.web.sources
        if (!sources.some(source => source.url === event.url)) {
          if (sources.length < 100) existing.web = { ...existing.web, sources: [...sources, { source_id: event.source_id, url: event.url, title: event.title ?? event.url }] }
          else existing.truncated = true
        }
      } else if (event.capability_id === 'native_web_search' && event.provider_call_id !== undefined) {
        const search = { call_id: event.provider_call_id, mode: 'native' as const, query: null,
          status: event.phase === 'result' ? 'completed' : event.phase === 'failed' ? 'failed' : 'running' }
        const searches = existing.web.searches
        if (searches.some(value => value.call_id === search.call_id)) existing.web = { ...existing.web, searches: searches.map(value => value.call_id === search.call_id ? search : value) }
        else if (searches.length < 100) existing.web = { ...existing.web, searches: [...searches, search] }
        else existing.truncated = true
      }
    }
    const field = event.delta_type === 'thinking' ? 'thinking' : 'text'
    const addition = event.text ?? ''
    const combined = `${existing[field]}${addition}`
    existing[field] = combined.length <= this.maximumCharacters
      ? combined
      : combined.slice(combined.length - this.maximumCharacters)
    existing.truncated ||= combined.length > this.maximumCharacters
    existing.lastSequence = event.stream_sequence
    existing.version += 1
    existing.snapshot = freezeSnapshot(key, existing)
    this.#buffers.set(key, existing)
    this.#pending.add(key)
    this.#pruneUnobserved()
    this.#schedule()
  }

  getSnapshot(key: string): StreamBufferSnapshot {
    return this.#buffers.get(key)?.snapshot ?? EMPTY_SNAPSHOT
  }

  subscribe(key: string, listener: () => void): () => void {
    const listeners = this.#listeners.get(key) ?? new Set<() => void>()
    listeners.add(listener)
    this.#listeners.set(key, listeners)
    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) {
        this.#listeners.delete(key)
        if (this.#buffers.get(key)?.settled === true) this.release(key)
        this.#pruneUnobserved()
      }
    }
  }

  /** Re-read only buffered Steps affected by an ownership event, or all on a heartbeat. */
  stepIds(changes?: readonly ChangedEntityRef[]): readonly string[] {
    return [...new Set([...this.#buffers.values()].filter((buffer) => changes === undefined || changes.some((change) =>
      (change.entity_type === 'model_attempt' && change.entity_id === buffer.attemptId)
      || (change.entity_type === 'step' && change.entity_id === buffer.stepId)
      || (change.entity_type === 'agent' && change.entity_id === buffer.agentId)
      || change.owner_id === buffer.agentId || change.agent_id === buffer.agentId
    )).map((buffer) => buffer.stepId))]
  }

  acknowledge(output: StepOutputSnapshot): void {
    if (!settledStreamOutput(output) || output.attempt_id === null) return
    const key = `${output.step_id}:${output.attempt_id}`
    const buffer = this.#buffers.get(key)
    if (buffer === undefined) return
    buffer.settled = true
    // A visible consumer releases after switching to the committed output. An offscreen
    // attempt needs no rendered handoff and can be reclaimed immediately.
    if (!this.#listeners.has(key)) this.release(key)
  }

  release(key: string): void {
    this.#pending.delete(key)
    if (!this.#buffers.delete(key)) return
    this.#listeners.get(key)?.forEach((listener) => listener())
  }

  clear(): void {
    const keys = [...this.#buffers.keys()]
    this.#buffers.clear()
    this.#pending.clear()
    if (this.#frame !== null) cancelFrame(this.#frame)
    this.#frame = null
    for (const key of keys) this.#listeners.get(key)?.forEach((listener) => listener())
  }

  #pruneUnobserved(): void {
    const unobserved = [...this.#buffers.keys()].filter((key) => !this.#listeners.has(key))
    for (const key of unobserved.slice(0, Math.max(0, unobserved.length - this.maximumUnobservedAttempts))) this.release(key)
  }

  #schedule(): void {
    if (this.#frame !== null) return
    this.#frame = scheduleFrame(() => {
      this.#frame = null
      const keys = [...this.#pending]
      this.#pending.clear()
      for (const key of keys) this.#listeners.get(key)?.forEach((listener) => listener())
    })
  }
}

function scheduleFrame(callback: FrameRequestCallback): number {
  if (typeof globalThis.requestAnimationFrame === 'function') return globalThis.requestAnimationFrame(callback)
  return Number(globalThis.setTimeout(() => callback(performance.now()), 16))
}

function cancelFrame(frame: number): void {
  if (typeof globalThis.cancelAnimationFrame === 'function') globalThis.cancelAnimationFrame(frame)
  else globalThis.clearTimeout(frame)
}

export function settledStreamOutput(output: StepOutputSnapshot): boolean {
  return output.stream_closed === true && (
    (output.source === 'assistant_message' && typeof output.assistant_message_id === 'string')
    || (output.attempt_state === 'TERMINAL' && output.attempt_outcome !== undefined
      && output.attempt_outcome !== null && output.attempt_outcome !== 'success')
  )
}

function createBuffer(key: string, event: Extract<RuntimeEvent, { readonly kind: 'stream.delta' }>): MutableStreamBuffer {
  const value: MutableStreamBuffer = {
    web: { searches: [], sources: [] },
    stepId: event.step_id,
    attemptId: event.attempt_id,
    agentId: event.agent_id,
    settled: false,
    version: 0,
    text: '',
    thinking: '',
    lastSequence: 0,
    truncated: false,
    snapshot: EMPTY_SNAPSHOT
  }
  value.snapshot = freezeSnapshot(key, value)
  return value
}

function freezeSnapshot(key: string, value: MutableStreamBuffer): StreamBufferSnapshot {
  return Object.freeze({
    web: value.web,
    key,
    version: value.version,
    text: value.text,
    thinking: value.thinking,
    lastSequence: value.lastSequence,
    truncated: value.truncated
  })
}

export const streamBufferStore = new StreamBufferStore()
