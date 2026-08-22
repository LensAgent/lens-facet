# Session Hierarchy Requirements

## Status

This is the current frontend target contract for the Harness shell. It records
backend changes required by the target interaction model. It does not claim
that the current `lens-core` HTTP implementation already provides these routes.

The frontend must present the following ownership boundary:

```text
Workspace
  Task
    Session
      Root Agent
        Subagent
```

The left navigation shows only the first three levels: Workspace, Task and
Session. Root Agents and Subagents are managed inside the selected Session
view. Settings contains global configuration and integration controls.

## Frontend Ownership Rules

| Surface | Owns | Does not own |
| --- | --- | --- |
| Workspace rail | Workspace picker, Task list, Session list, New Task | Agent/Subagent configuration |
| Session transcript | Messages, streaming output, Run state, tool Calls, approval and input requests | Global model/provider configuration |
| Session inspector | Session runtime, Context, Agents/Subagents, Runs, Calls | Workspace navigation |
| Workspace browser | Files and workspace-scoped capabilities | Session context or Agent tree |
| Settings | Appearance, provider/model defaults, capabilities, MCP/LSP integrations, API reference and logs | Current Session transcript |
| Control center | Cross-Session diagnostics, history, results, runtime and route console | Primary conversation flow |

## Backend Changes Required

### 1. Workspace identity and scope

The backend needs a stable `workspace_id` and a workspace summary containing at
least `workspace_id`, `name`, `root`, `revision` and `archived_at`. Task list and
Task creation must accept or derive the current Workspace explicitly.

Required behavior:

- `GET /api/v1/workspaces` lists workspaces visible to the client.
- `GET /api/v1/workspaces/:workspace_id` returns workspace detail and counts.
- `POST /api/v1/workspaces` creates a workspace when the deployment supports
  more than one workspace.
- `GET /api/v1/workspaces/:workspace_id/tasks` replaces the current global Task
  list for the workspace shell.
- `POST /api/v1/workspaces/:workspace_id/tasks` creates a Task in that
  Workspace.

The current frontend preference `workspaceScopePath` is only a client-local
starting folder. It is not a substitute for a server-owned Workspace identity.

### 2. First-class Sessions

The backend currently exposes Agent detail with embedded Session runtime data,
but it does not expose a Session collection. The frontend target requires a
first-class Session resource.

Required fields:

```ts
interface SessionSummary {
  session_id: string
  task_id: string
  title: string
  root_agent_id: string
  status: 'ready' | 'running' | 'waiting' | 'completed' | 'failed' | 'archived'
  active_run_count: number
  updated_at: string
  revision: number
}
```

Required routes:

- `GET /api/v1/tasks/:task_id/sessions` lists Sessions in display order.
- `POST /api/v1/tasks/:task_id/sessions` creates a Session and its Root Agent
  atomically.
- `GET /api/v1/sessions/:session_id` returns Session detail and current runtime
  facts.
- `PATCH /api/v1/sessions/:session_id` updates user-editable Session metadata
  with revision CAS.
- `POST /api/v1/sessions/:session_id/archive` archives a terminal Session.
- `POST /api/v1/sessions/:session_id/restore` restores an archived Session.

The Session list route must not require the frontend to create one request per
Agent merely to discover the navigation tree.

### 3. Agent ownership and management

Every Agent must carry both `task_id` and `session_id`. The root Agent is owned
by the Session. A Subagent is owned by the same Session and references its
parent Agent through `parent_agent_id`.

Required query and mutation behavior:

- `GET /api/v1/sessions/:session_id/agents` returns the complete Agent tree.
- `POST /api/v1/sessions/:session_id/agents` creates a Root Agent or a
  Subagent with an explicit parent.
- Existing capability assignment, load and unload operations must accept the
  Session scope for authorization and event invalidation.
- Agent management must remain reachable from the Session view and must not be
  required in the Workspace rail.

### 4. Session-scoped runtime routes

Messages, Context, Runs, Calls, Results and Artifacts need a consistent
Session scope. Existing Agent routes may remain as compatibility aliases, but
new collection routes should support `session_id` directly so a Session view
does not infer ownership from one selected Agent.

At minimum, the backend must provide Session-scoped read access for:

- Context items and Context overrides.
- Run history and the active Run.
- Run Steps, Model Attempts and Calls.
- Results and Artifacts produced by any Agent in the Session.
- Approval and structured-user-input Calls waiting in the Session.

All returned records must include the relevant `workspace_id`, `task_id`,
`session_id` and `agent_id` where applicable.

### 5. Event and cache invalidation scope

SSE entity events and stream deltas must include the same ownership keys. A
Session update must invalidate the selected Session without forcing the client
to refetch every Task in the Workspace. Stream events must identify the
Session and Agent that produced the delta.

### 6. Compatibility period

Until these routes exist, the frontend may use the current contracts as an
adapter:

- Current active Task list supplies the Task rows.
- A root Agent returned by `TASK-04` supplies a temporary Session row.
- `AG-01` supplies the temporary `session_id` and Session runtime facts.
- Agent/Subagent management remains in the Session inspector through
  `TASK-04` and the existing Agent routes.

This adapter must be isolated and labeled in code. It must not determine the
target UI hierarchy or become a reason to expose Agents in the Workspace rail.

## Acceptance Criteria

1. A user can enter a Workspace, expand a Task and select a Session without
   seeing Agent/Subagent rows in the left rail.
2. Selecting a Session opens one transcript with its Run, stream and Call
   lifecycle visible.
3. Agent/Subagent creation, tree inspection and capability management are
   available from the selected Session only.
4. Global provider, model, capability, integration, API and log controls are
   available from Settings or the bounded Control center.
5. The UI labels compatibility-derived Session data as implementation fallback
   in diagnostics, while the primary visual model remains Workspace -> Task ->
   Session.

## Evidence Boundary

The current code can verify the existing Agent, Task and embedded Session
contracts. The independent Workspace and Session collection routes listed in
this document are backend requirements and remain “待运行验证” until the
backend implements and exposes them.

Current contract evidence:

- `packages/api-client/src/routes.ts:73` registers the global `TASK-01` list;
  it has no Workspace path parameter.
- `packages/api-client/src/routes.ts:76` registers `TASK-04` as a Task Agent
  collection, not a Session Agent collection.
- `packages/api-client/src/routes.ts:81` describes `AG-01` as Agent, Session
  and active Run detail, which is the current compatibility source.
- `packages/contracts-types/src/index.ts:58` defines `AgentSummary` with
  `task_id` but no `session_id`.
- `packages/contracts-types/src/index.ts:128` defines `AgentDetail` with an
  embedded runtime Session object, while
  `packages/contracts-types/src/index.ts:134` defines only the runtime
  `SessionSummary` shape; neither is a Session collection contract.
