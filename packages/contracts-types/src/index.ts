export const CONTRACT_METADATA = Object.freeze({
  source_repository: 'LensAgent/lens-core',
  source_commit: '89899a63083700f84f5b6e3fba2dc1a496f09bc8',
  generated_at: '2026-08-25T11:26:00Z',
  contract_version: 'frontend-http-v1',
  // Includes Agent plan, pairing, access, managed configuration, task audit, file history and Project Skill routes added after source_commit.
  explicit_route_count: 143,
  required_route_count: 1,
  total_route_count: 144,
  error_code_count: 113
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

export interface TurnEffect {
  readonly call_id: string
  readonly workspace_id: string
  readonly capability_id: string
  readonly effect: string
  readonly state: string
  readonly outcome: string | null
  readonly outcome_unknown: boolean
  readonly parent_call_id: string | null
  readonly revision: number
  readonly step_ordinal: number
  readonly classification: 'pending' | 'unknown' | 'coordinator' | 'file_candidate' | 'other_effect'
}

export interface TurnEffects {
  readonly turn_group_id: string
  readonly group_state: string
  readonly group_kind: string
  readonly context_revision: number
  readonly active_run: boolean
  readonly inventory: 'recorded_calls' | 'unlinked_context'
  readonly items: readonly TurnEffect[]
  readonly next_cursor: string | null
  readonly collection_revision: number
}

export interface ProjectSummary extends WireRecord {
  readonly project_id: Id
  readonly name: string
  readonly max_subagent_depth?: number
  readonly archived_at: Rfc3339Utc | null
  readonly created_at: Rfc3339Utc
  readonly updated_at: Rfc3339Utc
  readonly revision: Revision
}

export interface WorkspaceSummary extends WireRecord {
  readonly executor_id?: string
  readonly workspace_id: Id
  readonly project_id: Id
  readonly name: string
  readonly is_default: boolean
  readonly paths: readonly string[]
  readonly created_at: Rfc3339Utc
  readonly updated_at: Rfc3339Utc
  readonly revision: Revision
}

export interface ProviderModelCatalog extends WireRecord {
  readonly provider_id: string
  readonly configured_adapter: string
  readonly source: 'provider_api'
  readonly model_ids: readonly string[]
  readonly fetched_at: Rfc3339Utc | null
  readonly content_digest: Digest | null
  readonly revision: Revision | null
  readonly configuration_changed: boolean
}

export interface CommunityModelCatalog extends WireRecord {
  readonly provider_id: string
  readonly source: 'models.dev'
  readonly source_provider_id: string | null
  readonly models: readonly { readonly model_id: string; readonly context_window_tokens: number; readonly source_updated_at: string | null }[]
  readonly fetched_at: Rfc3339Utc | null
  readonly content_digest: Digest | null
  readonly revision: Revision | null
  readonly configuration_changed: boolean
}

export interface ShellCatalog extends WireRecord {
  readonly shells: readonly { readonly kind: 'powershell' | 'windows-powershell' | 'bash' | 'sh' | 'custom'; readonly executable: string }[]
  readonly truncated: boolean
}

export interface SideQuestion extends WireRecord {
  readonly agent_id: string
  readonly session_id: string
  readonly run_id: string
  readonly source_context_revision: number
  readonly source_turn_group_id: string | null
  readonly question: string
  readonly answer: string | null
  readonly state: 'READY' | 'RUNNING' | 'WAITING' | 'TERMINAL'
  readonly outcome: 'success' | 'failed' | 'cancelled' | 'interrupted' | null
  readonly error_code: string | null
  readonly created_at: string
}

export interface SideQuestionList extends WireRecord {
  readonly items: readonly SideQuestion[]
  readonly truncated: boolean
}

export interface ProjectDetail extends WireRecord {
  readonly project: ProjectSummary
  readonly task_count: number
  readonly active_task_count: number
  readonly session_count: number
}

export interface ProjectSkillSettings extends WireRecord {
  readonly project_revision: Revision
  readonly disabled_skill_ids: readonly string[]
  readonly skills: readonly ProjectSkill[]
  readonly discovery_available?: boolean
  readonly unshared_executors?: readonly string[]
  readonly issues?: readonly ProjectSkillIssue[]
}

export interface ProjectSkillSource {
  readonly workspace_index: number
  readonly path: string
}

export interface ProjectSkillIssue {
  readonly code: string
  readonly source: ProjectSkillSource
  readonly retained?: boolean
  readonly reason?: string
  readonly capability_id?: string
  readonly selected_source?: ProjectSkillSource
}

export interface ProjectSkill extends WireRecord {
  readonly capability_id: string
  readonly name: string
  readonly description: string
  readonly source?: ProjectSkillSource
  readonly outdated_agents?: number
}

export interface ProjectBrowseEntry extends WireRecord {
  readonly name: string
  readonly is_directory: boolean
}

export interface ProjectBrowseResult extends WireRecord {
  readonly allowed_parent_dir: string
  readonly relative_path: string
  readonly entries: readonly ProjectBrowseEntry[]
}

export interface TaskSummary extends WireRecord {
  readonly task_id: Id
  readonly project_id: Id
  readonly title: string
  /** Workspaces inherited from the Project, with its default first. */
  readonly workspace_ids: readonly Id[]
  readonly revision: Revision
  readonly archived_at: Rfc3339Utc | null
  readonly purge_after: Rfc3339Utc | null
  readonly created_at: Rfc3339Utc
  readonly updated_at: Rfc3339Utc
}

/** Agent metadata is editable through CORE-25 while the Agent has no active Run. */
export interface AgentSummary extends WireRecord {
  readonly agent_id: Id
  readonly project_id: Id
  readonly task_id: Id
  readonly session_id: Id
  readonly aggregate_session_id: Id
  readonly parent_agent_id: Id | null
  readonly is_subagent: boolean
  readonly subagent_list: readonly Id[]
  readonly name: string
  readonly model_reference: string
  readonly model_reasoning_effort: string
  readonly policy_preset: string
  readonly revision: Revision
}

export interface IdleCompactionStatus extends WireRecord {
  readonly agent_id: Id
  readonly enabled: boolean
  readonly global_enabled: boolean
  readonly state: 'disabled' | 'waiting' | 'running' | 'succeeded' | 'failed' | 'superseded' | 'interrupted'
  readonly revision: Revision
  readonly last_context_revision: Revision | null
  readonly last_started_at: Rfc3339Utc | null
  readonly last_finished_at: Rfc3339Utc | null
  readonly last_error_code: string | null
  readonly last_attempt_id: Id | null
  readonly last_attempt_usage: WireRecord | null
  readonly idle_ms: number
  readonly threshold_percent: number
}

/** An Agent's assigned Capability and its current load state. */
export interface CapabilityAssignmentSummary extends WireRecord {
  readonly capability_id: Id
  readonly policy: string
  readonly loaded: boolean
  readonly discovered?: boolean
  readonly available?: boolean
  readonly load_mode?: 'eager' | 'deferred' | null
  readonly in_current_attempt?: boolean | null
  readonly current_attempt_id?: Id | null
}

/** `AG-05` (`view=loaded`) item shape. See `frontend-api-requirements.md` §3.1. */
export interface LoadedCapabilitySummary extends WireRecord {
  readonly agent_id: Id
  readonly capability_id: Id
  readonly definition_digest: Digest
  readonly loaded_by: 'eager' | 'capability_search' | 'user' | 'parent_copy'
  readonly loaded_at: Rfc3339Utc
  readonly revision: Revision
}

/** `TASK-03` response. See `docs/architecture/frontend-api-requirements.md` §5.2. */
export interface TaskDetail extends WireRecord {
  readonly task: TaskSummary
  readonly root_agent_count: number
  readonly total_agent_count: number
  readonly active_run_count: number
}

export type RunStatus = 'READY' | 'RUNNING' | 'WAITING' | 'COMPLETED' | 'FAILED' | 'CANCELLED' | 'INTERRUPTED'

/** Non-terminal `RunStatus` values, per `frontend-api-requirements.md` §3.2 `RunStatus`. */
export const ACTIVE_RUN_STATUSES: readonly RunStatus[] = ['READY', 'RUNNING', 'WAITING']

export interface RunSummary extends WireRecord {
  readonly goal_preview?: string | null
  readonly retryable?: boolean
  readonly run_id: Id
  readonly session_id: Id
  readonly agent_session_id: Id
  readonly retry_of_run_id: Id | null
  readonly initial_step_pending: boolean
  readonly tool_continuation_pending: boolean
  readonly state: 'READY' | 'RUNNING' | 'WAITING' | 'TERMINAL'
  readonly outcome: 'success' | 'failed' | 'cancelled' | 'interrupted' | null
  readonly status: RunStatus
  readonly created_at: Rfc3339Utc
  readonly started_at: Rfc3339Utc | null
  readonly ended_at: Rfc3339Utc | null
  readonly error_code: string | null
  readonly revision: Revision
}

export interface TokenEstimateDocument extends WireRecord {
  readonly value: number | null
  readonly expected_value: number | null
  readonly safe_value: number | null
  readonly confidence: 'verified' | 'estimated' | 'unknown'
  readonly estimator_id: string
  readonly estimator_version: string
  readonly input_digest: Digest
}

export interface AgentSessionRuntimeSummary extends WireRecord {
  readonly session_id: Id
  readonly agent_session_id: Id
  readonly agent_id: Id
  readonly context_revision: Revision
  readonly context_high_water: number
  readonly pending_seq_high_water: number
  readonly pending_revision: Revision
  readonly work_context_revision: Revision | null
  readonly work_context_digest: Digest | null
  readonly request_context_frame_digest: Digest | null
  readonly token_estimate: TokenEstimateDocument | null
}

/** `AG-01` response. See `frontend-api-requirements.md` §3.4. */
export interface AgentDetail extends WireRecord {
  readonly agent: AgentSummary
  readonly session: AgentSessionRuntimeSummary
  readonly active_run: RunSummary | null
}

/**
 * One `AG-06` plan item.
 *
 * `status` is optional because it was not always required: the Server accepted any array of anything until
 * the item schema was tightened, so plans written before that can be missing it. A renderer has to tolerate
 * those rather than assume the current shape.
 */
export interface AgentPlanItem extends WireRecord {
  readonly step: string
  readonly status?: 'pending' | 'in_progress' | 'completed' | 'cancelled' | 'defered' | 'blocked'
  readonly explanation?: string
}

/** `AG-06` response. An Agent that has not planned yet answers with an empty list, not a 404. */
export interface AgentPlan extends WireRecord {
  readonly agent_id: Id
  readonly items: readonly AgentPlanItem[]
  readonly revision: Revision
  readonly updated_at: string | null
}

export interface SessionSummary extends WireRecord {
  readonly session_id: Id
  readonly project_id: Id
  readonly task_id: Id
  readonly title: string
  readonly root_agent_id: Id
  readonly status: 'ready' | 'running' | 'waiting' | 'completed' | 'failed' | 'archived'
  readonly active_run_count: number
  readonly archived_at: Rfc3339Utc | null
  readonly created_at: Rfc3339Utc
  readonly updated_at: Rfc3339Utc
  readonly revision: Revision
}

export interface SessionDetail extends WireRecord {
  readonly session: SessionSummary
  readonly root_agent: AgentSummary
  readonly runtime: AgentSessionRuntimeSummary
  readonly active_run: RunSummary | null
  readonly state_revision: string
}

export interface SessionTimelineEntry extends WireRecord {
  readonly id: Id
  readonly entity_type: 'message' | 'run'
  readonly state: string
  readonly content: string | null
  readonly created_at: Rfc3339Utc
  readonly agent_id: Id
  readonly agent_name: string
  readonly parent_agent_id: Id | null
  readonly pending_status: 'queued' | 'cancelled' | null
  readonly purpose: 'runtime_context' | null
  readonly tool_names: readonly string[] | null
}

export interface PendingMessageSummary extends WireRecord {
  readonly pending_message_id: Id
  readonly session_id: Id
  readonly message_id: Id
  readonly pending_seq: number
  readonly created_at: Rfc3339Utc
  readonly revision: Revision
}

export interface StepRuntimeSummary extends WireRecord {
  readonly step_id: Id
  readonly run_id: Id
  readonly step_ordinal: number
  readonly state: 'RUNNING' | 'WAITING' | 'TERMINAL'
  readonly outcome: 'success' | 'failed' | 'cancelled' | 'interrupted' | null
  readonly status: 'PREPARING' | 'MODEL_STREAMING' | 'TOOLS_RUNNING' | 'TOOLS_QUEUED' | 'POLICY_REVIEW' | 'WAITING_USER' | 'WAITING_CALLS' | 'COMPLETED' | 'FAILED' | 'CANCELLED' | 'INTERRUPTED'
  readonly stream_closed: boolean
  readonly reactive_compaction_attempted: boolean
  readonly assistant_message_id: Id | null
  readonly created_at: Rfc3339Utc
  readonly ended_at: Rfc3339Utc | null
  readonly error_code: string | null
  readonly revision: Revision
}

export interface PartitionRuntimeSummary extends WireRecord {
  readonly partition_id: Id
  readonly step_id: Id
  readonly attempt_id: Id
  readonly partition_ordinal: number
  readonly kind: 'parallel' | 'serial'
  readonly is_closed: boolean
  readonly started_at: Rfc3339Utc | null
  readonly completed_at: Rfc3339Utc | null
}

export interface AttentionItem extends WireRecord {
  readonly code: string
  readonly entity_type: string
  readonly entity_id: Id
}

export interface SessionSnapshot extends WireRecord {
  readonly state_revision: string
  readonly session: SessionSummary
  readonly agents: readonly AgentSummary[]
  readonly agent_sessions: readonly AgentSessionRuntimeSummary[]
  readonly pending_messages: readonly PendingMessageSummary[]
  readonly runs: readonly RunSummary[]
  readonly steps: readonly StepRuntimeSummary[]
  readonly model_attempts: readonly WireRecord[]
  readonly partitions: readonly PartitionRuntimeSummary[]
  readonly calls: readonly CallSummary[]
  readonly messages: readonly MessageDocument[]
  readonly context_items: readonly ContextItemDetail[]
  readonly attention: readonly AttentionItem[]
}

export interface SessionCreateResponse extends WireRecord {
  readonly session: SessionSummary
  readonly agent: AgentSummary
  readonly assignment: WireRecord
  readonly runtime_session: AgentSessionRuntimeSummary
  readonly run: RunSummary | null
}

export interface SessionAgentCreateResponse extends WireRecord {
  readonly agent: AgentSummary
  readonly session: SessionDetail
  readonly assignment: WireRecord
  readonly run: RunSummary | null
}

/** `CORE-02` response. See `frontend-api-requirements.md` §9.1. */
export interface RunDetail extends WireRecord {
  readonly run: RunSummary
  readonly agent_id: Id
  readonly session: AgentSessionRuntimeSummary
  readonly active_step_id: Id | null
  readonly error: { readonly code: string; readonly message: string } | null
  readonly state_revision: string
}

/** `CORE-04` response. See `frontend-api-requirements.md` §9.1. */
export interface StepOutputSnapshot extends WireRecord {
  readonly web?: WebActivity
  readonly step_id: Id
  readonly attempt_id: Id | null
  readonly assistant_message_id: Id | null
  readonly text: string
  readonly thinking: string
  readonly incomplete: boolean
  readonly stream_closed: boolean
  readonly last_persisted_stream_sequence: number | null
  readonly attempt_revision: Revision | null
  readonly step_revision: Revision | null
  readonly attempt_state?: 'PREPARED' | 'RUNNING' | 'TERMINAL' | null
  readonly attempt_outcome?: 'success' | 'failed' | 'cancelled' | 'interrupted' | null
  readonly source: 'assistant_message' | 'partial_attempt' | 'none'
}

/** `CTX-01` item shape. See `frontend-api-requirements.md` §3. */
export interface ContextItemSummary extends WireRecord {
  readonly context_item_id: Id
  readonly session_id: Id
  readonly ordinal: number
  readonly kind: 'message' | 'result' | 'artifact' | 'compaction'
  readonly source_id: Id
  readonly turn_group_id: Id
  readonly turn_group_state?: 'OPEN' | 'COMPLETE' | 'ABORTED'
  readonly turn_group_locked?: boolean
  readonly visible: boolean
  readonly created_at: Rfc3339Utc
  readonly revision: Revision
}

/** `CORE-01` response. See `frontend-api-requirements.md` §9.1. */
export interface ContextItemDetail extends ContextItemSummary {
  readonly source_route: string
  readonly source_kind: ContextItemSummary['kind']
  readonly editable: boolean
  readonly locked: boolean
}

export type MessageStructuredData = Readonly<Record<string, unknown>> | null

/** `MSG-01` / `CORE-06` batch item shape. See `frontend-api-requirements.md` §3. */
export interface MessageDocument extends WireRecord {
  readonly web?: WebActivity
  readonly message_id: Id
  readonly agent_id: Id
  readonly role: 'system' | 'user' | 'assistant' | 'tool'
  readonly origin: 'system' | 'user' | 'llm' | 'agent'
  readonly origin_agent_id: Id | null
  readonly body_text: string
  readonly structured: MessageStructuredData
  readonly created_at: Rfc3339Utc
  readonly updated_at: Rfc3339Utc
  readonly revision: Revision
}

/** `CORE-05..08` batch envelope. See `frontend-api-requirements.md` §9.2. */
export interface BatchReadResponse<T> extends WireRecord {
  readonly items: readonly T[]
  readonly missing_ids: readonly Id[]
  readonly state_revision: string
  readonly generated_at: Rfc3339Utc
}

/** `AG-02` response. See `frontend-api-requirements.md` §5.3. */
export interface EnqueueMessageResponse extends WireRecord {
  readonly message_id: Id
  readonly pending_seq: number
  readonly run_id: Id
}

export interface PendingMessageMutationResponse extends WireRecord {
  readonly pending_revision: Revision
  readonly pending_message: PendingMessageSummary
  readonly message: MessageDocument
}

export interface PendingMessageReorderResponse extends WireRecord {
  readonly pending_revision: Revision
  readonly items: readonly PendingMessageSummary[]
}

/** `CTX-13` response `context` field. See `harness-level3/02a-http-route-schemas.md` §10 `ContextRevisionResponse`. */
export interface ContextRevisionResponse extends WireRecord {
  readonly session_id: Id
  readonly context_revision: Revision
  readonly context_high_water: number
}

/**
 * `CTX-13` (`POST /api/v1/agents/:agent_id/context/compact`) response.
 * `model_attempt` is left opaque (`Readonly<Record<string, unknown>>`) — the frontend
 * only needs to know whether one was created, not its full `ModelAttemptSummary` shape,
 * which is not otherwise consumed anywhere in this codebase yet.
 */
export interface CompactionResponse extends WireRecord {
  readonly changed: boolean
  readonly operation_id: Id | null
  readonly model_attempt: Readonly<Record<string, unknown>> | null
  readonly context: ContextRevisionResponse
}

export interface SchemaIssue extends WireRecord {
  readonly path: string
  readonly code: string
  readonly message: string
}

/** `CFG-01`/`CFG-03` response. See `frontend-api-requirements.md` §3.4. */
export interface ConfigDocument extends WireRecord {
  readonly mcp_discovery?: Readonly<Record<string, { readonly state: 'succeeded' | 'failed'; readonly tool_count: number | null; readonly error_code?: string }>>
  readonly content: string | null
  readonly content_omitted: boolean
  readonly file_size_bytes: string
  readonly file_digest: Digest
  readonly active_config_digest: Digest
  readonly file_valid: boolean
  readonly validation_errors: readonly SchemaIssue[]
  readonly validation_warnings?: readonly SchemaIssue[]
  readonly applied_hot: readonly string[]
  readonly pending_restart: readonly string[]
}

/** `CAP-01` item shape. See `frontend-api-requirements.md` §3.1. */
export interface CapabilityCatalogEntry extends WireRecord {
  readonly capability_id: Id
  readonly kind: 'skill' | 'tool' | 'function' | 'mcp' | 'command'
  readonly name: string
  readonly short_description: string
  readonly search_hints: readonly string[]
  readonly load_mode: 'eager' | 'deferred'
  readonly model_surfaces: readonly ('callable_schema' | 'prompt_instruction')[]
  readonly definition_version: string
  readonly definition_digest: Digest
}

export interface ConfigOptionModel extends WireRecord {
  readonly credential_status?: 'present' | 'missing' | 'optional'
  readonly web_search?: WebSearchOptions
  readonly model_reference: string
  readonly allowed_reasoning_efforts: readonly string[]
  readonly default_reasoning_effort: string
  readonly harness_profile_id: string
  readonly harness_profile_version: number
  readonly context_window_tokens: number | null
  readonly usage_reliable: boolean | null
  readonly cache_supported: boolean | null
  readonly automatic_compaction_threshold_tokens?: number
  readonly input_limit_tokens?: number
  readonly compaction_threshold_source?: 'model' | 'provider' | 'default'
  readonly token_estimate_version?: number
  readonly input_limit_estimate?: 'safe'
  readonly effective_cache_mode?: 'off' | 'implicit' | 'anthropic' | 'openai-explicit'
  readonly cache_disabled_reason?: 'global_disabled' | 'profile_disabled' | 'route_disabled' | 'not_declared' | null
}

export interface WebSearchOptions {
  readonly mode: 'none' | 'native' | 'standalone' | 'both'
  readonly native_supported: boolean
  readonly native_enabled: boolean
  readonly standalone_enabled: boolean
  readonly standalone_backend: string
  readonly fetch_enabled: boolean
  readonly unavailable_reason: string | null
}

export interface WebActivity {
  readonly searches: readonly { readonly call_id: string; readonly mode: 'native'; readonly query: string | null; readonly status: string }[]
  readonly sources: readonly { readonly source_id: string; readonly url: string; readonly title: string }[]
}

export interface ConfigOptionRole extends WireRecord {
  readonly role: 'agent' | 'subagent' | 'compactor' | 'auto-review'
  readonly default_model_reference: string
  readonly default_reasoning_effort: string
  readonly fallback_model_references: readonly string[]
  readonly policy_preset: string | null
}

export interface ConfigOptionModelProfile extends WireRecord {
  readonly id: string
  readonly version: number
  readonly reasoning_state_round_trip: string
  readonly thinking_continuation: string
  readonly structured_output: string
  readonly cache_enabled_by_default: boolean
}

/** Verified against the current `lens-core` `CORE-15` response. */
export interface PolicyPresetOption extends WireRecord {
  readonly terminal_access?: 'unassigned' | 'policy_denied' | 'permission_denied' | 'ask' | 'auto_approve' | 'full_access'
  readonly name: string
  readonly values: Readonly<Record<string, string>>
  readonly value_descriptions: Readonly<Record<string, string>>
}

/**
 * `CORE-15` response. See `frontend-api-requirements.md` §3.1/§9.1.
 */
export interface ConfigOptions extends WireRecord {
  readonly capabilities?: readonly string[]
  readonly config_digest: Digest
  readonly catalog_revision: string
  readonly user_prompts_supported?: boolean
  readonly provider_model_catalog_supported?: boolean
  readonly community_model_catalog_supported?: boolean
  readonly google_model_adapter_supported?: boolean
  readonly openai_service_tier_supported?: boolean
  readonly turn_effects_supported?: boolean
  readonly directory_snapshot_paging_supported?: boolean
  readonly context_override_cas_supported?: boolean
  readonly initial_prompt_defaults_supported?: boolean
  readonly initial_prompt_default_version?: number | null
  readonly idle_compaction_supported?: boolean
  readonly shell_discovery_supported?: boolean
  readonly side_questions_supported?: boolean
  readonly models: readonly ConfigOptionModel[]
  readonly model_profiles: readonly ConfigOptionModelProfile[]
  readonly roles: readonly ConfigOptionRole[]
  readonly policy_presets: readonly PolicyPresetOption[]
  readonly effect_scope_descriptions: Readonly<Record<string, string>>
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
      readonly project_id: Id
      readonly task_id: Id
      readonly session_id: Id
      readonly agent_id: Id
      readonly run_id: Id
      readonly step_id: Id
      readonly attempt_id: Id
      readonly stream_sequence: number
      readonly delta_type: 'text' | 'thinking' | 'tool' | 'progress'
      readonly text?: string
      readonly provider_call_id?: string
      readonly provider_executed?: boolean
      readonly capability_id?: string
      readonly phase?: string
      readonly source_id?: string
      readonly url?: string
      readonly title?: string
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
      readonly project_id?: Id
      readonly task_id?: Id
      readonly session_id?: Id
      readonly agent_id?: Id
      readonly run_id?: Id
      readonly step_id?: Id
      readonly attempt_id?: Id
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
  readonly entity_type:
    | 'project'
    | 'workspace'
    | 'task'
    | 'agent'
    | 'session'
    | 'pending_message'
    | 'run'
    | 'step'
    | 'model_attempt'
    | 'partition'
    | 'call'
    | 'message'
    | 'context_item'
    | 'context_override'
    | 'result'
    | 'artifact'
    | 'capability_assignment'
    | 'loaded_capability'
  readonly entity_id: Id
  readonly owner_id: Id | null
  readonly read_route: string
  readonly revision: Revision | null
  readonly change: 'created' | 'updated' | 'deleted'
  readonly project_id?: Id
  readonly task_id?: Id
  readonly session_id?: Id
  readonly agent_id?: Id
}

/**
 * `CALL-01/03` Call summary — canonical `state` is `'WAITING' | 'QUEUED' | 'RUNNING' |
 * 'TERMINAL'`; `legacy_state` is a compatibility projection, not to be used to derive
 * lifecycle in new code. See `harness-level3/02a-http-route-schemas.md` §CallSummary.
 */
export interface CallSummary extends WireRecord {
  readonly call_id: Id
  readonly source: 'llm' | 'user' | 'program'
  readonly workspace_id: Id | null
  readonly step_id: Id | null
  readonly attempt_id: Id | null
  readonly requested_capability: string
  readonly capability_id: Id | null
  readonly policy_value: 'read_only' | 'project_write' | 'external' | 'ask' | 'auto_approve' | null
  readonly effect_scope: 'read_only' | 'project_write' | 'external' | 'full' | null
  readonly parent_call_id: Id | null
  readonly state: 'WAITING' | 'QUEUED' | 'RUNNING' | 'TERMINAL'
  readonly wait_reason: 'user_input' | 'policy_review' | null
  readonly legacy_state: 'WAITING_REVIEW' | 'WAITING_USER' | 'QUEUED' | 'EXECUTING' | 'COMPLETED' | 'YIELDED'
  readonly outcome: 'success' | 'failed' | 'cancelled' | 'interrupted' | null
  readonly outcome_unknown: boolean
  readonly error_code: string | null
  readonly revision: Revision
}

/** `CALL-03` response. */
export interface CallDetail extends WireRecord {
  readonly summary: CallSummary
  readonly arguments: Readonly<Record<string, unknown>> | null
  readonly result_id: Id | null
  readonly agent_id: Id | null
}

/** CALL-09 reads are independent of Agent consumption. Offsets count raw bytes. */
export interface TerminalPage {
  readonly terminal_id: Id
  readonly view: 'raw'
  readonly raw_base64: string
  readonly offset: number
  readonly next_offset: number
  readonly has_more: boolean
  readonly running: boolean
  readonly state: string
  readonly stdin_open: boolean
  readonly exit_code: number
  readonly signal: string
  readonly tty: boolean
  readonly columns: number
  readonly rows: number
  readonly font: string
  readonly font_size: number
  readonly resizes: readonly { offset: number; columns: number; rows: number }[]
}

/** `RES-01` response. */
export interface ResultDocument extends WireRecord {
  readonly result_id: Id
  readonly call_id: Id
  readonly outcome: 'success' | 'failed' | 'cancelled' | 'interrupted'
  readonly text: string | null
  readonly structured: Readonly<Record<string, unknown>> | readonly unknown[] | null
  readonly artifact_ids: readonly Id[]
  readonly truncated: boolean
  readonly created_at: Rfc3339Utc
}

export interface ArtifactMetadata extends WireRecord {
  readonly artifact_id: Id
  readonly producer_call_id: Id | null
  readonly project_id: Id | null
  readonly task_id: Id | null
  readonly session_id: Id | null
  readonly agent_id: Id | null
  readonly sha256: Digest
  readonly byte_length: number
  readonly media_type: string
  readonly created_at: Rfc3339Utc
}

export interface RuntimeRecordWindow<T> extends WireRecord {
  readonly items: readonly T[]
  readonly next_sequence: number | null
  readonly has_more: boolean
}

export interface TraceRecord extends WireRecord {
  readonly sequence: number
  readonly trace_id: string
  readonly span_id: string
  readonly component: 'http'
  readonly method: string
  readonly route: string
  readonly status: number
  readonly started_at: Rfc3339Utc
  readonly ended_at: Rfc3339Utc
  readonly duration_ms: number
  readonly error_code: string | null
}

export interface AuthorizationStatus {
  readonly applied_revision: number
  readonly revocations: Readonly<Record<string, Readonly<Record<string, {
    readonly state: 'pending' | 'acknowledged' | 'unconfirmed'
    readonly epoch: number
  }>>>>
}

export interface RuntimeDiagnostics extends WireRecord {
  readonly state_revision: number
  readonly readiness: Readonly<{ mode: 'health_only' | 'full'; blockers: readonly string[] }>
  readonly config: Readonly<Record<string, unknown>>
  readonly storage: Readonly<Record<string, unknown>>
  readonly observability: Readonly<Record<string, unknown>>
  readonly authorization: AuthorizationStatus | null
}

export interface RuntimeOperations extends WireRecord {
  readonly scheduler: Readonly<Record<string, unknown>>
  readonly recovery: Readonly<Record<string, unknown>>
  readonly active_attempt_ids: readonly Id[]
  readonly active_call_ids: readonly Id[]
  readonly unconfirmed_attempt_ids: readonly Id[]
  readonly unconfirmed_call_ids: readonly Id[]
  readonly maintenance: Readonly<Record<string, unknown>>
}

export interface RuntimeStorageStats extends WireRecord {
  readonly database: {
    readonly size_bytes: string
    readonly entity_counts: Readonly<Record<string, string>>
  }
  readonly artifacts: {
    readonly file_count: string
    readonly referenced_count: string
    readonly pending_count: string
    readonly bytes: string
  }
  readonly retention: {
    readonly purge_mode: string
    readonly purge_archived_after_days: number | null
  }
}

export type OpenApiDocument = Readonly<Record<string, unknown>>

export const ERROR_CODES = [
  'CLIENT_REVOKED',
  'CLIENT_PAIR_RECOVERY_REQUIRED',
  'PERMISSION_DENIED',
  'REQUEST_ORIGIN_FORBIDDEN',
  // CLIENT_CREDENTIAL_INVALID and STRONG_TRUST_REQUIRED arrive with facet-core-api 5, where being a verified
  // client is no longer sufficient: every request carries a Pair credential, and complete configuration editing
  // additionally requires one issued with strong trust. `sync-controller` already compares against the first of
  // these, so without them the mirror omits a code this repository's own code handles.
  'CLIENT_ID_REQUIRED', 'CLIENT_ID_INVALID', 'CLIENT_UNVERIFIED', 'CLIENT_CREDENTIAL_INVALID',
  'STRONG_TRUST_REQUIRED', 'PAIR_FILE_INVALID',
  'PAIR_FILE_CAPACITY', 'REQUEST_TOO_LARGE', 'ROUTE_NOT_FOUND', 'METHOD_NOT_ALLOWED',
  'RESERVED_FIELD_FORBIDDEN', 'SCHEMA_INVALID', 'CONFIG_INVALID', 'CONFIG_CONFLICT',
  'ADAPTER_INCOMPATIBLE', 'CAPABILITY_DEFINITION_INVALID', 'CAPABILITY_CONFLICT',
  'CAPABILITY_UNAVAILABLE', 'CAPABILITY_NOT_ASSIGNED', 'CAPABILITY_NOT_LOADED', 'SKILL_DISABLED',
  'PROJECT_NOT_FOUND', 'PROJECT_ARCHIVED', 'PROJECT_NOT_ARCHIVABLE',
  'PROJECT_REGISTRY_INVALID', 'PROJECT_REGISTRY_CAPACITY', 'PROJECT_NAME_INVALID',
  'WORKSPACE_NOT_FOUND', 'WORKSPACE_NAME_INVALID', 'WORKSPACE_PATH_INVALID',
  'WORKSPACE_BUSY', 'WORKSPACE_NOT_DELETABLE',
  'SESSION_NOT_FOUND', 'SESSION_ARCHIVED', 'SESSION_NOT_ARCHIVABLE',
  'SLASH_COMMAND_NOT_FOUND',
  'TASK_NOT_FOUND', 'AGENT_NOT_FOUND', 'RUN_NOT_FOUND', 'STEP_NOT_FOUND',
  'MODEL_ATTEMPT_NOT_FOUND', 'MESSAGE_NOT_FOUND', 'PENDING_MESSAGE_NOT_FOUND',
  'PENDING_MESSAGE_SET_CONFLICT',
  'CONTEXT_ITEM_NOT_FOUND', 'AGENT_PARENT_INVALID', 'AGENT_BUSY', 'RUN_TERMINAL',
  'RUN_NOT_RETRYABLE', 'REVISION_CONFLICT', 'TASK_ARCHIVED', 'TASK_NOT_ARCHIVABLE',
  'PURGE_REFERENCE_CONFLICT', 'PAGE_CURSOR_INVALID', 'PAGE_REVISION_CONFLICT',
  'SNAPSHOT_TOO_LARGE', 'STARTUP_PENDING', 'CONTEXT_LOCKED', 'CONTEXT_ORDER_INVALID',
  'CONTEXT_GROUP_INVALID', 'CONTEXT_BUILD_FAILED', 'CONTEXT_OVERRIDE_CONFLICT',
  'CONTEXT_OVERRIDE_OVERLAP', 'CONTEXT_OVERRIDE_NOT_FOUND', 'FORK_SOURCE_CHANGED',
  'SUBAGENT_TARGET_INVALID', 'SUBAGENT_INPUT_REQUIRED', 'SUBAGENT_DEPTH_EXCEEDED', 'MESSAGE_REQUEST_KEY_REQUIRED',
  'MESSAGE_REQUEST_KEY_CONFLICT', 'IDEMPOTENCY_KEY_INVALID', 'CALL_NOT_FOUND',
  'CALL_STATE_CONFLICT', 'CALL_ARGUMENTS_INVALID', 'CALL_WAITING_USER', 'USER_INPUT_INVALID',
  'POLICY_PRESET_MISSING', 'POLICY_REQUIRES_DIRECT_CALL', 'DIRECT_REQUEST_KEY_REQUIRED', 'DIRECT_REQUEST_KEY_CONFLICT',
  'PARTITION_CONFLICT', 'MODEL_STREAM_FAILED', 'MODEL_ATTEMPT_CONFLICT',
  'MODEL_CONTEXT_LIMIT', 'MODEL_MEDIA_TOO_LARGE', 'MODEL_TOOL_BLOCK_INVALID',
  'COMPACTION_FAILED', 'CALL_TIMEOUT', 'WORKER_START_FAILED', 'WORKER_EXIT_NONZERO',
  'WORKER_TIMEOUT', 'WORKER_CANCELLED',
  'RESULT_NORMALIZATION_FAILED', 'RESULT_TOO_LARGE',
  'MCP_SERVER_UNAVAILABLE', 'MCP_PROTOCOL_ERROR', 'MCP_TOOL_EXECUTION_FAILED',
  'EXECUTOR_UNAVAILABLE', 'EXECUTOR_UNVERIFIED',
  'ARTIFACT_NOT_FOUND', 'RESULT_NOT_FOUND', 'RANGE_NOT_SATISFIABLE', 'OUTCOME_UNKNOWN',
  'STORE_BUSY', 'STORE_UNAVAILABLE', 'STORE_CONSTRAINT_FAILED', 'MIGRATION_FAILED',
  'RECOVERY_INCOMPLETE', 'INTERNAL_ERROR'
] as const

export type ErrorCode = (typeof ERROR_CODES)[number]
export interface ClientAccess {
  readonly client_id: string
  readonly strong_trust: boolean
  readonly permissions: readonly string[]
  readonly project_ids: readonly string[]
  readonly auth_epoch: number
  readonly policy_revision: number
}

export interface PairStatus {
  readonly client_id: string
  readonly status: 'unpaired' | 'confirm_required' | 'pending' | 'active' | 'revoked' | 'recovery_required'
  readonly request_id: string | null
  readonly expires_at: string | null
  readonly auth_epoch: number
  readonly policy_revision: number
  readonly permissions: readonly string[]
  readonly project_ids: readonly string[]
}
