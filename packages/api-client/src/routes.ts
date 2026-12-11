export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export type RouteArea =
  | 'runtime'
  | 'project'
  | 'task'
  | 'session'
  | 'agent'
  | 'message'
  | 'history'
  | 'context'
  | 'config'
  | 'capability'
  | 'call'
  | 'result'
  | 'artifact'

export interface RouteDefinition {
  readonly id: string
  readonly method: HttpMethod
  readonly path: string
  readonly area: RouteArea
  readonly title: string
  readonly description: string
  readonly response: 'json' | 'document' | 'text' | 'artifact' | 'sse'
  readonly idempotentMutation: boolean
  /** `required` is a facet target contract that lens-core has not registered yet. */
  readonly availability: 'registered' | 'required'
  readonly queryTemplate?: Readonly<Record<string, unknown>>
  readonly bodyTemplate?: Readonly<Record<string, unknown>>
}

function route(
  id: string,
  method: HttpMethod,
  path: string,
  area: RouteArea,
  title: string,
  description: string,
  options: {
    readonly response?: RouteDefinition['response']
    readonly idempotentMutation?: boolean
    readonly availability?: RouteDefinition['availability']
    readonly queryTemplate?: Readonly<Record<string, unknown>>
    readonly bodyTemplate?: Readonly<Record<string, unknown>>
  } = {}
): RouteDefinition {
  return Object.freeze({
    id,
    method,
    path,
    area,
    title,
    description,
    response: options.response ?? 'json',
    idempotentMutation: options.idempotentMutation ?? false,
    availability: options.availability ?? 'registered',
    ...(options.queryTemplate === undefined ? {} : { queryTemplate: options.queryTemplate }),
    ...(options.bodyTemplate === undefined ? {} : { bodyTemplate: options.bodyTemplate })
  })
}

const page = { limit: '50' }
const revision = { expected_revision: 0 }

export const ROUTES = [
  route('PAIR-01', 'POST', '/api/v1/pair/start', 'runtime', 'Start pairing', 'Create a browser pairing request.'),
  route('PAIR-02', 'POST', '/api/v1/pair/confirm', 'runtime', 'Confirm pairing', 'Confirm receipt of the browser pairing cookie.'),
  route('PAIR-03', 'GET', '/api/v1/pair/status', 'runtime', 'Pairing status', 'Read this browser pairing state.'),
  route('PAIR-04', 'POST', '/api/v1/pair/logout', 'runtime', 'Forget browser pairing', 'Clear this browser connection cookie.'),
  route('TASK-AUDIT-01', 'GET', '/api/v1/tasks/:task_id/audit', 'task', 'Task audit', 'Strong-trust task audit metadata. Core and Executor have independent cursors and partial coverage.', { queryTemplate: { source: 'core', limit: '50' } }),
  route('ACCESS-01', 'GET', '/api/v1/access', 'runtime', 'Client access', 'Current authenticated client permissions.'),
  route('CFG-04', 'GET', '/api/v1/config/files', 'config', 'Configuration files', 'Managed configuration files.'),
  route('CFG-05', 'GET', '/api/v1/config/files/:file_id', 'config', 'Configuration source', 'Complete configuration source for strongly trusted clients.'),
  route('CFG-06', 'PUT', '/api/v1/config/files/:file_id', 'config', 'Save configuration source', 'Save complete source with a version check.'),
  route('CFG-07', 'POST', '/api/v1/config/mcp-servers/:server_id/refresh', 'config', 'Refresh MCP discovery', 'Reconnect or refresh the running MCP tool catalog.'),
  route('H-01', 'GET', '/health/live', 'runtime', 'Liveness', 'Process liveness and instance epoch.'),
  route('H-02', 'GET', '/health/ready', 'runtime', 'Readiness', 'Runtime revisions, digests, restart state and access contract.'),
  route('RT-01', 'GET', '/api/v1/snapshot', 'runtime', 'Snapshot', 'Committed runtime state used after the SSE subscription is ready.'),
  route('RT-02', 'GET', '/api/v1/events', 'runtime', 'Event stream', 'Non-replayable SSE notifications and temporary stream deltas.', { response: 'sse' }),
  route('CFG-01', 'GET', '/api/v1/config', 'config', 'Config document', 'Current config document, file digest and validation state.'),
  route('CFG-02', 'POST', '/api/v1/config/validate', 'config', 'Validate config draft', 'Validate a JSONC config draft without writing it.', { bodyTemplate: { content: '' } }),
  route('CFG-03', 'PUT', '/api/v1/config', 'config', 'Validate and replace config', 'Validate a candidate JSONC document, then atomically replace it using the current file digest.', { bodyTemplate: { content: '', expected_file_digest: 'sha256:...' } }),
  route('CAT-01', 'GET', '/api/v1/config/model-catalogs/:provider_id', 'config', 'Provider model catalog', 'Read the last successful Provider model listing.'),
  route('CAT-02', 'POST', '/api/v1/config/model-catalogs/:provider_id/refresh', 'config', 'Refresh Provider models', 'Request and cache the configured Provider model listing.', { bodyTemplate: {} }),
  route('CAT-03', 'GET', '/api/v1/config/model-catalogs/:provider_id/community', 'config', 'Community model metadata', 'Read the selected community model catalog.'),
  route('CAT-04', 'POST', '/api/v1/config/model-catalogs/:provider_id/community/refresh', 'config', 'Refresh community metadata', 'Fetch the explicitly selected community Provider catalog.', { bodyTemplate: { source_provider_id: '' } }),
  route('CAP-01', 'GET', '/api/v1/capabilities', 'capability', 'Capability catalog', 'Search the safe capability catalog.', { queryTemplate: page }),
  route('EXEC-01', 'GET', '/api/v1/executors', 'project', 'Executor list', 'Configured execution endpoints and default Workspace paths.'),
  route('PRJ-01', 'GET', '/api/v1/projects', 'project', 'Project list', 'Page active, archived or all Projects.', { queryTemplate: { ...page, archive: 'active' } }),
  route('PRJ-02', 'POST', '/api/v1/projects', 'project', 'Create Project', 'Create a Project container with its default Workspace paths.', { bodyTemplate: { name: '', workspace_paths: [] } }),
  route('PRJ-03', 'GET', '/api/v1/projects/:project_id', 'project', 'Project detail', 'Project metadata and Task/Session counts.'),
  route('PRJ-04', 'PATCH', '/api/v1/projects/:project_id', 'project', 'Update Project', 'Update Project metadata with revision CAS.', { bodyTemplate: { name: '', expected_revision: 0 } }),
  route('PRJ-05', 'POST', '/api/v1/projects/:project_id/archive', 'project', 'Archive Project', 'Archive a Project after its runtime objects are terminal.', { bodyTemplate: revision }),
  route('PRJ-06', 'POST', '/api/v1/projects/:project_id/restore', 'project', 'Restore Project', 'Restore an archived Project with revision CAS.', { bodyTemplate: revision }),
  route('PRJ-07', 'GET', '/api/v1/projects/:project_id/tasks', 'project', 'Project Tasks', 'Page Tasks owned by a Project.', { queryTemplate: { ...page, archive: 'active' } }),
  route('PRJ-08', 'POST', '/api/v1/projects/:project_id/tasks', 'project', 'Create Project Task', 'Create a Task in a specific Project.', { bodyTemplate: { title: '' } }),
  route('PRJ-09', 'GET', '/api/v1/projects/browse', 'project', 'Browse Project folders', 'Browse directories under the Executor allowed parent before creating a Project.', { queryTemplate: { path: '' } }),
  route('PRJ-10', 'POST', '/api/v1/projects/browse/open', 'project', 'Open folder in native file manager', "Open a directory in the Executor host's native Finder/Explorer, before creating a Project.", { bodyTemplate: { path: '' } }),
  route('PRJ-11', 'POST', '/api/v1/projects/choose-folder', 'project', 'Choose Workspace folder', "Show the Executor host's native folder-choose dialog and block until the user picks or cancels.", { bodyTemplate: {} }),
  route('PRJ-12', 'GET', '/api/v1/projects/:project_id/skills', 'project', 'Project Skills', 'Read discovered Skills and the Project disabled set.'),
  route('PRJ-13', 'PUT', '/api/v1/projects/:project_id/skills', 'project', 'Update Project Skills', 'Replace the disabled Skill set with Project revision CAS.', { bodyTemplate: { disabled_skill_ids: [], expected_project_revision: 0 } }),
  route('WT-01', 'GET', '/api/v1/projects/:project_id/worktrees', 'project', 'Project Worktrees', 'Page registered Worktrees created from this Project.', { queryTemplate: page }),
  route('WT-02', 'GET', '/api/v1/projects/:project_id/worktrees/:call_id', 'project', 'Worktree registration', 'Read a Worktree registration and derived Project link.'),
  route('WT-03', 'GET', '/api/v1/projects/:project_id/worktrees/:call_id/status', 'project', 'Worktree status', 'Inspect the registered Worktree on its Executor.'),
  route('WSP-01', 'GET', '/api/v1/projects/:project_id/workspaces', 'project', 'Project Workspaces', 'Page Workspaces owned by a Project.', { queryTemplate: page }),
  route('WSP-02', 'POST', '/api/v1/projects/:project_id/workspaces', 'project', 'Create Workspace', 'Create a Workspace with one or more operating-system folder paths.', { bodyTemplate: { name: '', paths: [], is_default: false, create_if_missing: false } }),
  route('WSP-03', 'GET', '/api/v1/projects/:project_id/workspaces/:workspace_id', 'project', 'Workspace detail', 'Read a Workspace and its ordered folder paths.'),
  route('WSP-04', 'PATCH', '/api/v1/projects/:project_id/workspaces/:workspace_id', 'project', 'Update Workspace', 'Update Workspace metadata and paths with revision CAS.', { bodyTemplate: { name: '', paths: [], expected_revision: 0 } }),
  route('WSP-05', 'DELETE', '/api/v1/projects/:project_id/workspaces/:workspace_id', 'project', 'Delete Workspace', 'Delete an unused non-default Workspace with revision CAS.', { queryTemplate: revision }),
  route('WSP-06', 'GET', '/api/v1/projects/:project_id/workspaces/:workspace_id/shells', 'project', 'Workspace Shells', 'List executable Shell presets on the Workspace Executor.'),
  route('TASK-01', 'GET', '/api/v1/tasks', 'task', 'Task list', 'Page active, archived or all Tasks.', { queryTemplate: { ...page, archive: 'active' } }),
  route('TASK-02', 'POST', '/api/v1/tasks', 'task', 'Create Task', 'Create a Task container.', { bodyTemplate: { title: '' } }),
  route('TASK-03', 'GET', '/api/v1/tasks/:task_id', 'task', 'Task detail', 'Task and aggregate Agent/Run counts.'),
  route('SES-01', 'GET', '/api/v1/tasks/:task_id/sessions', 'session', 'Task Sessions', 'Page Sessions owned by a Task.', { queryTemplate: { ...page, archive: 'active' } }),
  route('SES-02', 'POST', '/api/v1/tasks/:task_id/sessions', 'session', 'Create Session', 'Atomically create a Session and a Root Agent that inherits Project Workspaces.', { bodyTemplate: { title: '', model_reference: '', model_reasoning_effort: '', policy_preset: '', initial_prompt: '' } }),
  route('SES-03', 'GET', '/api/v1/sessions/:session_id', 'session', 'Session detail', 'Session metadata, Root Agent, runtime and active Run.'),
  route('SES-04', 'PATCH', '/api/v1/sessions/:session_id', 'session', 'Update Session', 'Update Session metadata with revision CAS.', { bodyTemplate: { title: '', expected_revision: 0 } }),
  route('SES-05', 'POST', '/api/v1/sessions/:session_id/archive', 'session', 'Archive Session', 'Archive a Session after its runtime objects are terminal.', { bodyTemplate: revision }),
  route('SES-06', 'POST', '/api/v1/sessions/:session_id/restore', 'session', 'Restore Session', 'Restore an archived Session with revision CAS.', { bodyTemplate: revision }),
  route('SES-07', 'GET', '/api/v1/sessions/:session_id/snapshot', 'session', 'Session snapshot', 'Read bounded Session runtime and history entities.', { queryTemplate: {} }),
  route('SES-08', 'GET', '/api/v1/sessions/:session_id/agents', 'session', 'Session Agents', 'Page the complete Agent/Subagent tree for a Session.', { queryTemplate: page }),
  route('SES-09', 'POST', '/api/v1/sessions/:session_id/agents', 'session', 'Create Session Agent', 'Create a Subagent in the selected Session.', { bodyTemplate: { parent_agent_id: '', name: '', model_reference: '', model_reasoning_effort: '', policy_preset: '', initial_prompt: '' } }),
  route('CORE-30', 'GET', '/api/v1/sessions/:session_id/timeline', 'session', 'Session timeline', 'Page the aggregate Session message timeline with optional Agent, role and text filters.', { queryTemplate: { ...page, agent_id: '', role: '', query: '' } }),
  route('TASK-04', 'GET', '/api/v1/tasks/:task_id/agents', 'task', 'Task Agents', 'Page direct Agents in a Task.', { queryTemplate: page }),
  route('TASK-05', 'POST', '/api/v1/tasks/:task_id/agents', 'task', 'Create Agent', 'Create a Root Agent from structured config options.', { bodyTemplate: { name: '', model_reference: '', model_reasoning_effort: '', policy_preset: '', initial_prompt: '' } }),
  route('CORE-24', 'PATCH', '/api/v1/tasks/:task_id', 'task', 'Update Task', 'Update Task metadata with revision CAS.', { bodyTemplate: { title: '', expected_revision: 0 } }),
  route('TASK-06', 'POST', '/api/v1/tasks/:task_id/archive', 'task', 'Archive Task', 'Archive a Task after its runtime objects are terminal.', { bodyTemplate: { ...revision, purge_after: null } }),
  route('TASK-07', 'POST', '/api/v1/tasks/:task_id/restore', 'task', 'Restore Task', 'Restore an archived Task with revision CAS.', { bodyTemplate: revision }),
  route('TASK-08', 'DELETE', '/api/v1/tasks/:task_id', 'task', 'Purge Task', 'Controlled physical cleanup of an archivable Task.', { queryTemplate: { expected_revision: '0' } }),
  route('AG-01', 'GET', '/api/v1/agents/:agent_id', 'agent', 'Agent detail', 'Agent, Session and active Run detail.'),
  route('AG-02', 'POST', '/api/v1/agents/:agent_id/messages', 'message', 'Send Message', 'Enqueue a user Message using an Idempotency-Key.', { idempotentMutation: true, bodyTemplate: { text: '' } }),
  route('SIDE-01', 'GET', '/api/v1/agents/:agent_id/side-questions', 'agent', 'Side questions', 'Read isolated side questions for an Agent.'),
  route('SIDE-02', 'POST', '/api/v1/agents/:agent_id/side-questions', 'agent', 'Ask side question', 'Create an isolated, tool-free side question.', { idempotentMutation: true, bodyTemplate: { text: '' } }),
  route('SIDE-03', 'POST', '/api/v1/agents/:agent_id/side-questions/:side_agent_id/include', 'message', 'Include side answer', 'Enqueue a completed side question and answer in the source Agent.', { idempotentMutation: true, bodyTemplate: {} }),
  route('AG-03', 'POST', '/api/v1/agents/:agent_id/cancel', 'agent', 'Cancel Run', 'Cancel the active Run using Run revision CAS.', { bodyTemplate: { run_id: '', expected_revision: 0 } }),
  route('AG-04', 'POST', '/api/v1/agents/:agent_id/retry', 'agent', 'Retry Run', 'Create an explicit retry for a retryable failed Run.', { bodyTemplate: { failed_run_id: '', expected_failed_run_revision: 0 } }),
  route('CORE-25', 'PATCH', '/api/v1/agents/:agent_id', 'agent', 'Update Agent', 'Update Agent metadata and model selection with revision CAS.', { bodyTemplate: { expected_revision: 0, name: '' } }),
  route('MSG-01', 'GET', '/api/v1/messages/:message_id', 'message', 'Message detail', 'Read a committed Message document.'),
  route('MSG-02', 'GET', '/api/v1/pending-messages/:pending_message_id', 'message', 'Pending Message', 'Read a still-pending Message reference.'),
  route('CORE-26', 'GET', '/api/v1/agents/:agent_id/pending-messages', 'message', 'Pending Messages', 'Page an Agent pending-message queue.', { queryTemplate: page }),
  route('CORE-27', 'PATCH', '/api/v1/pending-messages/:pending_message_id', 'message', 'Edit Pending Message', 'Edit a user Pending Message with revision CAS.', { bodyTemplate: { text: '', expected_revision: 0 } }),
  route('CORE-28', 'DELETE', '/api/v1/pending-messages/:pending_message_id', 'message', 'Cancel Pending Message', 'Remove a Pending Message with revision CAS.', { queryTemplate: { expected_revision: '0' } }),
  route('CORE-29', 'POST', '/api/v1/agents/:agent_id/pending-messages/reorder', 'message', 'Reorder Pending Messages', 'Replace an Agent pending-message order with collection revision CAS.', { bodyTemplate: { expected_pending_revision: 0, ordered_pending_message_ids: [] } }),
  route('AG-05', 'GET', '/api/v1/agents/:agent_id/capabilities', 'capability', 'Agent capabilities', 'Read assigned Capabilities and load state.'),
  route('AG-09', 'GET', '/api/v1/agents/:agent_id/plan', 'agent', 'Agent todo', 'Read the Agent todo checklist written by the todo Capability.'),
  route('AG-06', 'POST', '/api/v1/agents/:agent_id/capabilities/refresh', 'capability', 'Refresh assignment', 'Refresh an idle Agent capability assignment.'),
  route('AG-07', 'POST', '/api/v1/agents/:agent_id/capabilities/load', 'capability', 'Load capability', 'Load one assigned Capability for the next eligible attempt.', { bodyTemplate: { capability_id: '' } }),
  route('AG-08', 'POST', '/api/v1/agents/:agent_id/capabilities/unload', 'capability', 'Unload capability', 'Unload one Capability for the next eligible attempt.', { bodyTemplate: { capability_id: '' } }),
  route('HIST-01', 'GET', '/api/v1/agents/:agent_id/runs', 'history', 'Run history', 'Page Runs owned by an Agent.', { queryTemplate: page }),
  route('HIST-02', 'GET', '/api/v1/runs/:run_id/steps', 'history', 'Step history', 'Page ordered Steps in a Run.', { queryTemplate: page }),
  route('HIST-03', 'GET', '/api/v1/agents/:agent_id/model-attempts', 'history', 'Agent attempts', 'Page Agent or compaction ModelAttempts.', { queryTemplate: page }),
  route('HIST-04', 'GET', '/api/v1/steps/:step_id/model-attempts', 'history', 'Step attempts', 'Page ModelAttempts in a Step.', { queryTemplate: page }),
  route('HIST-05', 'GET', '/api/v1/steps/:step_id/partitions', 'history', 'Step partitions', 'Page execution Partitions in a Step.', { queryTemplate: page }),
  route('HIST-06', 'GET', '/api/v1/steps/:step_id/calls', 'history', 'Step Calls', 'Page Calls in model order.', { queryTemplate: page }),
  route('HIST-07', 'GET', '/api/v1/model-attempts/:attempt_id', 'history', 'Attempt detail', 'Read a ModelAttempt with optional diagnostics.', { queryTemplate: { diagnostics: 'false' } }),
  route('CTX-01', 'GET', '/api/v1/agents/:agent_id/context', 'context', 'Context page', 'Page committed Context items in either direction.', { queryTemplate: { ...page, direction: 'backward' } }),
  route('CTX-02', 'PATCH', '/api/v1/context/:context_item_id', 'context', 'Edit Context item', 'Edit an eligible Context item with revision CAS.', { bodyTemplate: { ...revision, body_text: '' } }),
  route('CTX-03', 'GET', '/api/v1/agents/:agent_id/context/override-targets', 'context', 'Override targets', 'Read the Agent Context items that may supply override targets.'),
  route('CTX-04', 'GET', '/api/v1/agents/:agent_id/context-overrides', 'context', 'Context overrides', 'Page ContextOverrides for an Agent.', { queryTemplate: page }),
  route('CTX-05', 'POST', '/api/v1/context-overrides', 'context', 'Create override', 'Prepend instructions to an Agent or Context source.', { bodyTemplate: { agent_id: '', target_kind: 'message', target_id: '', instructions: '', expected_context_revision: 0 } }),
  route('CTX-06', 'GET', '/api/v1/context-overrides/:context_override_id', 'context', 'Override detail', 'Read a ContextOverride.'),
  route('CTX-07', 'PUT', '/api/v1/context-overrides/:context_override_id', 'context', 'Update override', 'Update an override with revision CAS.', { bodyTemplate: { instructions: '', expected_revision: 0 } }),
  route('CTX-08', 'DELETE', '/api/v1/context-overrides/:context_override_id', 'context', 'Delete override', 'Delete an override with revision CAS.', { queryTemplate: { expected_revision: '0' } }),
  route('CTX-09', 'POST', '/api/v1/agents/:agent_id/context/visibility', 'context', 'Set visibility', 'Atomically set TurnGroup visibility.', { bodyTemplate: { turn_group_ids: [], visible: true, expected_context_revision: 0 } }),
  route('CTX-10', 'POST', '/api/v1/agents/:agent_id/context/reorder', 'context', 'Reorder Context', 'Atomically reorder TurnGroups.', { bodyTemplate: { ordered_turn_group_ids: [], expected_context_revision: 0 } }),
  route('CTX-11', 'POST', '/api/v1/agents/:agent_id/context/projection/reset', 'context', 'Reset projection', 'Reset selected deterministic projection decisions.', { bodyTemplate: { expected_context_revision: 0 } }),
  route('CTX-12', 'POST', '/api/v1/agents/:agent_id/context/preview', 'context', 'Preview Context', 'Build a read-only Context projection preview.', { bodyTemplate: { expected_context_revision: 0 } }),
  route('CTX-13', 'POST', '/api/v1/agents/:agent_id/context/compact', 'context', 'Compact Context', 'Run synchronous Context compaction.', { bodyTemplate: { expected_context_revision: 0 } }),
  route('CTX-14', 'POST', '/api/v1/agents/:agent_id/context/fork', 'context', 'Fork Context', 'Create an Agent fork through a TurnGroup.', { bodyTemplate: { through_turn_group_id: '', expected_context_revision: 0, name: '' } }),
  route('CTX-15', 'GET', '/api/v1/agents/:agent_id/context/idle-compaction', 'context', 'Idle compaction status', 'Read the Agent idle-compaction authorization and latest status.'),
  route('CTX-16', 'PUT', '/api/v1/agents/:agent_id/context/idle-compaction', 'context', 'Set idle compaction', 'Enable or disable idle compaction with revision CAS.', { bodyTemplate: { enabled: false, expected_revision: 0 } }),
  route('CTX-17', 'GET', '/api/v1/agents/:agent_id/context/turn-groups/:turn_group_id/effects', 'context', 'Recorded turn effects', 'Page recorded non-read-only Calls without executing a revert.', { queryTemplate: page }),
  route('CALL-01', 'GET', '/api/v1/calls', 'call', 'Call list', 'Page user or LLM Calls by state.', { queryTemplate: page }),
  route('CALL-02', 'POST', '/api/v1/calls', 'call', 'Direct Call', 'Create a direct capability Call in a selected Project Workspace using an Idempotency-Key.', { idempotentMutation: true, bodyTemplate: { capability_id: '', arguments: {}, workspace_id: '' } }),
  route('CALL-03', 'GET', '/api/v1/calls/:call_id', 'call', 'Call detail', 'Read Call facts, policy and Result reference.'),
  route('CALL-04', 'POST', '/api/v1/calls/:call_id/approve', 'call', 'Approve Call', 'Approve a WAITING_USER Call with revision CAS.', { bodyTemplate: revision }),
  route('CALL-05', 'POST', '/api/v1/calls/:call_id/reject', 'call', 'Reject Call', 'Reject a WAITING_USER Call with revision CAS.', { bodyTemplate: revision }),
  route('CALL-06', 'POST', '/api/v1/calls/:call_id/cancel', 'call', 'Cancel Call', 'Cancel an eligible Call with revision CAS.', { bodyTemplate: revision }),
  route('CALL-07', 'POST', '/api/v1/calls/:call_id/answer', 'call', 'Answer Call', 'Submit a structured answer to a WAITING_USER `ask_user` Call, with revision CAS.', { bodyTemplate: { expected_revision: 0, answer: {} } }),
  route('CALL-08', 'POST', '/api/v1/calls/revert-preview', 'call', 'Preview file revert', 'Read the current file-history simulation for Calls in one Workspace.', { bodyTemplate: { call_ids: [] } }),
  route('RES-01', 'GET', '/api/v1/results/:result_id', 'result', 'Result detail', 'Read normalized Result content and Artifact references.'),
  route('RES-02', 'POST', '/api/v1/results/:result_id/include', 'result', 'Include Result', 'Include a Result in Agent Context with Context revision CAS.', { bodyTemplate: { agent_id: '', expected_context_revision: 0 } }),
  route('CORE-31', 'GET', '/api/v1/artifacts', 'artifact', 'Artifact metadata list', 'Page safe Artifact metadata with ownership filters.', { queryTemplate: { ...page, ownership: 'all' } }),
  route('CORE-32', 'GET', '/api/v1/artifacts/:artifact_id/metadata', 'artifact', 'Artifact metadata', 'Read safe metadata for one Artifact without a filesystem path.'),
  route('ART-01', 'GET', '/api/v1/artifacts/:artifact_id', 'artifact', 'Download Artifact', 'GET full or single-range Artifact bytes.', { response: 'artifact' }),
  route('CORE-01', 'GET', '/api/v1/context/:context_item_id', 'context', 'Context item detail', 'Read Context source, editability and lock state.'),
  route('CORE-02', 'GET', '/api/v1/runs/:run_id', 'history', 'Run detail', 'Read Run, Session, active Step and error references.'),
  route('CORE-03', 'GET', '/api/v1/steps/:step_id', 'history', 'Step detail', 'Read Step relationships and stream state.'),
  route('CORE-04', 'GET', '/api/v1/steps/:step_id/output', 'history', 'Step output', 'Read committed or partial ModelAttempt output snapshot.'),
  route('CORE-05', 'POST', '/api/v1/context-items/batch', 'context', 'Batch Context items', 'Read up to 1000 Context items in request order.', { bodyTemplate: { context_item_ids: [] } }),
  route('CORE-06', 'POST', '/api/v1/messages/batch', 'message', 'Batch Messages', 'Read up to 1000 Messages in request order.', { bodyTemplate: { message_ids: [] } }),
  route('CORE-07', 'POST', '/api/v1/results/batch', 'result', 'Batch Results', 'Read up to 1000 Results in request order.', { bodyTemplate: { result_ids: [] } }),
  route('CORE-08', 'POST', '/api/v1/calls/batch', 'call', 'Batch Calls', 'Read up to 1000 Calls in request order.', { bodyTemplate: { call_ids: [] } }),
  route('CORE-09', 'GET', '/api/v1/runs/:run_id/timeline', 'history', 'Run timeline', 'Read independently paged Steps and Calls.', { queryTemplate: { step_limit: '50', call_limit: '100', include_calls: 'true' } }),
  route('CORE-10', 'POST', '/api/v1/agents/:agent_id/subagents', 'agent', 'Create Subagent', 'Create a Subagent, Session and READY Run.', { idempotentMutation: true, bodyTemplate: { name: '', fork_context: 'none', initial_message: '' } }),
  route('CORE-11', 'POST', '/api/v1/agents/:agent_id/subagent-messages', 'message', 'Message Subagent', 'Deliver a copied Message to one Subagent.', { idempotentMutation: true, bodyTemplate: { target_agent_id: '', message: '' } }),
  route('CORE-13', 'GET', '/api/v1/capabilities/:capability_id', 'capability', 'Capability detail', 'Read safe Schema, effect and Adapter metadata.'),
  route('CORE-14', 'GET', '/api/v1/agents/:agent_id/capabilities/:capability_id', 'capability', 'Assignment detail', 'Read capability detail in Agent assignment scope.'),
  route('CORE-15', 'GET', '/api/v1/config/options', 'config', 'Config options', 'Read safe Model, Role, Policy and Profile options.'),
  route('CORE-16', 'GET', '/api/v1/agents/:agent_id/context/turn-groups', 'context', 'TurnGroups', 'Page lock-aware TurnGroup summaries.', { queryTemplate: { ...page, direction: 'backward' } }),
  route('CORE-17', 'GET', '/api/v1/agents/:agent_id/context/projection/decisions', 'context', 'Projection decisions', 'Page structured projection decisions.', { queryTemplate: page }),
  route('CORE-18', 'GET', '/api/v1/steps/:step_id/goal', 'history', 'Step Goal', 'Read a bounded Goal view with source digest.'),
  route('CORE-19', 'GET', '/api/v1/runtime/diagnostics', 'runtime', 'Runtime diagnostics', 'Read readiness, revision and contract digest summary.'),
  route('CORE-20', 'GET', '/api/v1/runtime/operations', 'runtime', 'Runtime operations', 'Read active and unconfirmed Attempt/Call summaries.'),
  route('CORE-21', 'GET', '/api/v1/runtime/storage', 'runtime', 'Runtime storage', 'Read bounded database, Artifact and retention statistics.'),
  route('CORE-22', 'GET', '/api/v1/runtime/logs', 'runtime', 'Runtime logs', 'Page structured server log records by sequence.', { queryTemplate: { limit: '100' } }),
  route('CORE-23', 'GET', '/api/v1/runtime/agent-ops', 'runtime', 'Agent operations log', 'Page Agent-lifecycle operation records by sequence.', { queryTemplate: { limit: '100' } }),
  route('CORE-33', 'GET', '/api/v1/openapi.json', 'runtime', 'OpenAPI document', 'Read the generated OpenAPI 3.1 document.', { response: 'document' }),
  route('CORE-34', 'GET', '/api/v1/runtime/metrics', 'runtime', 'Prometheus metrics', 'Read the low-cardinality Prometheus text exposition.', { response: 'text' }),
  route('CORE-35', 'GET', '/api/v1/runtime/traces', 'runtime', 'HTTP traces', 'Page bounded redacted HTTP trace records.', { queryTemplate: { limit: '100' } }),
  route(
    'MAINT-01',
    'POST',
    '/api/v1/runtime/maintenance/run',
    'runtime',
    'Run maintenance cycle',
    'Run one explicit archived Task purge and Artifact GC cycle.',
    { bodyTemplate: { confirm: false }, availability: 'required' }
  )
] as const satisfies readonly RouteDefinition[]

export type RouteId = (typeof ROUTES)[number]['id']

export const ROUTE_BY_ID = new Map<string, RouteDefinition>(ROUTES.map((item) => [item.id, item]))

export function routesForArea(area: RouteArea): readonly RouteDefinition[] {
  return ROUTES.filter((item) => item.area === area)
}

export function requireRoute(id: string): RouteDefinition {
  const route = ROUTE_BY_ID.get(id)
  if (route === undefined) throw new Error(`Missing ${id} Route Catalog entry.`)
  return route
}
