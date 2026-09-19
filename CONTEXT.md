# Lens Facet Context

> **Status:** Current terminology and implementation context  
> **Baseline:** `LensAgent/lens-facet` · `docs/docs-clean-refactor-rebuild` · `70938f4b37ca528ce023d022540c9b78dec254c3`  
> **Date:** 2026-09-19

This file defines the compact vocabulary for working on the current `lens-facet` repository. It is not a replacement for Core's own implementation documentation and it must not be used to invent Core behavior that Facet does not observe through its current contract.

For the detailed Facet snapshot, see [`docs/2026-09-19/current-system-architecture.md`](./docs/2026-09-19/current-system-architecture.md).

## 1. Evidence rules

- Current Facet facts come from current Facet source, package/configuration files, tests, builds and runtime evidence.
- Core facts used by Facet should come from Facet's current wire contract or direct current Core evidence, not from archived Facet prose.
- `waste/` is historical material only and is not a current contract.
- A route/type file can itself contain stale provenance metadata; current code must still be compared to the current producer when cross-repository compatibility matters.
- CodeGraph is a navigation/impact aid, not the source of truth for this monorepo's `@lens/*` package dependencies.

## 2. Product/process vocabulary

**Facet**  
The Lens browser UI plus the minimal Node host packaged by this repository.

**WebUI**  
The browser application in `apps/webui`. It composes identity, API client, React Query, synchronization, URL state and UI rendering.

**Facet host**  
The Node process in `packages/facet-dist`. It serves built WebUI assets, reverse-proxies Core paths and exposes Facet-specific health/control routes.

**Core**  
The independent Lens backend. From Facet's point of view, Core is accessed through the HTTP/SSE contract; Facet does not own or reproduce Core canonical state.

**Same-origin proxy**  
The Facet host behavior that forwards `/api/` and `/health/` to Core while serving the browser assets from the same origin. This is how the current browser client sends Lens identity/project headers without a Core CORS path.

## 3. Package vocabulary

**`@lens/contracts-types`**  
Checked-in TypeScript wire shapes for Core responses/events and shared error vocabulary.

**`@lens/api-client`**  
Browser transport boundary: request/response, artifacts, SSE, identity headers, Project scoping, route catalog and request logs.

**`@lens/domain`**  
Client-side synchronization/navigation/state infrastructure. It contains no main visual UI shell.

**`@lens/ui-core`**  
React UI component layer for workbench, runtime operations, settings and diagnostics.

**`@lens/webui`**  
Vite browser application that assembles the preceding packages.

**`@lensagent/facet`**  
Publishable host package and `lens-facet` executable.

## 4. Server-state vocabulary

The following entity names are browser-facing Core contract terms. Their authoritative semantics live in Core; Facet stores/caches their wire representations.

**Project**  
The primary client synchronization/cache scope. Switching Project changes API scope and causes synchronization/cache transition.

**Workspace**  
A Project-owned execution/environment selector. In Facet navigation it is not a hierarchy level between Project and Task.

**Task**  
A Project-owned work item shown in the workbench/navigation.

**Session**  
Task-owned conversational/runtime grouping displayed by the workbench.

**Agent**  
Core execution actor represented in session/runtime views. Facet may display parent/subagent relationships but does not define their backend execution semantics.

**Run / Step / ModelAttempt / Call / Result / Artifact / Context item**  
Core runtime/history entities consumed by the corresponding Facet views. Facet should not synthesize durable versions of these from SSE alone.

## 5. Client state vocabulary

**Server resource cache**  
React Query entries created from Core reads. They are re-fetchable projections of server facts.

**`scopeKey`**  
`LensApiClient` cache/scope identity derived from browser client identity plus selected Project.

**`connectionStore`**  
Zustand store for synchronization phase, epoch/revisions/digests, the synchronization Runtime Snapshot and bounded diagnostics. It is not the server datastore.

**`navigationStore`**  
Serializable Zustand state for Project/Workspace/Task/Session/Agent selection, surface, session tab and UI navigation controls. `apps/webui` mirrors it to/from the URL.

**`StreamBufferStore`**  
Ephemeral, bounded live text/thinking deltas keyed by Step + Attempt. It is cleared on a new synchronization handshake.

**Local preference/draft state**  
Browser-owned interaction state that is not Core canonical state.

## 6. Synchronization vocabulary

**Synchronization handshake**  
The ordered process: liveness → readiness → open SSE → receive `subscription.ready` → read Runtime Snapshot → enter `synced`.

**Connection phase**  
One of `disconnected`, `health`, `ready`, `subscribing`, `snapshot`, `synced`, `resyncing`, `pair-gate`, or `error`.

**`instance_epoch`**  
Core process epoch. A changed value breaks continuity with the previous synchronization session.

**`state_revision`**  
Core committed-state revision observed by Facet. Facet verifies monotonic/contiguous event progress and uses full resynchronization when continuity is uncertain.

**`metadata_revision`**  
Core runtime metadata revision observed by the client.

**Runtime digests**  
`config_digest`, `pair_digest`, and `runtime_contract_digest`. Facet compares them across readiness, `subscription.ready` and Runtime Snapshot to confirm it is synchronizing against one consistent runtime contract/configuration view.

**Runtime Snapshot**  
Committed synchronization snapshot read only after the SSE subscription declares itself ready.

**Runtime event**  
A non-canonical live message from Core. Important kinds include `entity.changed`, `stream.delta`, `attention.required` and `runtime.notice`.

**`subscription.ready`**  
Runtime notice that establishes the active event subscription and gives Facet the point after which it can safely read/accept a synchronization snapshot.

**`snapshot_required`**  
Notice that tells Facet to abandon incremental assumptions and perform a full resynchronization.

**`read_route`**  
Core-provided resource route associated with an entity change. Facet batches these routes and uses them to invalidate React Query resources.

**Resynchronization**  
Full handshake restart caused by connection loss or a continuity/digest/revision violation. It is preferred over guessing how to repair uncertain local cache state.

**Pair gate**  
Connection phase entered when Core reports `CLIENT_UNVERIFIED`. It represents pending local client-whitelist approval, not a generic transport failure.

## 7. Navigation vocabulary

**Surface**  
Top-level UI destination in `navigationStore`.

**Workbench**  
The normal Project/Task/Session interaction surface, including new-task and Task views.

**Control center**  
The non-workbench shell used for runtime, settings and diagnostics surfaces.

**Session tab**  
One of `chat`, `trace`, `context`, `agents`, `runs`, or `calls`.

**Runtime surfaces**  
Dashboard, Tasks, Agents, Calls, History, Context, Results and Runtime views.

**Settings surfaces**  
General, Models, Runtime Roles, Policy, Tools, MCP and LSP views.

**Diagnostics surfaces**  
API and Logs views.

**Deep link**  
A URL representation of serializable navigation/selection state, parsed and mirrored by `apps/webui/src/location.ts`.

## 8. Transport vocabulary

**Browser identity**  
Fingerprint-derived identity created by `@lens/api-client` and sent in Lens browser headers.

**Project scope header**  
Header emitted by the API client when a Project is selected. It tells Core which Project runtime/resource scope the request addresses.

**Correlation ID**  
Core request correlation value carried through API success/error processing and request diagnostics.

**Idempotency key**  
Request key used for routes declared as idempotent mutations.

**Route catalog**  
`packages/api-client/src/routes.ts`. It drives typed route selection and diagnostics tooling. It is a Facet target catalog, not an independent server implementation.

**Wire contract snapshot**  
`packages/contracts-types/src/index.ts`. Its types are current checked-in code, but its embedded source-commit/generation metadata must not be assumed current with Core without verification.

## 9. Facet host vocabulary

**Core upstream**  
`core.baseUrl` in Facet host config. The Node host proxies to it; the browser does not use this URL directly.

**Facet health**  
`/facet/health/live` and `/facet/health/ready`, describing the Facet host itself.

**Core health through Facet**  
`/health/*`, reverse-proxied to Core. It must not be interpreted as Facet-host health.

**Facet shutdown**  
Loopback-only `POST /facet/health/shutdown` used for graceful host stop.

## 10. Fact boundaries to preserve in reviews

- Do not treat React Query cache contents as independent canonical state.
- Do not reconstruct durable Core state from local SSE history or stream buffers.
- Do not add component-level ad-hoc network paths when `LensApiClient` is the established transport boundary.
- Do not read a Runtime Snapshot before the synchronization subscription reaches `subscription.ready`.
- Do not keep incremental synchronization after an epoch/sequence/revision/digest continuity violation.
- Do not treat Workspace as an extra navigation hierarchy level.
- Do not equate Facet readiness with Core readiness.
- Do not infer current Core behavior from historical Facet docs or from `CONTRACT_METADATA.source_commit` alone.
- Do not assume CodeGraph cross-package import impact is complete for `@lens/*` aliases in CodeGraph v1.6.0.

## 11. Current reading map

- System architecture: [`docs/2026-09-19/current-system-architecture.md`](./docs/2026-09-19/current-system-architecture.md)
- Engineering rules: [`AGENTS.md`](./AGENTS.md)
- Document governance: [`docs/DOCUMENT-LIFECYCLE.md`](./docs/DOCUMENT-LIFECYCLE.md)
- Browser composition: `apps/webui/src/main.tsx`
- URL/deep links: `apps/webui/src/location.ts`
- API client: `packages/api-client/src/client.ts`
- Identity/SSE: `packages/api-client/src/identity.ts`, `sse.ts`
- Route catalog: `packages/api-client/src/routes.ts`
- Wire types: `packages/contracts-types/src/index.ts`
- Synchronization: `packages/domain/src/sync-controller.ts`
- Local state: `packages/domain/src/store.ts`, `stream-buffer.ts`, `navigation-store.ts`
- UI shell: `packages/ui-core/src/App.tsx`
- Deployable host: `packages/facet-dist/src/server.ts`, `config.ts`, `main.ts`