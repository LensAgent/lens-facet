# Session Hierarchy Requirements

## Status

This document defines the current frontend ownership model for the Harness
shell. The complete backend collaboration scope is maintained in
[backend-collaboration-requirements.md](./backend-collaboration-requirements.md).

The frontend must present the following resource relationship:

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

| Surface | Owns |
| --- | --- |
| Workspace rail | Workspace picker, Task list, Session list and New Task |
| Session transcript | Messages, streaming output, Run state, tool Calls, approval and input requests |
| Session tabs | Session runtime, Context, Agents/Subagents, Runs and Calls |
| Workspace browser | Files and Workspace-scoped capabilities |
| Settings | Appearance, Agent Profiles, provider/model catalogs, capabilities, MCP/LSP integrations, API reference and logs |
| Control center | Cross-Session diagnostics, history, results, runtime and route console |

These ownership rules describe the current presentation model. They do not
prevent later pages or controls from being added when the backend contract is
available. New capabilities must preserve the Workspace, Task and Session
navigation model unless a later product decision changes it.

## Current Compatibility Model

Workspace and Session are now first-class backend resources. The frontend uses
the following routes as the primary source; legacy Task/Agent routes remain an
isolated compatibility layer for older low-frequency views:

- `WS-01` and `WS-07` supply Workspace and Workspace-scoped Task rows.
- `SES-01` supplies the Session rows under each Task.
- `SES-02` and `SES-03` create and read first-class Sessions.
- `SES-07` supplies the bounded Session Snapshot for runtime tabs.
- `SES-08` and `SES-09` supply Agent Tree and Subagent management inside the Session tabs.
- `TASK-01`, `TASK-04` and `AG-01` remain available for legacy or detail-specific views.

The adapter must be labeled as a compatibility source in diagnostics. It must
not expose Agent or Subagent rows in the Workspace rail.

## Acceptance Criteria

1. A user can enter a Workspace, expand a Task and select a Session without seeing Agent or Subagent rows in the left rail.
2. Selecting a Session opens one transcript with its Run, stream and Call lifecycle visible.
3. Agent and Subagent creation, tree inspection and capability management are available from the selected Session.
4. Global Agent Profile, provider, model, capability, integration, API and log controls are available from Settings or the bounded Control Center.
5. Diagnostics labels compatibility-derived Session data as a fallback, while the primary visual model remains Workspace -> Task -> Session.

## Evidence Boundary

The current code and contract snapshot can verify the Workspace and Session
route registrations, types and UI ownership. Live HTTP, SSE, Provider and
long-running interaction behavior remains “待运行验证” until exercised against
the paired backend.

See [backend-collaboration-requirements.md](./backend-collaboration-requirements.md)
for the required resources, routes, ownership fields, session-scoped runtime,
events, compatibility period, future candidates and backend acceptance gates.
