import type { RequestLogEntry } from '@lens/api-client'
import type { RuntimeEvent, RuntimeSnapshot } from '@lens/contracts-types'
import { createStore } from 'zustand/vanilla'

export type ConnectionPhase =
  | 'disconnected'
  | 'health'
  | 'ready'
  | 'subscribing'
  | 'snapshot'
  | 'synced'
  | 'resyncing'
  | 'pair-gate'
  | 'error'

export interface ConnectionState {
  readonly phase: ConnectionPhase
  readonly detail: string
  readonly reconnectAttempt: number
  readonly nextRetryAt: string | null
  readonly instanceEpoch: string | null
  readonly subscriptionId: string | null
  readonly sequence: number | null
  readonly stateRevision: string | null
  readonly metadataRevision: string | null
  readonly configDigest: string | null
  readonly pairDigest: string | null
  readonly runtimeContractDigest: string | null
  readonly snapshot: RuntimeSnapshot | null
  readonly lastError: Readonly<Record<string, unknown>> | null
  readonly events: readonly RuntimeEvent[]
  readonly attention: readonly RuntimeEvent[]
  readonly requestLogs: readonly RequestLogEntry[]
  setConnection(patch: Partial<Omit<ConnectionState, 'setConnection' | 'recordEvent' | 'recordRequest' | 'clearLogs'>>): void
  recordEvent(event: RuntimeEvent): void
  recordRequest(entry: RequestLogEntry): void
  clearLogs(): void
}

const MAX_EVENTS = 200
const MAX_ATTENTION = 50
const MAX_REQUEST_LOGS = 100

export const connectionStore = createStore<ConnectionState>((set) => ({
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
  requestLogs: [],
  setConnection: (patch) => set(patch),
  recordEvent: (event) => set((state) => ({
    events: prependBounded(state.events, event, MAX_EVENTS),
    attention: event.kind === 'attention.required'
      ? prependBounded(state.attention, event, MAX_ATTENTION)
      : state.attention
  })),
  recordRequest: (entry) => set((state) => {
    const index = state.requestLogs.findIndex((candidate) => candidate.id === entry.id)
    if (index < 0) return { requestLogs: prependBounded(state.requestLogs, entry, MAX_REQUEST_LOGS) }
    const next = [...state.requestLogs]
    next[index] = entry
    return { requestLogs: next }
  }),
  clearLogs: () => set({ requestLogs: [] })
}))

function prependBounded<T>(items: readonly T[], item: T, maximum: number): readonly T[] {
  if (items.length === 0) return [item]
  return [item, ...items.slice(0, maximum - 1)]
}
