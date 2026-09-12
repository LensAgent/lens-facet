import type { RuntimeEvent } from '@lens/contracts-types'

export interface StreamBufferSnapshot {
  readonly key: string
  readonly version: number
  readonly text: string
  readonly thinking: string
  readonly lastSequence: number
  readonly truncated: boolean
}

interface MutableStreamBuffer {
  version: number
  text: string
  thinking: string
  lastSequence: number
  truncated: boolean
  snapshot: StreamBufferSnapshot
}

const EMPTY_SNAPSHOT: StreamBufferSnapshot = Object.freeze({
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

  constructor(readonly maximumCharacters = 32_768) {}

  append(event: Extract<RuntimeEvent, { readonly kind: 'stream.delta' }>): void {
    const key = `${event.step_id}:${event.attempt_id}`
    const existing = this.#buffers.get(key) ?? createBuffer(key)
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
      if (listeners.size === 0) this.#listeners.delete(key)
    }
  }

  clear(): void {
    const keys = [...this.#buffers.keys()]
    this.#buffers.clear()
    for (const key of keys) this.#listeners.get(key)?.forEach((listener) => listener())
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

function createBuffer(key: string): MutableStreamBuffer {
  const value: MutableStreamBuffer = {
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
    key,
    version: value.version,
    text: value.text,
    thinking: value.thinking,
    lastSequence: value.lastSequence,
    truncated: value.truncated
  })
}

export const streamBufferStore = new StreamBufferStore()
