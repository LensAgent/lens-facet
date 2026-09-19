# Lens Facet — Current System Architecture

> **Status:** Current implementation snapshot  
> **Repository:** `LensAgent/lens-facet`  
> **Branch:** `docs/docs-clean-refactor-rebuild`  
> **Baseline commit:** `70938f4b37ca528ce023d022540c9b78dec254c3`  
> **Snapshot date:** 2026-09-19

This document describes the Facet system implemented by the baseline above. It is a source-backed implementation snapshot, not a future UI proposal or a statement about archived designs.

The reconstruction uses the current source tree, package/configuration files, tests, and a fresh CodeGraph v1.6.0 index. Historical files under `waste/` are not used as evidence. Cross-repository statements about Core are limited to the current Facet wire contract and to direct compatibility checks against the corresponding current Core source where noted.

## 1. Evidence and verification scope

Primary evidence:

- browser bootstrap and URL integration: `apps/webui/src/*`;
- HTTP client, identity, SSE and route catalog: `packages/api-client/src/*`;
- connection/synchronization/navigation domain state: `packages/domain/src/*`;
- UI composition and operational/settings surfaces: `packages/ui-core/src/*`;
- wire types: `packages/contracts-types/src/index.ts`;
- deployable host: `packages/facet-dist/src/*`, `packages/facet-dist/package.json`;
- monorepo/package configuration: root `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`;
- current tests co-located with the affected packages.

A fresh CodeGraph v1.6.0 index reported 107 files, 1,330 symbols and 4,340 relationships. The graph is useful for package-local call paths and UI/domain impact exploration. It has a known limitation for this repository: CodeGraph v1.6.0 does not resolve the current `@lens/*` TypeScript workspace aliases into cross-package import edges, even when workspace symlinks are present or `paths` are inlined. Package boundaries in this document therefore come from `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json` and source imports, not from CodeGraph alone.

The WebUI/host was not run against a live Core deployment for this document. Synchronization and proxy behavior below describes the implemented code paths and contract checks.

## 2. System role and deployment topology

Facet is the Lens browser UI plus a minimal distributable host. It does not own Lens canonical business state. Its main responsibilities are:

- present Project/Task/Session/Agent and runtime operations to a browser user;
- provide one typed network client for the Core HTTP/SSE contract;
- establish and maintain a revision-safe live synchronization session with Core;
- cache server resources in React Query and keep those caches invalidated from Core notifications;
- hold local navigation, connection diagnostics, preferences, drafts and transient model-stream buffers;
- ship a small Node host that serves the built SPA and reverse-proxies `/api/` and `/health/` to Core so the browser uses one origin.

```mermaid
flowchart LR
    B["Browser"] -->|same origin| FH["lens-facet host"]
    FH -->|static assets| B
    FH -->|proxy /api + /health| C["lens-core"]

    B --> UI["React UI / @lens/ui-core"]
    UI --> RQ["React Query server cache"]
    UI --> NAV["Zustand navigation/local state"]
    UI --> API["@lens/api-client"]
    API -->|relative HTTP + SSE| FH

    API --> SYNC["SyncController"]
    SYNC --> CONN["connectionStore"]
    SYNC --> STREAM["StreamBufferStore"]
    SYNC -->|invalidate read routes| RQ
```

The published Facet host and the browser application are separate runtime concerns:

- the **browser application** implements UI, API access and synchronization;
- the **Facet host** serves assets and proxies Core but does not duplicate Core business logic;
- **Core** remains the source of durable server state.

## 3. Monorepo architecture

The repository is a pnpm workspace with `apps/*` and `packages/*`.

```mermaid
flowchart TD
    CT["@lens/contracts-types"]
    API["@lens/api-client"]
    DOM["@lens/domain"]
    UI["@lens/ui-core"]
    WEB["@lens/webui"]
    HOST["@lensagent/facet"]

    API --> CT
    DOM --> API
    DOM --> CT
    UI --> API
    UI --> CT
    UI --> DOM
    WEB --> API
    WEB --> CT
    WEB --> DOM
    WEB --> UI

    HOST -. "built WebUI assets copied at package time" .-> WEB
```

### 3.1 `@lens/contracts-types`

Pure TypeScript wire-shape definitions for the browser-facing Core contract. It defines API envelopes, entity documents, Runtime Snapshot/Event shapes and error-code vocabulary.

### 3.2 `@lens/api-client`

The only browser network boundary in the inspected architecture. It owns:

- request construction and project scoping;
- browser identity headers;
- success/error envelope parsing;
- timeout/cancellation behavior;
- artifact/range downloads;
- SSE consumption;
- the typed route catalog;
- redacted request diagnostic logging.

### 3.3 `@lens/domain`

Client-side domain/state infrastructure that is intentionally UI-framework-light. It owns:

- `SyncController`;
- `connectionStore`;
- `StreamBufferStore`;
- navigation/selection state;
- query-key helpers and synchronization support.

### 3.4 `@lens/ui-core`

The React component layer. It renders the workbench, runtime operations, settings, diagnostics, project/workspace controls and session tabs. It consumes `@lens/api-client` and `@lens/domain` instead of making ad-hoc browser requests.

### 3.5 `@lens/webui`

The Vite browser application. It is the composition root for browser-side dependencies: identity, API client, React Query, `SyncController`, URL synchronization and `App` rendering.

### 3.6 `@lensagent/facet`

The publishable Node host. It is deliberately much smaller than the UI packages and has no dependency on the UI source packages at runtime. The package build copies the already-built WebUI assets and compiles the host.

## 4. Browser bootstrap

`apps/webui/src/main.tsx` performs the browser composition:

1. Build a browser fingerprint.
2. Derive a deterministic browser identity/client ID.
3. Create `LensApiClient` with a same-origin base URL by default.
4. Create React Query with query retry disabled, mutation retry disabled, focus-refetch disabled and a short default stale time.
5. Forward API request logs into `connectionStore`.
6. Create `SyncController` and give it a callback that invalidates React Query caches based on the Core `read_route` values reported by synchronization events.
7. Start URL/navigation mirroring before the first React render so deep links are already applied.
8. Stamp a visible build marker on the document.
9. Render `App` inside `QueryClientProvider`.

This creates a clear split:

- `LensApiClient` owns transport;
- `SyncController` owns live consistency;
- React Query owns fetched server-resource caching;
- Zustand stores own local connection/navigation/transient state;
- React components own presentation and user interaction.

## 5. Browser identity and Core access contract

Facet creates a browser fingerprint in `packages/api-client/src/identity.ts`, derives the deterministic client ID, and attaches the browser identity headers expected by Core.

The browser-facing request path therefore assumes the Core pair/whitelist model. A Core `CLIENT_UNVERIFIED` response is not handled as a generic fatal UI failure: `SyncController` enters the explicit `pair-gate` phase and keeps retry behavior separate from ordinary resynchronization errors.

The API client also carries Project scope. `LensApiClient.projectId` contributes to:

- the Core project-scope request header;
- the client `scopeKey` used to partition client-side caches/state by browser identity + Project.

Changing Projects is therefore not just a visual navigation event. The UI changes the client's Project scope, evicts/cancels the previous Project's React Query resources where needed, and reconnects synchronization for the new scope.

## 6. API client architecture

`LensApiClient` centralizes every supported browser/Core transport style.

### 6.1 Request/response calls

For ordinary routes it:

- expands route/path/query data;
- applies identity and Project headers;
- optionally attaches idempotency keys;
- sets an abortable timeout;
- uses `cache: 'no-store'`;
- parses JSON success/error envelopes or declared text responses;
- normalizes client errors;
- records a redacted diagnostic log entry with status, duration and correlation ID.

Routes declared as artifact or SSE cannot be accidentally sent through the ordinary request method.

### 6.2 Artifact downloads

Artifact requests support binary responses and byte-range headers separately from JSON request/response handling.

### 6.3 SSE

`consumeSse()` uses `fetch()` streaming. It explicitly cancels the reader when the subscription ends or aborts, preventing abandoned browser streams from silently consuming connection slots. Frames are parsed into typed `RuntimeEvent` values before reaching the synchronization controller.

## 7. Route catalog and wire types

`packages/api-client/src/routes.ts` is the Facet-side route catalog used by the UI and diagnostics tooling. It records method, path, area, response style, idempotency, sample request/query shapes and availability metadata.

`packages/contracts-types/src/index.ts` is the corresponding wire-shape snapshot.

The current type file records this provenance:

- source repository: `LensAgent/lens-core`;
- source commit: `89899a63083700f84f5b6e3fba2dc1a496f09bc8`;
- generated at: `2026-08-25T11:26:00Z`;
- contract version: `frontend-http-v1`;
- route count: 118;
- error-code count: 107.

That provenance predates the Core baseline used alongside this snapshot. A direct static method/path comparison against the current Core route registration found **118 Facet routes, all present in current Core**, while Core registers 120 method/path pairs in the compared surface. The two Core-only paths are `POST /health/shutdown` and `POST /api/v1/calls/revert-preview`. However, the Facet `MAINT-01` catalog entry still carries `availability: 'required'` even though current Core registers `POST /api/v1/runtime/maintenance/run`. Therefore:

> `contracts-types` and the route catalog are current code, but their embedded generation/availability metadata is not sufficient proof that the Facet contract snapshot was regenerated from the 2026-09-19 Core baseline.

Contract changes should be checked against current Core source/OpenAPI/runtime evidence rather than trusting the historical source-commit field alone.

Both current packages declare `facet-core-api: 4` at their component metadata boundary.

## 8. Synchronization protocol

`SyncController` is the most important non-visual Facet component. It does not treat SSE as a replayable database. It uses SSE to establish continuity and invalidate/read committed Core state.

The current handshake is:

```mermaid
sequenceDiagram
    participant F as Facet SyncController
    participant C as Core
    participant Q as React Query cache

    F->>C: GET /health/live
    C-->>F: instance_epoch
    F->>C: GET /health/ready
    C-->>F: state_revision + metadata_revision + digests
    F->>C: GET /api/v1/events (SSE)
    C-->>F: runtime.notice subscription.ready
    F->>F: verify epoch/digests/sequence
    F->>C: GET /api/v1/snapshot
    C-->>F: committed Runtime Snapshot
    F->>F: verify snapshot revision/digests
    F->>F: phase = synced
    C-->>F: entity.changed / stream.delta / notices
    F->>Q: invalidate read_route resources
    Q->>C: re-read committed resources as components need them
```

### 8.1 Continuity checks

While consuming events, Facet verifies:

- event `sequence` is contiguous;
- `instance_epoch` does not change under the active subscription;
- `state_revision` never moves backward;
- an event cannot skip more than one committed state revision relative to the previous event;
- readiness, `subscription.ready`, and snapshot digests agree;
- snapshot `state_revision` is not older than the revision at subscription readiness.

A violated continuity condition causes resynchronization instead of attempting to patch around an uncertain event history.

### 8.2 Reconnect behavior

Connection phases are explicit:

`disconnected → health → ready → subscribing → snapshot → synced`

with recovery states `resyncing`, `pair-gate`, and `error`.

Automatic reconnect uses exponential backoff from 500 ms up to 30 seconds by default. Project switching aborts the old controller generation and starts a fresh handshake for the new Project scope.

### 8.3 Runtime notices

A `snapshot_required` notice forces a full resynchronization. Runtime digest changes are also treated as reasons to rebuild synchronization assumptions rather than continuing with stale metadata.

## 9. State ownership in the browser

Facet deliberately uses different state stores for different classes of information.

| State class | Owner | Semantics |
|---|---|---|
| Server entities/resources | React Query | Cached views of Core facts. Re-fetchable, invalidated by `read_route`. |
| Synchronization metadata | `connectionStore` | Connection phase, epoch, revisions, digests, current Runtime Snapshot and last error. |
| Recent diagnostic events | `connectionStore` | Bounded event/attention/request-log history for UI diagnostics, not canonical Core history. |
| Live model deltas | `StreamBufferStore` | Ephemeral text/thinking buffers keyed by Step + Attempt, bounded to 32,768 characters by default. |
| Navigation/selection | `navigationStore` | Serializable local UI state mirrored to the URL by the WebUI layer. |
| Preferences/drafts | UI/domain local stores | Browser-local interaction state, not Core canonical state. |

`connectionStore` intentionally bounds retained diagnostics (200 events, 50 attention events, 100 request logs). These numbers are UI memory limits, not server history limits.

`StreamBufferStore` likewise keeps transient output only. Once committed resources are available from Core, those resources—not the local stream buffer—are the durable source.

## 10. Entity-change invalidation

When Core emits `entity.changed`, `SyncController` does not blindly refetch every query. It builds a set of relevant read routes from:

- the event's explicit `read_route`;
- Agent Context ownership derived from `owner_id` where applicable;
- known ownership relationships for changed Tasks/Sessions/Runs/Steps/etc.

Invalidations are batched to the next animation frame, then the WebUI's callback invalidates React Query entries whose `meta.readRoute` matches or overlaps the changed route.

This keeps the synchronization architecture route-oriented:

- SSE tells Facet **what committed resource is stale**;
- React Query decides when the UI re-reads it;
- the API response remains the authoritative resource representation.

## 11. Navigation and URL model

`navigationStore` is serializable Zustand state. `apps/webui/src/location.ts` mirrors it into browser location/history so deep links can restore the same Project/Task/Session/surface selection.

The main hierarchy represented by navigation state is:

- Project;
- Task;
- Session;
- optional selected Agent;
- Session tab.

Workspace is explicitly modeled as an execution/environment selector rather than another rail hierarchy level.

Current Session tabs are:

- `chat`;
- `trace`;
- `context`;
- `agents`;
- `runs`;
- `calls`.

Secondary surfaces are grouped as:

- runtime;
- settings;
- diagnostics.

The URL routing layer belongs to `apps/webui`; the navigation store itself contains no URL parsing logic.

## 12. UI composition

`packages/ui-core/src/App.tsx` is the primary UI shell. It combines Project/workspace navigation, task/session workbench and a control center.

Current high-level surfaces include:

### Workbench

- new task/start surface;
- Task/Session view;
- Chat plus Trace/Context/Agents/Runs/Calls session tabs.

### Runtime operations

- Dashboard;
- Tasks;
- Agents;
- Calls;
- History;
- Context;
- Results;
- Runtime.

### Settings

- General;
- Models;
- Runtime Roles;
- Policy;
- Tools;
- MCP;
- LSP.

### Diagnostics

- API explorer/runner;
- Logs/request diagnostics.

The operational/settings screens are not independent network clients. They use the shared `LensApiClient` and query/cache conventions.

An `ErrorBoundary` wraps application/panel rendering so a component failure can produce a visible fallback without relying on the same UI subsystem that failed.

## 13. Diagnostics and route runner

`RouteRunner` provides a UI around known route definitions rather than accepting arbitrary untyped transport behavior. It understands response categories, pagination/idempotency concerns and artifact downloads.

The diagnostics route runner intentionally does not create an ad-hoc second copy of the long-lived runtime SSE subscription. Live synchronization belongs to the single `SyncController` path.

API request logs exposed in the UI come from `LensApiClient` subscribers and are kept as a bounded client-side diagnostic ring in `connectionStore`.

## 14. Facet host and same-origin proxy

The published `@lensagent/facet` package contains the built WebUI and a minimal Node HTTP server.

`packages/facet-dist/src/server.ts` implements three responsibilities:

1. Serve static WebUI assets with SPA fallback to `index.html`.
2. Proxy `/api/` and `/health/` to the configured Core upstream.
3. Expose Facet's own process health/control endpoints under `/facet/health/`.

The proxy is architectural, not optional browser sugar. The built WebUI uses relative requests and sends custom Lens identity/Project headers. Current Core does not provide a cross-origin CORS path for that browser traffic, so the host makes assets and Core API appear under one browser origin.

SSE proxying is streamed directly without buffering or compression, and host timeouts are disabled so an idle Core event subscription is not terminated by the Facet host.

### 14.1 Facet health

Facet-owned endpoints are:

- `GET /facet/health/live`;
- `GET /facet/health/ready`;
- `POST /facet/health/shutdown`.

Facet readiness means the host is listening with assets available. It intentionally does **not** mean Core is reachable. Managers can monitor the two processes separately.

Facet shutdown is loopback-only and acknowledges with `202` before the outer process closes.

### 14.2 Static asset safety/caching

Static path resolution rejects paths escaping the asset root. `index.html` is served with `no-store`; other built assets are served as immutable long-lived resources. The package collection script removes source maps from the published package because the package is public while the repository source is not intended to be embedded into those maps.

## 15. Build and distribution

The repository requires Node.js 24+ and pins pnpm 11.16.0 at the workspace root.

Primary scripts:

- `pnpm run dev` — Vite WebUI development server;
- `pnpm run typecheck` — workspace TypeScript check;
- `pnpm run lint` — ESLint;
- `pnpm test` — Vitest suite;
- `pnpm run build` — WebUI build;
- `pnpm run build:host` — Facet host build;
- `pnpm run build:all` — WebUI then host.

The host package's `prepack` first collects the current WebUI build into the package, then compiles the host. This makes the published package self-contained for serving the browser UI.

## 16. Current implementation invariants

The following invariants are directly reflected by current source and are useful for reviews:

1. **The browser uses one `LensApiClient` transport abstraction rather than component-level ad-hoc `fetch` calls.**
2. **Core remains the authority for server resources; React Query stores re-fetchable client caches.**
3. **SSE establishes continuity and invalidation but does not become a canonical client-side event database.**
4. **Facet subscribes before reading the synchronization snapshot, then verifies epoch/revision/digests.**
5. **A sequence/revision/digest discontinuity triggers resynchronization rather than best-effort local patching.**
6. **Project change is a transport/cache/synchronization scope change, not only a navigation change.**
7. **Workspace is an execution selector, not a fourth rail hierarchy level.**
8. **The deployable host keeps `/api` and `/health` same-origin with the browser by reverse proxy.**
9. **Facet host readiness and Core readiness are separate process facts.**
10. **Transient stream buffers and diagnostic rings are bounded local UI state, not durable history.**

## 17. Known boundaries and review risks

### 17.1 Contract provenance lag

The checked-in `CONTRACT_METADATA.source_commit` predates the Core baseline used for this snapshot, and at least one route availability annotation is stale relative to current Core. Treat the generated metadata as useful provenance, not as proof of present cross-repo synchronization.

### 17.2 Cross-repository API coupling

Facet relies on exact Core wire fields, error codes, revision semantics and SSE notices. A Core API change can therefore compile independently in the Core repository while breaking Facet. Protocol metadata (`facet-core-api: 4`) helps identify the boundary but does not itself perform schema compatibility checking.

### 17.3 CodeGraph workspace-alias limitation

CodeGraph v1.6.0 left 97 `@lens/*` workspace alias references unresolved in this repository and created no reliable alias import edges across packages. This did not prevent package-local caller/callee exploration, but cross-package graph impact is incomplete. Review cross-package changes using package manifests, TypeScript paths and source imports in addition to CodeGraph.

### 17.4 Browser/deployment behavior still needs runtime verification

Static inspection can show the implemented handshake and proxy logic, but TLS/proxies/browser connection limits, real pair approval, Core restarts and long-lived SSE behavior still require deployment/runtime tests.

## 18. CodeGraph cross-check

The fresh CodeGraph v1.6.0 index reported:

| Metric | Value |
|---|---:|
| Indexed files | 107 |
| Nodes | 1,330 |
| Edges | 4,340 |
| TypeScript files | 65 |
| TSX files | 37 |
| JavaScript files | 3 |
| YAML files | 2 |

Representative graph checks:

- `LensApiClient::request` has multiple real UI/domain callers rather than being an isolated wrapper;
- `AppContent` fans out across the main Project/workbench/settings/runtime UI paths;
- depth-3 impact around `SyncController` reached 37 nodes / 53 edges;
- natural-language exploration for “runtime snapshot SSE sync UI state” brought together `sync-controller.ts`, SSE handling, wire Runtime Snapshot/Event types and synchronization tests.

Because of the `@lens/*` alias limitation above, these metrics are strongest for within-package navigation and should not be treated as a complete monorepo dependency graph.

## 19. Reading map

| Question | Read first |
|---|---|
| How is the browser application assembled? | `apps/webui/src/main.tsx` |
| How does URL/deep-link navigation work? | `apps/webui/src/location.ts`, `packages/domain/src/navigation-store.ts` |
| Where do browser requests go through? | `packages/api-client/src/client.ts` |
| How is browser identity built? | `packages/api-client/src/identity.ts` |
| How is SSE parsed? | `packages/api-client/src/sse.ts` |
| What routes does Facet target? | `packages/api-client/src/routes.ts` |
| What are the wire shapes? | `packages/contracts-types/src/index.ts` |
| How does synchronization work? | `packages/domain/src/sync-controller.ts` |
| What state is local? | `packages/domain/src/store.ts`, `stream-buffer.ts`, `navigation-store.ts` |
| Where are main UI surfaces composed? | `packages/ui-core/src/App.tsx` |
| How are arbitrary catalog routes inspected? | `packages/ui-core/src/RouteRunner.tsx` |
| How is Facet deployed with Core? | `packages/facet-dist/src/server.ts`, `config.ts`, `main.ts` |
| What vocabulary should new docs/code reviews use? | [`../../CONTEXT.md`](../../CONTEXT.md) |