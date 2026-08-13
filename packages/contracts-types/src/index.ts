export const CONTRACT_METADATA = Object.freeze({
  source_repository: 'LensAgent/lens-core',
  source_commit: '0631371df6ed4635a1bd503c04a0ebb56f3e05ea',
  generated_at: '2026-08-13T00:00:00Z',
  contract_version: 'frontend-http-v1',
  explicit_route_count: 77,
  error_code_count: 82
})

export type Id = string
export type Revision = number
export type Digest = string
export type Rfc3339Utc = string
export type WireRecord = Readonly<Record<string, unknown>>

export interface SuccessEnvelope<T> {
  readonly data: T
  readonly correlation_id: string
}

export interface ErrorEnvelope {
  readonly error: {
    readonly code: string
    readonly message: string
    readonly retryable: boolean
    readonly details: Readonly<Record<string, unknown>>
  }
  readonly correlation_id: string
}

export interface Page<T> {
  readonly items: readonly T[]
  readonly next_cursor: string | null
  readonly collection_revision: string
}

export interface TaskSummary extends WireRecord {
  readonly task_id: Id
  readonly title: string
  readonly revision: Revision
  readonly archived_at: Rfc3339Utc | null
}

export interface AgentSummary extends WireRecord {
  readonly agent_id: Id
  readonly task_id: Id
  readonly name: string
  readonly revision: Revision
  readonly parent_agent_id: Id | null
  readonly is_subagent: boolean
}

export interface RuntimeSnapshot extends WireRecord {
  readonly instance_epoch: Id
  readonly state_revision: string
  readonly metadata_revision: string
  readonly config_digest: Digest
  readonly pair_digest: Digest
  readonly runtime_contract_digest: Digest
  readonly generated_at: Rfc3339Utc
}

export type RuntimeEventPublication =
  | {
      readonly kind: 'stream.delta'
      readonly step_id: Id
      readonly attempt_id: Id
      readonly stream_sequence: number
      readonly delta_type: 'text' | 'thinking' | 'tool' | 'progress'
      readonly text?: string
      readonly provider_call_id?: string
      readonly occurred_at: Rfc3339Utc
    }
  | {
      readonly kind: 'entity.changed'
      readonly state_revision: string
      readonly changes: readonly ChangedEntityRef[]
      readonly occurred_at: Rfc3339Utc
    }
  | {
      readonly kind: 'attention.required'
      readonly code: string
      readonly entity_type: string
      readonly entity_id: Id
      readonly occurred_at: Rfc3339Utc
    }
  | {
      readonly kind: 'runtime.notice'
      readonly code: string
      readonly config_digest?: Digest
      readonly pair_digest?: Digest
      readonly runtime_contract_digest?: Digest
      readonly details?: Readonly<Record<string, string | number | boolean | null>>
      readonly occurred_at: Rfc3339Utc
    }

export interface RuntimeEventEnvelope {
  readonly instance_epoch: Id
  readonly subscription_id: Id
  readonly sequence: number
  readonly state_revision: string
  readonly metadata_revision: string
}

export type RuntimeEvent = RuntimeEventPublication & RuntimeEventEnvelope

export interface ChangedEntityRef {
  readonly entity_type: string
  readonly entity_id: Id
  readonly owner_id: Id | null
  readonly read_route: string
  readonly revision: Revision | null
  readonly change: 'created' | 'updated' | 'deleted'
}

export const ERROR_CODES = [
  'CLIENT_ID_REQUIRED', 'CLIENT_ID_INVALID', 'CLIENT_UNVERIFIED', 'PAIR_FILE_INVALID',
  'PAIR_FILE_CAPACITY', 'REQUEST_TOO_LARGE', 'ROUTE_NOT_FOUND', 'METHOD_NOT_ALLOWED',
  'RESERVED_FIELD_FORBIDDEN', 'SCHEMA_INVALID', 'CONFIG_INVALID', 'CONFIG_CONFLICT',
  'ADAPTER_INCOMPATIBLE', 'CAPABILITY_DEFINITION_INVALID', 'CAPABILITY_CONFLICT',
  'CAPABILITY_UNAVAILABLE', 'CAPABILITY_NOT_ASSIGNED', 'CAPABILITY_NOT_LOADED',
  'TASK_NOT_FOUND', 'AGENT_NOT_FOUND', 'RUN_NOT_FOUND', 'STEP_NOT_FOUND',
  'MODEL_ATTEMPT_NOT_FOUND', 'MESSAGE_NOT_FOUND', 'PENDING_MESSAGE_NOT_FOUND',
  'CONTEXT_ITEM_NOT_FOUND', 'AGENT_PARENT_INVALID', 'AGENT_BUSY', 'RUN_TERMINAL',
  'RUN_NOT_RETRYABLE', 'REVISION_CONFLICT', 'TASK_ARCHIVED', 'TASK_NOT_ARCHIVABLE',
  'PURGE_REFERENCE_CONFLICT', 'PAGE_CURSOR_INVALID', 'PAGE_REVISION_CONFLICT',
  'SNAPSHOT_TOO_LARGE', 'STARTUP_PENDING', 'CONTEXT_LOCKED', 'CONTEXT_ORDER_INVALID',
  'CONTEXT_GROUP_INVALID', 'CONTEXT_BUILD_FAILED', 'CONTEXT_OVERRIDE_CONFLICT',
  'CONTEXT_OVERRIDE_OVERLAP', 'CONTEXT_OVERRIDE_NOT_FOUND', 'FORK_SOURCE_CHANGED',
  'SUBAGENT_TARGET_INVALID', 'SUBAGENT_INPUT_REQUIRED', 'MESSAGE_REQUEST_KEY_REQUIRED',
  'MESSAGE_REQUEST_KEY_CONFLICT', 'IDEMPOTENCY_KEY_INVALID', 'CALL_NOT_FOUND',
  'CALL_STATE_CONFLICT', 'CALL_ARGUMENTS_INVALID', 'CALL_WAITING_USER',
  'POLICY_PRESET_MISSING', 'DIRECT_REQUEST_KEY_REQUIRED', 'DIRECT_REQUEST_KEY_CONFLICT',
  'PARTITION_CONFLICT', 'MODEL_STREAM_FAILED', 'MODEL_ATTEMPT_CONFLICT',
  'MODEL_CONTEXT_LIMIT', 'MODEL_MEDIA_TOO_LARGE', 'MODEL_TOOL_BLOCK_INVALID',
  'COMPACTION_FAILED', 'CALL_TIMEOUT', 'WORKER_START_FAILED', 'WORKER_EXIT_NONZERO',
  'WORKER_TIMEOUT', 'WORKER_CANCELLED', 'RESULT_NORMALIZATION_FAILED', 'RESULT_TOO_LARGE',
  'ARTIFACT_NOT_FOUND', 'RESULT_NOT_FOUND', 'RANGE_NOT_SATISFIABLE', 'OUTCOME_UNKNOWN',
  'STORE_BUSY', 'STORE_UNAVAILABLE', 'STORE_CONSTRAINT_FAILED', 'MIGRATION_FAILED',
  'RECOVERY_INCOMPLETE', 'INTERNAL_ERROR'
] as const

export type ErrorCode = (typeof ERROR_CODES)[number]
