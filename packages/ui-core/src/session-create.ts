export const DEFAULT_SESSION_TITLE = 'Session 1'

export function sessionCreateBody(input: {
  readonly title: string
  readonly initialMessage: string
  readonly workspaceId: string
  readonly modelReference: string | null
  readonly policyPreset: string | null
}): Readonly<Record<string, unknown>> {
  return {
    title: input.title,
    initial_message: input.initialMessage,
    ...(input.modelReference === null ? {} : { model_reference: input.modelReference }),
    ...(input.policyPreset === null ? {} : { policy_preset: input.policyPreset }),
    workspace_id: input.workspaceId
  }
}

export interface SessionCreateAttempt {
  readonly body: Readonly<Record<string, unknown>>
  readonly idempotencyKey: string
}

export interface SessionCreateRecovery extends SessionCreateAttempt {
  readonly projectId: string
  readonly taskId: string
}

const SESSION_RECOVERY_STORAGE_KEY = 'lens.session-create-recoveries.v1'
const MAXIMUM_SESSION_RECOVERIES = 16

export function createSessionAttempt(
  input: Parameters<typeof sessionCreateBody>[0],
  createKey: () => string = () => crypto.randomUUID()
): SessionCreateAttempt {
  return {
    body: sessionCreateBody(input),
    idempotencyKey: `session:${createKey()}`
  }
}

export class SessionRecoveryStore {
  readonly #recoveries = new Map<string, SessionCreateRecovery>()
  #loaded = false

  set(recovery: SessionCreateRecovery): void {
    this.#load()
    this.#recoveries.set(recovery.taskId, freezeRecovery(recovery))
    while (this.#recoveries.size > MAXIMUM_SESSION_RECOVERIES) {
      const oldest = this.#recoveries.keys().next().value as string | undefined
      if (oldest === undefined) break
      this.#recoveries.delete(oldest)
    }
    this.#persist()
  }

  get(taskId: string): SessionCreateRecovery | null {
    this.#load()
    return this.#recoveries.get(taskId) ?? null
  }

  clear(taskId: string): void {
    this.#load()
    this.#recoveries.delete(taskId)
    this.#persist()
  }

  #load(): void {
    if (this.#loaded) return
    this.#loaded = true
    const storage = sessionStorageOrNull()
    if (storage === null) return
    try {
      const parsed = JSON.parse(storage.getItem(SESSION_RECOVERY_STORAGE_KEY) ?? '[]') as unknown
      if (!Array.isArray(parsed)) return
      for (const value of parsed) {
        if (!isSessionRecovery(value)) continue
        this.#recoveries.set(value.taskId, freezeRecovery(value))
      }
    } catch {
      try {
        storage.removeItem(SESSION_RECOVERY_STORAGE_KEY)
      } catch {
        // The in-memory recovery remains available when browser storage is blocked.
      }
    }
  }

  #persist(): void {
    const storage = sessionStorageOrNull()
    if (storage === null) return
    try {
      if (this.#recoveries.size === 0) storage.removeItem(SESSION_RECOVERY_STORAGE_KEY)
      else storage.setItem(SESSION_RECOVERY_STORAGE_KEY, JSON.stringify([...this.#recoveries.values()]))
    } catch {
      // The in-memory recovery remains available when browser storage is blocked.
    }
  }
}

function freezeRecovery(recovery: SessionCreateRecovery): SessionCreateRecovery {
  return Object.freeze({ ...recovery, body: Object.freeze({ ...recovery.body }) })
}

function isSessionRecovery(value: unknown): value is SessionCreateRecovery {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const record = value as Readonly<Record<string, unknown>>
  return typeof record.projectId === 'string'
    && typeof record.taskId === 'string'
    && typeof record.idempotencyKey === 'string'
    && typeof record.body === 'object'
    && record.body !== null
    && !Array.isArray(record.body)
}

function sessionStorageOrNull(): Storage | null {
  try {
    return typeof globalThis.sessionStorage === 'undefined' ? null : globalThis.sessionStorage
  } catch {
    return null
  }
}

export const sessionRecoveryStore = new SessionRecoveryStore()
