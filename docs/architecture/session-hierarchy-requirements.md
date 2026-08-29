# Session Hierarchy Requirements

## Status

This document defines the current frontend ownership model for the Harness
shell. The complete backend collaboration scope is maintained in
[backend-collaboration-requirements.md](./backend-collaboration-requirements.md).

The frontend must present the following resource relationship:

```text
Project
  Workspace (one or more OS folder paths)
  Task
    Session
      Root Agent -> Workspace
        Subagent -> inherited Workspace
```

The left navigation shows only the first three levels: Project, Task and
Session. The active Workspace is a Project-owned execution-environment selector,
not a fourth navigation level. Root Agents and Subagents are managed inside the
selected Session view. Settings contains global configuration and integration controls.

## Frontend Ownership Rules

| Surface | Owns |
| --- | --- |
| Project rail | Project picker, active Workspace selector, Task list, Session list and New Task |
| Session transcript | Messages, streaming output, Run state, tool Calls, approval and input requests |
| Session tabs | Chat, filtered Activity, Context and Agents/Subagents |
| Project browser | Workspace-scoped files and Project Workspace management |
| Settings | Appearance, Runtime Role defaults, provider/model catalogs, Policy, Tools and MCP/LSP integrations |
| Diagnostics | Cross-Session overview, runtime status, logs and route console |

These ownership rules describe the current presentation model. They do not
prevent later pages or controls from being added when the backend contract is
available. New capabilities must preserve the Project, Task and Session
navigation model unless a later product decision changes it.

## Current Compatibility Model

Project and Session are now first-class backend resources. The frontend uses
the following routes as the primary source; legacy Task/Agent routes remain an
isolated compatibility layer for older low-frequency views:

- `PRJ-01..PRJ-11` supply Project creation, selection, metadata, lifecycle, Project-scoped Task rows, the pre-creation server-folder browser and optional native host folder actions.
- `WSP-01..WSP-05` supply each Project's Workspace records and ordered OS folder paths.
- `SES-01` supplies the Session rows under each Task.
- `SES-02` atomically creates a Session whose Root Agent is bound to the selected `workspace_id`; `initial_message` also creates the opening user Message and PendingMessage. The client persists one Idempotency-Key and exact request body until it receives a successful response, so an uncertain response can be replayed without creating a second Session. `SES-03` reads that relationship.
- `SES-07` supplies the bounded Session Snapshot for runtime tabs.
- `SES-08` and `SES-09` supply Agent Tree and Subagent management inside the Session tabs.
- `TASK-01`, `TASK-04` and `AG-01` remain available for legacy or detail-specific views.

The adapter must be labeled as a compatibility source in diagnostics. It must
not expose Agent or Subagent rows in the Project rail.

## Acceptance Criteria

1. A user can enter a Project, expand a Task and select a Session without seeing Agent or Subagent rows in the left rail.
2. Selecting a Session opens one transcript with its Run, stream and Call lifecycle visible.
3. Agent and Subagent creation, tree inspection and capability management are available from the selected Session.
4. Runtime Role defaults, provider, model, capability and integration controls are available from Settings; API, log and runtime status are available from Diagnostics.
5. Diagnostics labels compatibility-derived Session data as a fallback, while the primary visual model remains Project -> Task -> Session.
6. Switching Project clears Project-scoped navigation/cache state and repeats the SSE -> Snapshot handshake before reading Task or Session data.
7. New Session, Direct Call, Browse, Search and file actions show or submit the selected Workspace explicitly.
8. A user can create a Project from the first screen, select one or more server-side folders for its default Workspace and continue directly into New Task.
9. A user can open full Workspace creation/editing from the Project tree without depending on a native desktop chooser.
10. A failed or uncertain Session create leaves the Task and draft recoverable; retry uses the original Idempotency-Key and exact body.
11. Session tabs are limited to Chat, Activity, Context and Agents. Activity filters Message, Run and Call records without adding more top-level tabs.
12. Missing Provider credentials block new model work and link to Models without exposing a credential value.

## Evidence Boundary

The current code and contract snapshot can verify the Project and Session
route registrations, types and UI ownership. Live HTTP, SSE, Provider and
long-running interaction behavior remains “待运行验证” until exercised against
the paired backend.

See [backend-collaboration-requirements.md](./backend-collaboration-requirements.md)
for the required resources, routes, ownership fields, session-scoped runtime,
events, compatibility period, future candidates and backend acceptance gates.
